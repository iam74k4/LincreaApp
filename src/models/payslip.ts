// 給与・賞与の明細、源泉徴収票、住民税の通知書の形（どの外部 API から読んでも、この形に直してから渡す）。

/** 明細の種類（取り込みの CSV の 1 列目） */
export const PAYSLIP_KINDS = ['給与', '賞与', 'SAP', '源泉'] as const;
export type PayslipKind = (typeof PAYSLIP_KINDS)[number];

export function isPayslipKind(value: string): value is PayslipKind {
  return (PAYSLIP_KINDS as readonly string[]).includes(value);
}

/** 一覧の 1 行 */
export type PayslipEntry = {
  kind: PayslipKind;
  /** 明細の名前（例の形: 「2026年11月 給与」） */
  title: string;
  /** 支給日（'YYYY-MM-DD'） */
  payDate: string;
  /** サーバーの支給日の字のまま（明細を読むときに、そのまま条件に使う） */
  payDateRaw: string;
};

/** 明細の升目（給与・賞与）。キーは 'R01_C01' の形、値は復号した字（空は ''） */
export type PayslipCells = Readonly<Record<string, string>>;

/** 源泉徴収票。キーは表の列の名前、値は復号した字（日本語の列は decodeURI したもの） */
export type WithholdingFields = Readonly<Record<string, string>>;

/** 明細のヘッダー（名前・所属・役職） */
export type PayslipHeader = { name: string; dept: string; post: string };

/** 住民税の通知書のファイル */
export type TaxNoticeFile = { name: string; mimeType: string; base64: string };

/** 画面に出す 1 項目（値は書式を整えた字） */
export type PayslipItem = { label: string; value: string };

/** 画面に出す組（勤怠・支給・控除・合計など） */
export type PayslipSection = { title: string; items: PayslipItem[] };

/** 開いた明細（給与・賞与・SAP・源泉） */
export type PayslipDetail = { header: PayslipHeader; sections: PayslipSection[] };
