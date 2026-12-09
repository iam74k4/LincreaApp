// 明細の PDF（会社のページが作る、公式の帳票）を受け取るためのページと、そこに入れる JS。
//
// 明細の中身はアプリが自分で読んで画面に出すが、PDF の割り付け（帳票の定義）はサーバーにあって手元にない。
// そこで PDF が要るときだけ、明細のページ（/runapp/L_Payslip/LP_main/）を見えない Web 画面で開き、
// ページが「明細を見る」で出すのと同じ帳票を作らせて、できた PDF（PdfMan）を横から受け取る（前の版の bridgeJs.ts の 6 と同じ）。
//
// ページの流れ（private/specs/payslip-juminzei.md の 2.1）:
//   App.data.pw に閲覧パスワード・pay_kind に種類・pay_date に支給日を入れ、帳票（給与 LP_kyuyo・賞与と SAP LP_syoyo・
//   源泉 LP_gensen_<一覧の年>）を new Reports(...) → setCondition() → show()。帳票はパスワードをもう一度確かめる。
// ページは開くときに「メイン画面 / 初期表示」の記録を書く（ページを開けば、いつも書くもの）。「PDF表示」の記録は、
// アプリが明細を開いたときに書いているので、ここでは帳票を直に出して重ねて書かない。
//
// パスワードは JS の字の中にだけ入れる（ページの中の変数。保存もログもしない）。
import { SERVER_URL } from '../../../core/config';
import type { PayslipKind } from '../../../models/payslip';

/** 受け取りを待つ長さ（ページを開く・帳票を作る・パスワードの確かめを含む） */
export const PAYSLIP_PDF_TIMEOUT_MS = 45_000;

/** Web 画面から届く知らせ */
export type PayslipPdfMessage = { type: 'pdf'; base64: string } | { type: 'pdfError'; message: string };

/** 帳票の名前（ページの disp_meisai と同じ選び方。源泉は一覧で選んでいる年） */
export function payslipReportName(kind: PayslipKind, listYear: number): string {
  if (kind === '給与') return 'LP_kyuyo';
  if (kind === '源泉') return `LP_gensen_${listYear}`;
  return 'LP_syoyo';
}

/** PDF のファイル名（前の版と同じ: 給与明細_2026-10-23.pdf・賞与明細_…・源泉徴収票_2025.pdf） */
export function payslipPdfName(kind: PayslipKind, payDate: string): string {
  if (kind === '源泉') return `源泉徴収票_${payDate.slice(0, 4)}.pdf`;
  return `${kind === '給与' ? '給与明細' : '賞与明細'}_${payDate}.pdf`;
}

/** 開くページ */
export const PAYSLIP_PAGE_URL = `${SERVER_URL}/runapp/L_Payslip/LP_main/`;

/** Web 画面から届いた字を、知らせに直す（ほかの形は null） */
export function payslipPdfMessageOf(data: string): PayslipPdfMessage | null {
  try {
    const m = JSON.parse(data) as Partial<{ type: string; base64: string; message: string }>;
    if (m.type === 'pdf' && typeof m.base64 === 'string' && m.base64) return { type: 'pdf', base64: m.base64 };
    if (m.type === 'pdfError') return { type: 'pdfError', message: typeof m.message === 'string' ? m.message : '' };
  } catch {
    // ほかの知らせ
  }
  return null;
}

/**
 * ページを読み込んだあとに入れる JS。ページが整う（App.data に社員番号が入る）のを待ち、帳票を出して、PDF を知らせる。
 * ページのエラーの出し方（Sys.showError・showMsgBar・showMsgBox）も知らせに変える（帳票のパスワードの確かめに落ちたときなど）
 */
export function payslipPdfJs(kind: PayslipKind, payDateRaw: string, listYear: number, password: string): string {
  const args = JSON.stringify({ kind, payDate: payDateRaw, report: payslipReportName(kind, listYear), pw: password });
  return `(function () {
  if (window.__myappPdf) return;
  window.__myappPdf = true;
  var a = ${args};
  var post = function (m) { try { window.ReactNativeWebView.postMessage(JSON.stringify(m)); } catch (e) {} };
  var sent = false;
  var sendPdf = function (data) {
    if (sent) return;
    var s = String(data || '');
    var i = s.indexOf('base64,');
    var b = i >= 0 ? s.slice(i + 7) : s;
    if (!b) return;
    sent = true;
    post({ type: 'pdf', base64: b });
  };
  var fail = function (message) { if (!sent) { sent = true; post({ type: 'pdfError', message: String(message || '') }); } };
  var textOf = function (x) {
    if (!x) return '';
    if (typeof x === 'string') return x;
    return String(x.content || x.message || x.text || x.title || '');
  };
  var patched = false;
  var patch = function (P) {
    if (patched || !P.PdfMan) return;
    patched = true;
    var M = P.PdfMan.prototype;
    M._showPdfView = function (b) { sendPdf(b); };
    M._download = function (b) { sendPdf(b); };
    M._showPdfWindow = function (b) { sendPdf(b); };
    M._openPdfWindow = function () { this.win = { close: function () {} }; return Promise.resolve(true); };
    var S = P.Sys && P.Sys.prototype;
    if (S) {
      ['showError', 'showMsgBar', 'showMsgBox'].forEach(function (k) {
        var orig = S[k];
        S[k] = function (x) {
          if (window.__myappPdfStarted) { fail(textOf(x)); return; }
          return orig && orig.apply(this, arguments);
        };
      });
    }
  };
  var start = Date.now();
  var timer = setInterval(function () {
    var F = window.FALCON;
    var P = F && F.apps && F.apps.procedure;
    if (P) patch(P);
    var ready = P && P.App && P.App.data && P.App.data.emp_cd;
    var R = (P && P.Reports) || window.Reports;
    if (!ready || !R || !patched) {
      if (Date.now() - start > 30000) { clearInterval(timer); fail('明細のページが開けませんでした。'); }
      return;
    }
    clearInterval(timer);
    try {
      P.App.data.pw = a.pw;
      P.App.data.pay_kind = a.kind;
      P.App.data.pay_date = a.payDate;
      window.__myappPdfStarted = true;
      var rpt = new R(a.report);
      rpt.setCondition();
      rpt.show();
    } catch (e) {
      fail(e && e.message);
    }
  }, 300);
})();
true;`;
}
