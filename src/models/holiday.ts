// 会社の休日（勤怠 TiMS の休日の表）。どの外部 API から取ってきても、この形に直してから渡す
// （いまは EZCraft の内部の口。src/server/ezcraft/holidays.ts）。

export type Holiday = {
  /** 日付（'YYYY-MM-DD'。日本の暦の日） */
  date: string;
};
