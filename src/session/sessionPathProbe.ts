// 開発中だけ: ログインしたら、内部の口（ログインのセッション）から会社の休日を一度読み、件数と時間をログに出す。
// WebView を使わずに読めることの確かめ（docs/native-architecture.md の段階1）。画面が内部の口を使い始めたら（段階2）消す。
// データそのもの（日付）はログに出さない。元日が入っているか（日付が1日ずれていないか）だけを出す。
import { fetchHolidays, ServerError } from '../attendance/calendarSource';

export function probeSessionPath(): void {
  if (!__DEV__) return;
  const at = Date.now();
  fetchHolidays()
    .then((holidays) => {
      const newYear = holidays.some((h) => h.date.endsWith('-01-01'));
      console.log(`[内部の口の確かめ] 休日 ${holidays.length}件 元日あり=${newYear} ${((Date.now() - at) / 1000).toFixed(2)}秒`);
    })
    .catch((e: unknown) => {
      // サーバーの文は、この決まった SQL（休日の表を読むだけ）への返事なので、人のデータは入らない。調べるために短く出す
      const detail = e instanceof ServerError ? ` ${e.detail.slice(0, 160)}` : '';
      console.log(`[内部の口の確かめ] 読めなかった: ${e instanceof Error ? e.constructor.name : typeof e}${detail}`);
    });
}
