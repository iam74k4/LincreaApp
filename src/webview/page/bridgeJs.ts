// EZCraft の Web ページを、スマホのアプリの中で「ふつうに」動かすためのつなぎ。
//
// 1. 1回のタップで押せるようにする
//    EZCraft のボタンや表の行は、マウスを乗せたとき（説明の表示・行の色）に見た目を変える。
//    iOS はそれを見て、1回目のタップを「マウスを乗せただけ」として扱い、2回目でやっと押したことにする。
//    そこでボタンと表の行は、指を動かさずに離したら、iOS の扱いを止めて、こちらで「押した」ことにする。
//    （入力欄など、ほかのタップは iOS にそのまま任せる。指を動かしたらスクロールなので押さない）
//
// 2. 別の画面を開く（window.open）
//    EZCraft は、画面から画面へ移るとき新しいウインドウを開き、開いた先は「開いた元のウインドウ」
//    （window.opener）から次のものを受け取る:
//      - App.data … アプリの共有データ（ログインした人の情報など）
//      - 引数     … 開いた元が Forms('画面').setParam(...) で渡したもの（勤怠の日付など）。
//                   開いた元は、引数を持った画面の情報を「ウインドウの名前」で預けておき、
//                   開いた先は自分の名前（window.name）で opener.FALCON.apps.procedure.Forms から取り出す
//    アプリでは画面ごとに WebView が分かれていて、元のウインドウが見えない。そこで:
//      - 開く側: 本当には開かず、行き先・ウインドウの名前・引数・App.data をアプリに渡す（アプリが次の画面を重ねる）
//      - 開いた側: ページが動き出す前に、名前を付け、それらを持った「元のウインドウの代わり」を置いておく
//    どれも画面を開くあいだメモリに置くだけで、保存もログもしない。
//
// 3. 「閉じる」でアプリの画面を戻す
//    EZCraft は、開いた画面を window.close() で閉じる。代わりにアプリへ知らせて、ひとつ前の画面に戻る。
//
// 6. PDF・CSV・Excel などのファイルを、アプリに渡す
//    EZCraft は、PDF をページの中で作り（PdfMan）、画面の中に出すか、サーバーに送り返して「添付ファイル」として
//    受け取らせる（/runapp/loopBack）。Excel・CSV は、ページの中で作ったファイルをリンクのクリックで保存させる。
//    アプリの WebView はどれも保存できないので、その手前でファイルの中身（base64）をアプリに渡す。
//    アプリは一時的な場所に置いて、PDF は画面に出し、「保存・共有」から iPhone の「ファイル」などに保存できるようにする。
//
// 5. データを書き込んだら知らせる
//    書き込みの通信（/procedure/BigData/update・insert・delete・upsert など）と、登録・削除・申請などのボタン。
//    通信は、ボタンを押したあとか、トランザクションの中のものだけ数える（開くだけ・タブや月を替えるだけで EZCraft が送る
//    作業用の書き込みは数えない）。
//    アプリは、重ねて開いた画面から戻ったとき、その間に書き込みがあったときだけ元の画面を読み直す。
//    保存がうまく終わったら、ページの中にも myapp-saved を出す（勤怠実績登録が、登録のあと残業申請を開くため）。
//    保存の見張り（SAVE_WATCH_JS）が見ている保存なら、見張りが保存の終わり（確定・通信が止んだ・ページが閉じる）に、
//    うまくいったときだけ1回出す。1つめの書き込みで出すと、保存の途中で残業申請が開き、あとで取り消されても、
//    開いたまま・理由も覚えたままになっていた。見張りが見ていない書き込みは、返事の中身がエラーでなければ、すぐ出す
//
// 8. ダイアログ（EZCraft の .tcc-modal と、アプリが出すシート .myapp-pick）が開いているかを知らせる（modal）。
//    開いているあいだは、ヘッダーの ‹ や横へのスワイプで画面ごと戻らず、まずダイアログを閉じる
//    （window.__myappCloseModal。src/components/EzcraftWebView/EzcraftWebView.tsx）
// 7. 別の申請をその場で作る（apply）
//    ページ（勤怠実績登録の残業など）が、申請の画面と、そこに入れておく値を知らせる。アプリは申請の画面をシートで重ねる。
// 9. 保存の進み具合を知らせる（saveStart・saveStep・saveEnd。SAVE_WATCH_JS）
import type { Handoff } from '../handoff';
import { compactJs } from './compact';

/** ページを読み込んだあとに入れる（1・2の開く側・3） */
export const BRIDGE_JS = compactJs(`
(function () {
  if (window.__myappBridge) return;
  window.__myappBridge = true;
  var post = function (message) { window.ReactNativeWebView.postMessage(JSON.stringify(message)); };

  // 1. ボタンは1回のタップで押す
  var start = null;
  document.addEventListener('touchstart', function (e) {
    var t = e.touches[0];
    start = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, time: Date.now() } : null;
  }, { capture: true, passive: true });
  document.addEventListener('touchend', function (e) {
    if (!start) return;
    var t = e.changedTouches[0];
    var moved = Math.abs(t.clientX - start.x) > 10 || Math.abs(t.clientY - start.y) > 10;
    var long = Date.now() - start.time > 600;
    start = null;
    if (moved || long) return;
    if (!e.target.closest) return;
    // 表の行: 押した場所に、マウスで押したときと同じ知らせ（mousedown → mouseup → click）を送る。
    // 同じ行をすぐにもう一度押したら、ダブルクリックとして送る（パソコンと同じく、選んで決める画面がある）
    var tr = e.target.closest('.TccGridBodyScroll tr');
    if (tr) {
      // EZCraft は、押されたのが列の中身（_col の付いた div）のときだけ行を選ぶ。
      // 行の余白（カードにした行のふち）を押したときは、その行の見えている最初の列を押したことにする
      var cell = e.target.closest('td');
      if (!cell || getComputedStyle(cell).display === 'none') {
        cell = Array.prototype.find.call(tr.children, function (td) {
          return td.tagName === 'TD' && !/rowHead|_tdCol0(?!\\d)/.test(td.className) && getComputedStyle(td).display !== 'none';
        });
      }
      if (!cell) return;
      var hit = e.target.closest('td') === cell ? e.target : cell.firstElementChild || cell;
      e.preventDefault();
      var opts = { bubbles: true, cancelable: true, view: window, clientX: t.clientX, clientY: t.clientY };
      ['mousedown', 'mouseup', 'click'].forEach(function (type) { hit.dispatchEvent(new MouseEvent(type, opts)); });
      // 押した行にしるしを付ける（EZCraft の表には、選んでも色が変わらないものがあるため。色は skin の CSS）
      Array.prototype.forEach.call(tr.parentElement.children, function (r) { if (r !== tr) r.classList.remove('myapp-tapped'); });
      tr.classList.add('myapp-tapped');
      var now = Date.now();
      if (lastRow && lastRow.tr === tr && now - lastRow.time < 400) {
        hit.dispatchEvent(new MouseEvent('dblclick', opts));
        lastRow = null;
      } else {
        lastRow = { tr: tr, time: now };
      }
      // 行を押したら決まるダイアログ（skin が data-myapp-pick に OK ボタンを書く）: 選んだらそのまま決める
      var pick = tr.closest('[data-myapp-pick]');
      if (pick) {
        setTimeout(function () {
          var ok = pick.querySelector(pick.getAttribute('data-myapp-pick'));
          if (ok) ok.click();
        }, 150);
      }
      return;
    }
    // タブの見出し: EZCraft は、マウスで押したときの知らせ（mousedown → mouseup → click）で切り替える。
    // iOS に任せると、1回目のタップが「マウスを乗せただけ」になり、2回押さないと切り替わらない
    var tab = e.target.closest('ul.tcc-tab-head > li > a, ul.tcc-tab-head > li');
    if (tab) {
      var li = tab.tagName === 'LI' ? tab : tab.closest('li');
      var a = tab.tagName === 'A' ? tab : tab.querySelector('a') || tab;
      e.preventDefault();
      var o = { bubbles: true, cancelable: true, view: window, clientX: t.clientX, clientY: t.clientY };
      var pressTab = function () { ['mousedown', 'mouseup', 'click'].forEach(function (type) { a.dispatchEvent(new MouseEvent(type, o)); }); };
      pressTab();
      // EZCraft は、ページを開いた直後などに1回目を受け付けないことがある。切り替わっていなければ、もう一度押す
      var at = Date.now();
      lastTab = at;
      [350, 1000].forEach(function (ms) {
        setTimeout(function () { if (lastTab === at && li && li.isConnected && !li.classList.contains('active')) pressTab(); }, ms);
      });
      return;
    }
    // お知らせ・確認のメッセージの OK などと、ダイアログの × も、1回のタップで押す
    var button = e.target.closest('a.tcc-btn, button, .tcc-msg-box-btn, .tcc-msg-box-quit, .tcc-modal-quit');
    if (!button || button.closest('[disabled], .disabled')) return;
    e.preventDefault(); // iOS が自分で mouse の知らせや click を出さないように（2回押したことになるのを防ぐ）
    if (button.focus) button.focus();
    button.click();
  }, { capture: true, passive: false });
  var lastRow = null;
  var lastTab = 0;

  // 2. 新しいウインドウで開く → 行き先・ウインドウの名前・引数・App.data をアプリに渡す
  //    （ファイルの中身そのもの（data:）を開こうとしたときは、6 のファイルとして渡す）
  var realOpen = window.open;
  window.open = function (url, target) {
    if (target === '_self' || target === '_top' || target === '_parent') return realOpen.apply(window, arguments);
    if (/^data:/.test(String(url || ''))) {
      sendFile(String(url), '', '');
      return { closed: false, close: function () {}, focus: function () {}, blur: function () {}, postMessage: function () {}, location: {} };
    }
    var P = window.FALCON && FALCON.apps && FALCON.apps.procedure;
    var name = target && target !== '_blank' ? String(target) : null;
    var appData = null;
    var params = null;
    try { appData = JSON.stringify(P && P.App.data); } catch (e) {}
    try {
      var cached = name && P && P.Forms && P.Forms._getCashedform && P.Forms._getCashedform(name);
      if (cached && cached.getParams) params = JSON.stringify(cached.getParams());
    } catch (e) {}
    post({ type: 'open', url: new URL(String(url), location.href).href, appData: appData || null, name: name, params: params || null });
    // 開いたウインドウを返す約束なので、何もしない代わりを返す
    return { closed: false, close: function () {}, focus: function () {}, blur: function () {}, postMessage: function () {} };
  };

  // 3. window.close() → アプリに「閉じて」と知らせる
  window.close = function () { post({ type: 'close' }); };

  // 4. スクロールの位置をアプリに知らせる（別の画面から戻って読み直したとき、同じ位置に戻すため）。
  //    EZCraft は、ページ全体ではなく中の箱（#main など）をスクロールさせることがあるので、どれが動いたかも知らせる
  var scrollTimer = null;
  document.addEventListener('scroll', function (e) {
    var el = e.target;
    var page = el === document || el === document.documentElement || el === document.body;
    if (!page && !el.id) return; // 名前のない小さな箱（表の中など）は覚えない
    if (!page && el.closest && el.closest('.tcc-modal, .TccGridContainer')) return;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(function () {
      post({ type: 'scroll', y: Math.round(page ? window.scrollY : el.scrollTop), target: page ? '' : '#' + el.id });
    }, 200);
  }, { capture: true, passive: true });

  // 6. PDF・CSV・Excel などのファイルを、アプリに渡す（中身は base64。アプリが一時的に置いて、見せる・保存させる）
  var sendFile = function (data, name, mime) {
    // 名前がなければ、アプリごとの決め方（appStyles.ts の script が window.__myappFileName を決める）で
    if (!name && typeof window.__myappFileName === 'function') { try { name = window.__myappFileName() || ''; } catch (e) {} }
    var m = /^data:([^;,]*)(;base64)?,/.exec(data || '');
    var base64 = m ? data.slice(m[0].length) : data;
    if (!base64) return;
    post({ type: 'file', base64: base64, name: name || '', mime: (m && m[1]) || mime || 'application/octet-stream' });
  };
  // PDF（PdfMan）: 画面に出す・新しいウインドウで開く・ダウンロードする、のどれも、アプリに渡す
  function patchPdfMan() {
    var P = window.FALCON && FALCON.apps && FALCON.apps.procedure && FALCON.apps.procedure.PdfMan;
    if (!P || P.prototype.__myappFiles) return;
    P.prototype.__myappFiles = true;
    P.prototype._showPdfView = function (base64) { sendFile(base64, '', 'application/pdf'); };
    P.prototype._download = function (base64, name) { sendFile(base64, name, 'application/pdf'); };
    P.prototype._openPdfWindow = function () { this.win = { close: function () {} }; return Promise.resolve(true); };
    P.prototype._showPdfWindow = function (base64) { sendFile(base64, '', 'application/pdf'); };
  }
  patchPdfMan();
  setTimeout(patchPdfMan, 1000);
  // サーバーに送り返して添付ファイルとして受け取る形（/runapp/loopBack）: 送らずに、中身をアプリに渡す
  var formSubmit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () {
    try {
      if (/\\/runapp\\/loopBack\\/?$/.test(this.getAttribute('action') || '')) {
        var field = function (form, name) { var el = form.querySelector('[name="' + name + '"]'); return el ? el.value : ''; };
        var data = field(this, 'base64');
        if (data) {
          var type = field(this, 'contentType');
          sendFile(data, field(this, 'attachmentFilename'), /octet-stream/.test(type) ? '' : type);
          return;
        }
      }
    } catch (e) {}
    return formSubmit.apply(this, arguments);
  };
  // ページの中で作ったファイルを、リンク（download 付き）のクリックで保存させる形（Excel・CSV など）
  function readLink(a) {
    var href = a.href || '';
    if (!a.hasAttribute('download') || !/^(blob|data):/.test(href)) return false;
    var name = a.getAttribute('download') || '';
    if (/^data:/.test(href)) { sendFile(href, name, ''); return true; }
    var xhr = new XMLHttpRequest();
    xhr.open('GET', href);
    xhr.responseType = 'blob';
    xhr.onload = function () {
      var reader = new FileReader();
      reader.onload = function () { sendFile(String(reader.result || ''), name, xhr.response && xhr.response.type); };
      reader.readAsDataURL(xhr.response);
    };
    xhr.send();
    return true;
  }
  var linkClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (readLink(this)) return;
    return linkClick.apply(this, arguments);
  };
  var dispatch = EventTarget.prototype.dispatchEvent;
  EventTarget.prototype.dispatchEvent = function (event) {
    if (this instanceof HTMLAnchorElement && event && event.type === 'click' && readLink(this)) return false;
    return dispatch.apply(this, arguments);
  };
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[download]');
    if (a && readLink(a)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  // 5. データを書き込んだら、アプリに知らせる（書き込みの通信と、登録・削除・申請などのボタン）
  var wrote = function (label) { post({ type: 'write', label: label || '' }); };
  var WRITE_LABEL = /登録|削除|申請|更新|保存|取消|取り消|承認|却下|確定|送信/;
  var NOT_WRITE_LABEL = /コピー|検索|クリア|閉じる|キャンセル|いいえ|戻る/;
  // 書き込みの通信は、画面を開く・タブや月を替えるだけでも EZCraft が送る（勤務表は、開くたびに作業用の表を書き直す）。
  // それも数えると、勤務表を見ただけで戻ったメニューが、毎回丸ごと読み直された（数秒。30 秒待ったこともある。2026-12-07）。
  // 使う人の書き込みとして数えるのは、ボタンを押してから 10 秒以内の通信（検索・閉じるなど、書き込まないボタンと、
  // 字のないボタンは除く）と、トランザクションの中の通信（beginTrans から 2 分。EZCraft の保存は beginTrans で始まる）
  var ACT_MS = 10000;
  var TRANS_MS = 120000;
  var actedAt = -Infinity;
  var transAt = -Infinity;
  function userWrite() { var now = Date.now(); return now - actedAt < ACT_MS || now - transAt < TRANS_MS; }
  var xhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    try {
      var path = String(url).split('?')[0];
      if (/\\/beginTrans\\/?$/i.test(path)) transAt = Date.now();
      if (/\\/(update|insert|delete|upsert)\\/?$/i.test(path)) {
        if (userWrite()) wrote();
        // 保存がうまく終わったら、ページの中に知らせる（上の 5）。保存の見張り（SAVE_WATCH_JS）が見ている保存の書き込みは、
        // 見張りが保存の終わりに1回だけ知らせるので、ここでは知らせない（どの保存の書き込みかは、送ったときに見張りが付ける）
        this.addEventListener('load', function () {
          if (this.status < 200 || this.status >= 300) return;
          if (this.__myappDb && this.__myappDb.save) return;
          // 見張りが数えない書き込み（ほかの形の URL）でも、保存の途中なら知らせない（保存の終わりに見張りが知らせる）
          if (document.documentElement.classList.contains('myapp-saving')) return;
          var head = '';
          try { head = String(this.responseText || '').slice(0, 300); } catch (e) {}
          if (!/"status"\\s*:\\s*"error"/.test(head)) window.dispatchEvent(new Event('myapp-saved'));
        });
      }
    } catch (e) {}
    return xhrOpen.apply(this, arguments);
  };
  document.addEventListener('click', function (e) {
    // EZCraft のボタンと、確認・知らせのボタン（「登録しますか？」の「はい」のあとに、書き込みが始まる）
    var button = e.target && e.target.closest && e.target.closest('.tcc-btn, .tcc-msg-bar-btn, .tcc-msg-box-btn');
    if (!button) return;
    var label = (button.textContent || '').replace(/\\s+/g, '');
    if (!label || NOT_WRITE_LABEL.test(label)) return;
    actedAt = Date.now();
    // 押したボタンの名前も知らせる（登録が終わってこの画面が閉じたとき、元の画面に「登録」で閉じたと伝えるため）
    if (button.classList.contains('tcc-btn') && WRITE_LABEL.test(label)) wrote(label.slice(0, 20));
  }, true);

  // 8. ダイアログが開いているかを知らせる。閉じるボタン（×）のあるものだけ（ない「お知らせ」は、OK で閉じる）
  function topModalQuit() {
    // アプリがページの上に出すシート（今月のプロジェクト・残業をまとめて申請。timsSkin.ts。年月・日付を選ぶシート。ezcraftSkin.ts）がいちばん上。
    // 後ろの暗い面を押すと閉じる。開いているあいだは、横にずらしても画面ごと戻らないようにする
    var sheet = document.querySelector('.myapp-pick-back, .myapp-cal-back');
    if (sheet) return sheet;
    // 確認のメッセージ（スマホでは EZCraft が .tcc-msg-bar で出す。削除確認など）。× がないので、
    // 戻る操作は「キャンセル」「いいえ」を押したことにする（ボタンが1つだけなら、それで閉じる）。決める方は押さない
    var bar = document.querySelector('.tcc-msg-bar-back');
    if (bar) {
      var buttons = Array.prototype.slice.call(bar.querySelectorAll('.tcc-msg-bar-btn'));
      var cancel = buttons.filter(function (b) { return /^(キャンセル|いいえ|閉じる)$/.test((b.textContent || '').trim()); })[0];
      if (cancel) return cancel;
      if (buttons.length === 1) return buttons[0];
    }
    var best = null;
    var bestZ = -Infinity;
    document.querySelectorAll('.tcc-modal').forEach(function (m) {
      var r = m.getBoundingClientRect();
      if (!r.width || !r.height) return;
      var cs = getComputedStyle(m);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      var quit = m.querySelector('.tcc-modal-quit');
      if (!quit) return;
      var z = parseInt(cs.zIndex, 10) || 0;
      if (z >= bestZ) { bestZ = z; best = quit; }
    });
    return best;
  }
  window.__myappCloseModal = function () {
    var quit = topModalQuit();
    if (quit) quit.click();
  };
  var modalOpen = false;
  function checkModal() {
    var open = topModalQuit() !== null;
    if (open === modalOpen) return;
    modalOpen = open;
    post({ type: 'modal', open: open });
  }
  // 見えているあいだだけ見張る（重ねた画面の下に隠れたページは止める。1秒に3回起きて、そのたびにページの配置を測るので、電池を使う）。
  // 見えたら、すぐに一度確かめてから見張りを戻す
  var modalTimer = null;
  function watchModal(on) {
    if (on && !modalTimer) modalTimer = setInterval(checkModal, 300);
    if (!on && modalTimer) { clearInterval(modalTimer); modalTimer = null; }
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { watchModal(false); return; }
    checkModal();
    watchModal(true);
  });
  watchModal(!document.hidden);
})();
true;
`);

/**
 * 開発中だけ入れる（EzcraftWebView.tsx）: ページの通信を1回ずつアプリに知らせる。アプリが Metro のログに出す。
 * 保存がなぜ遅いか（どの通信に時間がかかっているか、通信と通信のあいだに待ちがあるか）を調べるため。
 * 出すのは、パス・クエリの名前（値は出さない）・始めた時刻・かかった時間・大きさと、送った本文の中の
 * 「名前らしい語」（英字で始まる短い語。テーブルや手続きの名前）だけ。入れた値（日本語・日付・数）は出さない
 */
export const NET_TRACE_JS = compactJs(`
(function () {
  if (window.__myappNetTrace) return;
  window.__myappNetTrace = true;
  var post = function (message) { try { window.ReactNativeWebView.postMessage(JSON.stringify(message)); } catch (e) {} };
  function hint(body) {
    if (typeof body !== 'string' || !body) return '';
    var out = [];
    var seen = {};
    var re = /"([A-Za-z_][A-Za-z0-9_]{0,40})"\\s*:\\s*"([A-Za-z_][A-Za-z0-9_.]{2,60})"/g;
    var m;
    while ((m = re.exec(body)) && out.length < 8) {
      var pair = m[1] + '=' + m[2];
      if (!seen[pair]) { seen[pair] = true; out.push(pair); }
    }
    return out.join(' ');
  }
  function report(net, status, received) {
    if (net.done) return;
    net.done = true;
    var url = net.url.split('#')[0];
    var q = url.indexOf('?');
    var path = (q >= 0 ? url.slice(0, q) : url).replace(/^https?:\\/\\/[^/]+/, '');
    var keys = q >= 0 ? url.slice(q + 1).split('&').map(function (kv) { return kv.split('=')[0]; }).join(',') : '';
    var ms = Date.now() - net.at;
    // 画面を開くまでの時間の内訳（PERF_REPORT_JS）のために、パスと時刻だけ覚えておく
    if (netLog.length < 500) netLog.push({ p: path, at: net.at, ms: ms });
    post({ type: 'net', m: net.method, p: path, q: keys, at: net.at, ms: ms, s: status, n: net.sent, r: received, h: net.hint });
  }
  var netLog = window.__myappNetLog = [];
  // EZCraft の画面の枠（.form-content）が初めて出た時刻（PERF_REPORT_JS）
  new MutationObserver(function (records, observer) {
    if (!document.querySelector('.form-content')) return;
    window.__myappFormAt = Date.now();
    observer.disconnect();
  }).observe(document, { childList: true, subtree: true });
  // 読み込んだ JS が動き終えた時刻（script の load は、実行の直後に来る）。どの JS の実行が重いかを見るため（PERF_REPORT_JS）
  var scriptLog = window.__myappScriptLog = [];
  document.addEventListener('load', function (e) {
    var el = e.target;
    if (el && el.tagName === 'SCRIPT' && el.src && scriptLog.length < 500) scriptLog.push({ s: el.src, at: Date.now() });
  }, true);
  // ページで起きたエラー・警告（EZCraft の画面が動かないときに、理由を探すため）
  var log = function (level, parts) {
    try {
      var text = Array.prototype.map.call(parts, function (p) { return p && p.stack ? String(p.stack) : typeof p === 'object' ? JSON.stringify(p) : String(p); }).join(' ');
      post({ type: 'pageLog', level: level, text: text.slice(0, 600) });
    } catch (e) {}
  };
  window.addEventListener('error', function (e) { log('error', [e.message + ' @' + (e.filename || '').split('/').pop() + ':' + e.lineno, e.error || '']); });
  window.addEventListener('unhandledrejection', function (e) { log('error', ['unhandledrejection', e.reason]); });
  ['error', 'warn'].forEach(function (level) {
    var original = console[level];
    console[level] = function () { log(level, arguments); return original.apply(console, arguments); };
  });
  var open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    this.__myappNet = { method: String(method || 'GET').toUpperCase(), url: String(url || '') };
    return open.apply(this, arguments);
  };
  var send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (body) {
    var xhr = this;
    var net = xhr.__myappNet;
    if (net) {
      net.at = Date.now();
      net.sent = typeof body === 'string' ? body.length : 0;
      net.hint = hint(body);
      xhr.addEventListener('loadend', function () {
        var size = 0;
        try { size = String(xhr.responseText || '').length; } catch (e) {}
        report(net, xhr.status, size);
      });
    }
    try {
      return send.apply(this, arguments);
    } finally {
      // 同期の通信は、send が戻ったときに終わっている
      if (net && xhr.readyState === 4) {
        var size = 0;
        try { size = String(xhr.responseText || '').length; } catch (e) {}
        report(net, xhr.status, size);
      }
    }
  };
  if (window.fetch) {
    var original = window.fetch;
    window.fetch = function (input, init) {
      var net = { method: String((init && init.method) || (input && input.method) || 'GET').toUpperCase(), url: String(typeof input === 'string' ? input : (input && input.url) || ''), at: Date.now() };
      net.sent = init && typeof init.body === 'string' ? init.body.length : 0;
      net.hint = hint(init && init.body);
      return original.apply(this, arguments).then(function (res) {
        report(net, res.status, 0);
        return res;
      }, function (e) {
        report(net, 0, 0);
        throw e;
      });
    };
  }
})();
true;
`);

/**
 * 開発中だけ（EzcraftWebView.tsx が、画面が整ったあとに入れる）: 画面を開くまでの時間の内訳をアプリに知らせる。
 * アプリが Metro のログに1行で出す（src/webview/screenTiming.ts）。DB を直に読めば、どれだけ縮むかを見積もるため。
 * ページの読み込みの節目（Navigation Timing）・JS と CSS の読み込み（Resource Timing）・NET_TRACE_JS が覚えた通信から、
 * 時刻と数だけを送る（中身は送らない）。時刻は端末の時計のミリ秒（アプリの Date.now() と同じ物差し）
 */
export const PERF_REPORT_JS = compactJs(`
(function () {
  try {
    var origin = performance.timeOrigin || (performance.timing && performance.timing.navigationStart) || 0;
    var at = function (t) { return t > 0 ? Math.round(origin + t) : 0; };
    var nav = (performance.getEntriesByType('navigation') || [])[0] || {};
    // ページが読み込む JS と CSS。控え（HTTP のキャッシュ）から来たものは、送受信の大きさが 0
    var res = { n: 0, cached: 0, ms: 0, end: 0, fast: 0, med: 0, first: 0 };
    var durations = [];
    (performance.getEntriesByType('resource') || []).forEach(function (r) {
      if (!/\\.(js|css)(\\?|$)/.test(r.name)) return;
      res.n++;
      if (r.transferSize === 0 && r.decodedBodySize > 0) res.cached++;
      // 30 ミリ秒もかからなかったもの（控えから来たか、すぐ届いた）
      if (r.duration < 30) res.fast++;
      durations.push(r.duration);
      res.ms += r.duration;
      res.first = res.first ? Math.min(res.first, at(r.startTime)) : at(r.startTime);
      res.end = Math.max(res.end, at(r.responseEnd));
    });
    // JS の実行: 前の JS が動き終えた時刻か、自分が届いた時刻の遅い方から、動き終えた時刻まで。重い順に 8 本
    var ends = {};
    (performance.getEntriesByType('resource') || []).forEach(function (r) { ends[r.name] = at(r.responseEnd); });
    var js = { n: 0, exec: 0, wait: 0, top: [] };
    var prev = at(nav.responseEnd);
    (window.__myappScriptLog || []).forEach(function (x) {
      var arrived = ends[x.s] || 0;
      var from = Math.max(prev, arrived);
      js.n++;
      js.wait += Math.max(0, arrived - prev);
      js.exec += Math.max(0, x.at - from);
      js.top.push({ n: x.s.split('?')[0].split('/').slice(-2).join('/').slice(-60), ms: Math.max(0, x.at - from) });
      prev = Math.max(prev, x.at);
    });
    js.top.sort(function (a, b) { return b.ms - a.ms; });
    js.top = js.top.slice(0, 8);
    durations.sort(function (a, b) { return a - b; });
    res.med = durations.length ? Math.round(durations[durations.length >> 1]) : 0;
    res.ms = Math.round(res.ms);
    // 通信を種類ごとに: 数・最初に始めた時刻・最後に終わった時刻・重なりを除いた待ちの合計
    function sum(test) {
      var list = (window.__myappNetLog || []).filter(function (x) { return test.test(x.p); }).map(function (x) { return [x.at, x.at + x.ms]; });
      list.sort(function (a, b) { return a[0] - b[0]; });
      var out = { n: list.length, first: list.length ? list[0][0] : 0, last: 0, busy: 0 };
      var s = -1, e = -1;
      list.forEach(function (iv) {
        out.last = Math.max(out.last, iv[1]);
        if (iv[0] > e) { if (e > s) out.busy += e - s; s = iv[0]; e = iv[1]; } else e = Math.max(e, iv[1]);
      });
      if (e > s) out.busy += e - s;
      return out;
    }
    window.ReactNativeWebView.postMessage(JSON.stringify({
      type: 'perf',
      start: Math.round(origin),
      resp: at(nav.responseStart),
      html: at(nav.responseEnd),
      dcl: at(nav.domContentLoadedEventEnd),
      load: at(nav.loadEventEnd),
      form: window.__myappFormAt || 0,
      now: Date.now(),
      res: res,
      js: js,
      qp: window.__myappQueryPlan || { planned: 0, served: 0, missed: 0 },
      init: sum(/\\/RunApp\\/initApp/i),
      data: sum(/\\/procedure\\/BigData\\/getData/i),
      db: sum(/\\/(procedure\\/BigData|tblCmn)\\//i),
      all: sum(/./)
    }));
  } catch (e) {}
})();
true;
`);

/**
 * 9. 保存の進み具合を、アプリに知らせる（ページを読み込んだあとに入れる）。
 *
 * EZCraft の保存は、トランザクションの始め（beginTrans）→ 読む・書く通信を1つずつ順に → 確定（commit）か取り消し（rollBack）。
 * 勤怠実績の登録では、通信が 37 回・8〜9 秒かかった（2026-11-18 に測った。1 秒ほどの読み込みが 5 回と、2.6 秒の削除が 1 回）。
 * アプリはこれを見て「保存しています（n/m）」と、長いときの声かけを出し、保存の途中で画面ごと戻らないようにする
 * （戻ると、ページが消えて確定が送られず、保存が途中で切れる。src/components/EzcraftWebView/EzcraftWebView.tsx）。
 *
 * 知らせるのは、通信の種類（insert など）・かかった時間・数だけ。データの中身は送らない。
 *   - 始まり: beginTrans。トランザクションを使わない画面は、書き込みのボタンを押してから 5 秒以内の書き込みの通信
 *   - 終わり: 自分のトランザクションの commit・rollBack。使わない画面は、通信が止んで 1 秒たったとき
 *     （EZCraft は、表を開くたびに、ほかの人の 100 秒を超えたトランザクションを rollBack する。番号が違うので、それでは終わらない）
 * 保存のあいだは、EZCraft の読み込み中の印を隠す（アプリが代わりに出す）。押せないようにする面はそのまま残す。
 *
 * 保存は、アプリ全体で1つずつ（src/webview/backgroundSaves.ts）。ほかの画面が保存しているあいだ（アプリが
 * window.__myappSaveBusy を立てる）は、書き込みのボタンを押しても EZCraft に渡さずに待たせ（saveWait）、
 * 終わったら（アプリが window.__myappSaveFree を呼ぶ）押し直す
 */
export const SAVE_WATCH_JS = compactJs(`
(function () {
  if (window.__myappSaveWatch) return;
  window.__myappSaveWatch = true;
  var post = function (message) { try { window.ReactNativeWebView.postMessage(JSON.stringify(message)); } catch (e) {} };
  var DB_URL = /\\/(?:procedure\\/BigData|tblCmn)\\/([A-Za-z]+)\\/?(?:\\?(.*))?$/;
  var WRITE_CMD = /^(insert|update|upsert|delete|delIns)$/;
  var WRITE_LABEL = /登録|削除|申請|更新|保存|取消|取り消|承認|却下|確定|送信/;
  var NOT_WRITE_LABEL = /コピー|検索|クリア|閉じる|キャンセル|戻る/;
  var saving = null;
  var armedAt = 0;
  var held = null; // ほかの画面の保存が終わるのを待っている、押されたボタン

  document.addEventListener('click', function (e) {
    var button = e.target && e.target.closest && e.target.closest('.tcc-btn');
    var label = button ? (button.textContent || '').replace(/\\s+/g, '') : '';
    if (!label || !WRITE_LABEL.test(label) || NOT_WRITE_LABEL.test(label)) return;
    // ほかの画面が保存している（アプリが __myappSaveBusy で知らせる）。いまは押さず、終わってから押す
    if (window.__myappSaveBusy) {
      e.preventDefault();
      e.stopImmediatePropagation();
      held = e.target;
      post({ type: 'saveWait' });
      return;
    }
    armedAt = Date.now();
  }, true);
  // アプリが「ほかの保存が終わった」と知らせてくる。待たせていたボタンを押す
  window.__myappSaveFree = function () {
    window.__myappSaveBusy = false;
    var target = held;
    held = null;
    if (target && target.isConnected) target.click();
  };

  function start() {
    saving = { at: Date.now(), steps: 0, writes: 0, pending: 0, trans: '', idle: null, wrote: false, failed: false };
    document.documentElement.classList.add('myapp-saving');
    post({ type: 'saveStart' });
  }
  function end(ok, unknown) {
    if (!saving) return;
    clearTimeout(saving.idle);
    var wrote = saving.wrote;
    // アプリがもうあきらめた保存（quiet）は、アプリには知らせない（ページの中の知らせは、ふつうどおり）
    var quiet = saving.quiet;
    if (!quiet) post({ type: 'saveEnd', ok: ok, unknown: unknown === true, steps: saving.steps, writes: saving.writes, ms: Date.now() - saving.at });
    saving = null;
    document.documentElement.classList.remove('myapp-saving');
    // ページの中にも、保存が終わったと知らせる（失敗なら、登録を押して控えたものを捨てる。timsSkin.ts の dropOnFailedSave）。
    // あきらめた保存は、結果が分からないので知らせない（次の保存の始まりで終わりにするとき、その保存の控えを捨てないように）
    if (!quiet) { try { window.dispatchEvent(new CustomEvent('myapp-save-end', { detail: { ok: ok } })); } catch (e) {} }
    // 書き込んで、うまく終わった: ページの中に「保存した」と知らせる（BRIDGE_JS の 5。保存ごとに1回。残業申請を開くなど）
    if (ok && wrote) { try { window.dispatchEvent(new Event('myapp-saved')); } catch (e) {} }
    // 失敗したら、EZCraft が出したエラーの知らせの文を、少し待ってから知らせる（裏で保存していたとき、アプリが理由として出す）
    if (!ok && !unknown && !quiet) setTimeout(function () { post({ type: 'saveError', text: errorText() }); }, 400);
  }
  // アプリが、返事の来ない保存をあきらめた（src/components/EzcraftWebView/EzcraftWebView.tsx）。
  // 見張りは続ける（ページの保存は、まだ続いているかもしれない。続きの書き込みを保存の外とすると、確定の前に「保存した」が出る）が、
  // アプリにはもう知らせない。この保存は、自分の確定・取り消しか、次の保存が始まったときに、終わりにする
  window.__myappSaveGiveUp = function () {
    if (!saving) return;
    saving.quiet = true;
    document.documentElement.classList.remove('myapp-saving');
  };
  // トランザクションを使わない保存は、通信が止んで 1 秒で終わりにする。その前にページが閉じる（EZCraft は書き込みの
  // すぐあとに window.close を呼ぶことがある）なら、閉じる前に終わりにする（閉じたことより先に、保存の結果をアプリに届ける）
  // 書き込みの返事を受けたページの処理（見張りより先に走る）の中で閉じたときは、まだ返事を数えていないので、
  // 一度だけ少し待ってから（同じ返事の見張りの処理が済んでから）閉じる
  var closePage = window.close;
  window.close = function () {
    closeAfterSave(this, arguments, false);
  };
  function closeAfterSave(self, args, waited) {
    if (saving && !saving.trans) {
      if (saving.pending > 0 && !waited) {
        setTimeout(function () { closeAfterSave(self, args, true); }, 0);
        return;
      }
      if (saving.pending === 0) end(!saving.failed);
    }
    closePage.apply(self, args);
  }
  function errorText() {
    var boxes = Array.prototype.filter.call(document.querySelectorAll('.tcc-msg-box, .tcc-modal'), function (b) { return b.offsetParent !== null; });
    var box = boxes[boxes.length - 1];
    if (!box) return '';
    // アプリが足した「赤い枠の欄を直してください」は除く（裏で保存していたとき、知らせを見る人はその画面を見ていない。msgBox.ts）
    var lead = box.querySelector('.myapp-msg-lead');
    var skip = lead ? (lead.textContent || '').trim() : '';
    return (box.innerText || '').split('\\n').map(function (line) { return line.trim(); })
      .filter(function (line) { return line !== skip; })
      .filter(function (line) { return line && !/^(OK|はい|いいえ|キャンセル|閉じる|×)$/.test(line); })
      .join(' ').slice(0, 200);
  }
  function done(xhr) {
    var db = xhr.__myappDb;
    if (!db || db.done || !db.save || db.save !== saving) return;
    db.done = true;
    var small = db.cmd === 'beginTrans' || db.cmd === 'commit' || db.cmd === 'rollBack';
    var head = '';
    try { head = String(xhr.responseText || '').slice(0, small ? 4000 : 300); } catch (e) {}
    var ok = xhr.status >= 200 && xhr.status < 300 && !/"status"\\s*:\\s*"error"/.test(head);
    saving.pending -= 1;
    saving.steps += 1;
    if (db.cmd === 'beginTrans' || db.cmd === 'commit' || WRITE_CMD.test(db.cmd)) saving.writes += 1;
    // 書き込みと、保存の始まり（beginTrans）が通らなかったら、失敗。電波が切れていると beginTrans は返事なし（status 0）で
    // 終わり、トランザクションの番号も取れない。そのまま止まった EZCraft を、下の1秒待ちが成功として終えていた（2026-12-09）
    if ((WRITE_CMD.test(db.cmd) || db.cmd === 'beginTrans') && !ok) saving.failed = true;
    if (db.cmd === 'beginTrans' && !saving.trans) saving.trans = (/"transID"\\s*:\\s*"?(\\d+)/.exec(head) || [])[1] || '';
    if (!saving.quiet) post({ type: 'saveStep', cmd: db.cmd, ms: Date.now() - db.at, ok: ok, steps: saving.steps, writes: saving.writes });
    if ((db.cmd === 'commit' || db.cmd === 'rollBack') && (!saving.trans || db.trans === saving.trans)) {
      // 確定（commit）を送ったが、返事が来なかった（電波が切れた・status 0）: サーバーで確定したかは分からない。
      // 「取り消された」と言うと入れ直して二重になりうるので、結果が分からないと知らせる（unknown）
      if (db.cmd === 'commit' && xhr.status === 0) { end(false, true); return; }
      end(db.cmd === 'commit' && ok);
      return;
    }
    if (!saving.trans && saving.pending === 0) {
      var current = saving;
      // 書き込みの返事がエラーだったなら、失敗（トランザクションなら rollBack が来るが、使わない画面は来ない）
      current.idle = setTimeout(function () { if (saving === current && current.pending === 0) end(!current.failed); }, 1000);
    }
  }

  var open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, async) {
    this.__myappDb = null;
    try {
      var m = DB_URL.exec(String(url));
      if (m) this.__myappDb = { cmd: m[1], trans: (/(?:^|&)transId=(\\d+)/.exec(m[2] || '') || [])[1] || '', sync: async === false };
    } catch (e) {}
    return open.apply(this, arguments);
  };
  var send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    var xhr = this;
    var db = this.__myappDb;
    if (db) {
      try {
        if ((!saving || saving.quiet) && (db.cmd === 'beginTrans' || (WRITE_CMD.test(db.cmd) && Date.now() - armedAt < 5000))) {
          // あきらめた保存が残っていれば、うまくいかなかったとして終わりにしてから、新しい保存を数える
          if (saving) end(false);
          start();
        }
        if (saving) {
          db.save = saving;
          db.at = Date.now();
          // 書き込みを送った（返事より先に、ページが確定を送ることがあるので、送ったときに数える）
          if (WRITE_CMD.test(db.cmd)) saving.wrote = true;
          saving.pending += 1;
          clearTimeout(saving.idle);
          if (!db.sync) xhr.addEventListener('loadend', function () { done(xhr); });
        }
      } catch (e) {}
    }
    try {
      return send.apply(this, arguments);
    } finally {
      // 同期の通信（beginTrans・commit など）は、send が戻ったときに終わっている
      if (db && db.sync && db.save) done(xhr);
    }
  };
})();
true;
`);

/**
 * ページが、読み込まずにアドレスだけ変えるときに、アプリに知らせる（ページが動き出す前に入れる。ページが pushState を控えておく前に包む）。
 *   - pushState・replaceState: 変える前に知らせる（moved なし）。Android は、これも読み込みの始まり（onLoadStart）として知らせてくるので、
 *     アプリはこの URL への始まりを読み込みとして扱わない（扱うと、保存の見張り・ダイアログの状態を片づけてしまう）
 *   - # の付け替え・戻る進む（hashchange・popstate）: 変わったあとに知らせる（moved）。アプリが、いまのページの URL を覚えておくため
 * src/components/EzcraftWebView/EzcraftWebView.tsx の onLoadStart
 */
export const HISTORY_WATCH_JS = compactJs(`
(function () {
  if (window.__myappHistoryWatch) return;
  window.__myappHistoryWatch = true;
  var post = function (url, moved) {
    try { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'urlChange', url: url, moved: moved })); } catch (e) {}
  };
  ['pushState', 'replaceState'].forEach(function (name) {
    var original = window.history && window.history[name];
    if (typeof original !== 'function') return;
    window.history[name] = function (state, title, url) {
      try { post(url == null ? location.href : new URL(String(url), document.baseURI).href, false); } catch (e) {}
      return original.apply(this, arguments);
    };
  });
  window.addEventListener('hashchange', function () { post(location.href, true); });
  window.addEventListener('popstate', function () { post(location.href, true); });
})();
true;
`);

/** ページが動き出す前に入れる（2の開いた側）。handoff は開いた元から預かったもの */
export function openerStubJs(handoff: Handoff | null): string {
  if (!handoff || (!handoff.appData && !handoff.name)) return 'true;';
  return `
(function () {
  try {
    var name = ${JSON.stringify(handoff.name)};
    var data = JSON.parse(${JSON.stringify(handoff.appData ?? '{}')});
    var params = JSON.parse(${JSON.stringify(handoff.params ?? '{}')}) || {};
    if (name) window.name = name;

    // 開いた元が Forms('画面') で作り、名前で預けておく「画面の情報」の代わり（引数の出し入れだけ）
    var cached = { uniqueId: name };
    Object.defineProperties(cached, {
      getParam: { value: function (key) { return key && key in params ? params[key] : key && key in this ? this[key] : null; } },
      getParams: { value: function () { return params; } },
      setParam: { value: function (key, value) { params[key] = value; } },
      closedCb: { value: function () {}, writable: true },
      closed: { value: function (cb) { this.closedCb = cb; } }
    });
    var forms = {
      _getUniqueId: function () { return name || ''; }, // 開いた元が最後に開いた画面の名前（= この画面）
      _getCashedform: function (id) { return name && id === name ? cached : undefined; },
      _delCashedform: function () {}
    };
    var app = { data: data };
    // views は空にしておく: EZCraft の Runapp.js は、読み込みのときに opener.FALCON.views.RunApp を見て「いちばん元の窓」を探す
    // （findMainWindow）。views がないとそこで止まり、読み込みのときの残りの準備（窓の登録など）がされなかった（2026-11-22）。
    // 空なら、この画面がいちばん元の窓になる（開いた元は、本物の EZCraft の窓ではないので、それで合っている）
    window.opener = { closed: false, App: app, FALCON: { apps: { procedure: { App: app, Forms: forms } }, views: {} } };
  } catch (e) {}
})();
true;
`;
}

/**
 * 近道のために、ページの準備ができたら決まったボタンを1回押す。
 * readyKey があれば App.data にそのデータ（ログインした人の情報など）が入るのを待つ。
 * どちらの場合も、ボタンが見えていて、EZCraft の読み込み中の表示が出ていないことを待ってから押す。
 * 押した結果開く画面は、アプリがこの画面と入れ替えて出す（EzcraftWebView の autoClick。残りの段はその画面で押す）。
 */
export function autoClickJs(button: string, readyKey: string): string {
  return `
(function () {
  var tries = 0;
  var stable = 0;
  var timer = setInterval(function () {
    tries++;
    // アプリがあきらめた（覆いを外して、ページを見せた）。あとから押すと、使う人が見ている画面を勝手に進めてしまう
    if (tries > 120 || window.__myappAutoClickStop) { clearInterval(timer); return; }
    var P = window.FALCON && FALCON.apps && FALCON.apps.procedure;
    var data = P && P.App && P.App.data;
    var readyKey = ${JSON.stringify(readyKey)};
    if (readyKey && !(data && data[readyKey])) return;
    var loading = document.getElementById('loadingIcon');
    if (loading && loading.offsetParent !== null) { stable = 0; return; }
    var target = document.querySelector('#' + ${JSON.stringify(button)} + ' .tcc-btn');
    if (!target || target.getBoundingClientRect().width === 0) { stable = 0; return; }
    if (++stable < 3) return; // 描き終わって落ち着くまで、少し待つ
    clearInterval(timer);
    target.click();
  }, 150);
})();
true;
`;
}

/**
 * 読み直したページを、前のスクロール位置に戻す。
 * EZCraft は中身をあとから描くので、ページがその位置まで伸びるのを待ってから戻す（長くても数秒であきらめる）
 */
export function restoreScrollJs(position: { y: number; target: string }): string {
  if (position.y <= 0) return '';
  return `
(function () {
  var y = ${Math.round(position.y)};
  var target = ${JSON.stringify(position.target)};
  // EZCraft は描き終わったあとに先頭へ戻すことがあるので、戻せてからもしばらく（2.5秒）見張る。
  // 指で触ったら、それ以上は動かさない（使う人のスクロールを邪魔しない）
  var start = Date.now();
  var reached = 0;
  var touched = false;
  document.addEventListener('touchstart', function () { touched = true; }, { capture: true, once: true });
  var timer = setInterval(function () {
    if (touched || Date.now() - start > 10000) { clearInterval(timer); return; }
    var el = target ? document.querySelector(target) : document.scrollingElement || document.documentElement;
    if (!el) return;
    if (Math.abs(el.scrollTop - y) >= 4 && el.scrollHeight >= y + el.clientHeight * 0.5) el.scrollTop = y;
    if (Math.abs(el.scrollTop - y) < 4) {
      if (!reached) reached = Date.now();
      else if (Date.now() - reached > 2500) clearInterval(timer);
    }
  }, 150);
})();
true;
`;
}

/**
 * 重ねて開いた画面が「登録」などで閉じて戻ってきたときに、元の画面で走らせる。
 * ページを丸ごと読み直す代わりに、Web 版と同じく、その画面が用意した「閉じたあとの処理」（データだけ読み直す）を呼ぶ。
 * できる画面だけ（アプリごとの調整が window.__myappChildClosed を用意したもの）。できたかどうかを childRefreshed で返す。
 *
 * 読み直しのあいだは、一覧はそのまま見えていて、変わった行だけが新しくなるようにする:
 *  - 読み込み中の印（画面をおおう、くるくる）を出さない（myapp-quiet-refresh。src/webview/page/ezcraftSkin.ts の CSS）。
 *    保存できたことは、アプリが上の知らせで伝えている
 *  - ページの高さを今のままに保つ。EZCraft は一覧をいったん空にしてから描き直すので、そのあいだページが画面1枚ぶんまで
 *    縮み、見ていた位置が先頭へ押し戻されていた（2026-11-18、シミュレーターで 422px → 0）
 *  - 中の箱（#main など）がスクロールしていた画面では、高さを保っても箱の位置は戻されるので、見ていた位置に戻す
 *  - 描き直した一覧を、アプリの見た目に整える前の姿で見せない。ふだんの整え直しは、描き直しが続くあいだ 0.06 秒ずつ
 *    先へのびるので、そのあいだ EZCraft のままの一覧（並びも違う）が一瞬見えていた（2026-11-18）。
 *    読み直しのあいだは、中身が変わったら、次に画面を描く直前（requestAnimationFrame）に整え直す
 * 読み直しの通信が終わって描き直しも済んだら（通信がなくなって 0.8 秒）、すぐ元に戻す。長くても 10 秒
 */
export function childClosedJs(label: string, position: { y: number; target: string }): string {
  return `
(function () {
  var root = document.documentElement;
  var body = document.body;
  var page = document.scrollingElement || root;
  var y = ${Math.round(position.y)};
  var target = ${JSON.stringify(position.target)};
  if (window.__myappChildRefreshEnd) window.__myappChildRefreshEnd();
  var keepHeight = body.style.minHeight;
  root.classList.add('myapp-quiet-refresh');
  body.style.minHeight = page.scrollHeight + 'px';
  var timer = null;
  var framePending = false;
  var restyle = new MutationObserver(function () {
    if (framePending || !window.__myappRestyleNow) return;
    framePending = true;
    requestAnimationFrame(function () {
      framePending = false;
      window.__myappRestyleNow();
    });
  });
  restyle.observe(body, { childList: true, subtree: true });
  var end = function () {
    clearInterval(timer);
    restyle.disconnect();
    root.classList.remove('myapp-quiet-refresh');
    body.style.minHeight = keepHeight;
    window.__myappChildRefreshEnd = null;
  };
  window.__myappChildRefreshEnd = end;
  var ok = false;
  try { ok = !!(window.__myappChildClosed && window.__myappChildClosed(${JSON.stringify(label)})); } catch (e) {}
  try { window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'childRefreshed', ok: ok })); } catch (e) {}
  if (!ok) { end(); return; }
  // 指で触ったら、それ以上は位置を動かさない（使う人のスクロールを邪魔しない）
  var touched = false;
  document.addEventListener('touchstart', function () { touched = true; }, { capture: true, once: true });
  var start = Date.now();
  timer = setInterval(function () {
    var box = target ? document.querySelector(target) : null;
    if (box && y > 0 && !touched && Math.abs(box.scrollTop - y) >= 4 && box.scrollHeight >= y + box.clientHeight * 0.5) box.scrollTop = y;
    var waited = Date.now() - start;
    if (waited < 10000 && (waited < 500 || (window.__myappXhrIdle && !window.__myappXhrIdle(800)))) return;
    end();
  }, 150);
})();
true;
`;
}

/**
 * 歩数を読める（iPhone はヘルスケア・Android はヘルスコネクト）ことを、ページが動き出す前に知らせる
 * （使えるときだけ、歩数の登録に入れる。sourceName は、知らせに出す呼び名。src/platform/health.ts の healthSourceName）
 */
export function healthFlagJs(available: boolean, sourceName = 'ヘルスケア'): string {
  return available ? `window.__myappHealth = true;\nwindow.__myappHealthName = ${JSON.stringify(sourceName)};\n` : '';
}

/** ページが頼んだ歩数を返す（steps が null なら、読めなかった） */
export function stepsReplyJs(id: string, steps: number | null): string {
  return `window.__myappStepsReply && window.__myappStepsReply(${JSON.stringify(id)}, ${steps === null ? 'null' : Math.max(0, Math.round(steps))}); true;`;
}

/**
 * 給与・賞与明細: Face ID で明細を開けることを、ページに伝える（kind は「Face ID」などの名前。null なら使えない）。
 * ページは、パスワードのダイアログに「Face ID で開く」を出し、開いたときに自分から頼む（appStyles.ts の L_Payslip）
 */
export function pwBioJs(kind: string | null): string {
  return `window.__myappPwBio = ${JSON.stringify(kind)};\n`;
}

/** 給与・賞与明細: Face ID で読んだパスワードを、ページの欄に入れて開く（null なら、読めなかった） */
export function pwFillJs(password: string | null): string {
  return `window.__myappPwFill && window.__myappPwFill(${JSON.stringify(password)}); true;`;
}

/** 入力欄に入れておく値を、ページに渡す（ページが動き出す前に。値は短い文字だけ: src/shortcuts/launch.ts の shortValues） */
export function prefillJs(prefill: Record<string, string> | null): string {
  return prefill ? `window.__myappPrefill = ${JSON.stringify(prefill)};\n` : '';
}

/** ページに、画面の下の空けておく高さ（ホームに戻るバー）を CSS の変数 --myapp-safe-bottom で伝える */
export function safeAreaJs(bottom: number): string {
  return `document.documentElement.style.setProperty('--myapp-safe-bottom', '${Math.round(bottom)}px');\n`;
}

/**
 * ページに入れるスクリプトを、1本ずつ try で囲んでつなぐ。1本が動いている途中で例外を出しても、続くスクリプト
 * （ブリッジ・保存の見張り・見た目の直し）は動く。文法の誤りはここでは防げないので、scripts/check-page-scripts.ts で確かめる
 */
export function joinScripts(parts: string[]): string {
  return (
    parts
      .filter((js) => js.trim() !== '' && js.trim() !== 'true;')
      .map((js) => `try {\n${js}\n} catch (e) { try { console.error('[myapp]', e); } catch (_) {} }\n`)
      .join('') + 'true;\n'
  );
}
