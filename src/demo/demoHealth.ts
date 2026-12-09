// 審査用のデモの健康診断（サーバーには聞かない。アプリのメモリの中だけ。アプリを閉じたら初めに戻る）。
import type { Checkup, CheckupForm, HealthHome } from '../models/health';
import { DEMO_PERSON, DEMO_USERNAME } from './demoAccount';

let checkup: Checkup | null = null;

function fresh(year: string): Checkup {
  return {
    year,
    reserved: false,
    checkedUp: false,
    adjusted: '',
    reported: '',
    course: 'A',
    dueDate: '',
    reserveAgencyKind: '',
    reserveAgencyName: '',
    checkupDate: '',
    agencyKind: '',
    agencyName: '',
    married: true,
    spouse: { registered: false, date: '', agencyKind: '', agencyName: '', name: 'デモ 花子', dependent: '1', adjusted: '' },
  };
}

/** 今日の年度（4 月から） */
function yearOf(today: string): string {
  const y = Number(today.slice(0, 4));
  return String(Number(today.slice(5, 7)) >= 4 ? y : y - 1);
}

export function demoHealthHome(today: string): HealthHome {
  return {
    years: [yearOf(today)],
    notices: [{ kind: 'お知らせ', date: today, text: '健康診断の予約受付を始めました（見本）' }],
  };
}

export function demoCheckupForm(today: string): CheckupForm {
  const year = yearOf(today);
  if (!checkup || checkup.year !== year) checkup = fresh(year);
  return {
    person: { empId: DEMO_USERNAME, name: DEMO_PERSON.replace(' ', '　'), honbuName: 'デモ本部', deptName: 'デモ部 見本課', deptCode: 'demo' },
    checkup: { ...checkup, spouse: { ...checkup.spouse } },
    period: { start: `${year}-04-01`, end: `${Number(year) + 1}-03-31` },
  };
}

/** デモの行を書き換える（画面の登録・取消） */
export function updateDemoCheckup(change: (c: Checkup) => Checkup): void {
  if (checkup) checkup = change(checkup);
}
