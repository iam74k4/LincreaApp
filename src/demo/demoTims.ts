// デモの勤怠 TiMS（L_Tims）。本物と同じ画面の ID で作る（近道 src/shortcuts/shortcuts.ts と同じ行き先になるように）:
//   frmLTiMSTop      … お知らせとメニュー
//   frmAttendance    … 勤務表（上に今日と未登録の日、その下にほかの日）
//   frmAttendanceDtl … 1日の勤怠実績の登録（先の平日は登録できないが、その日の有給休暇を申請できる）
//   frmApply         … 申請のメニューと、申請の状況
//   frmApply_zangyo  … 残業申請
//   frmApply_yukyu   … 有給休暇申請（勤怠実績登録から開いたときは、その日付が入っている）
import { DEMO_PERSON } from './demoAccount';
import { addDays, dayLabel, daysOfMonth, isWeekend, monthLabel, monthOf, parseDay } from './demoDates';
import { esc, openAttrs } from './demoHtml';
import {
  ATTENDANCE_KINDS,
  attendanceMonths,
  PAID_LEAVE_DAYS,
  recordOf,
  statusOf,
  unregisteredDays,
  type Application,
  type DayStatus,
  type DemoState,
} from './demoStore';

export type DemoPage = { title: string; body: string; script?: string };

const STATUS_TAG: Record<DayStatus, string> = {
  registered: '<span class="tag ok">登録済み</span>',
  unregistered: '<span class="tag ng">未登録</span>',
  today: '<span class="tag wait">今日</span>',
  holiday: '<span class="tag off">休日</span>',
  future: '',
};

const KIND_NAME = { zangyo: '残業申請', yukyu: '有給休暇申請' } as const;

function applicationTag(a: Application): string {
  if (a.status === '承認済み') return '<span class="tag ok">承認済み</span>';
  if (a.status === '取り下げ') return '<span class="tag off">取り下げ</span>';
  return '<span class="tag wait">承認待ち</span>';
}

/** その日の有給休暇の申請（取り下げたものは数えない）。なければ undefined */
function leaveOn(state: DemoState, day: string): Application | undefined {
  return state.applications.find((a) => a.kind === 'yukyu' && a.day === day && a.status !== '取り下げ');
}

function dayRow(state: DemoState, day: string): string {
  const status = statusOf(state, day);
  const record = recordOf(state, day);
  const leave = leaveOn(state, day);
  const sub = record
    ? record.start
      ? `${record.kind}　${record.start}〜${record.end}（休憩 ${record.rest}）`
      : record.kind
    : status === 'holiday'
      ? '所定休日'
      : status === 'future'
        ? leave
          ? `有給休暇（${leave.detail}）を${leave.status === '承認済み' ? '取得予定' : '申請中'}`
          : isWeekend(day)
            ? '所定休日'
            : '予定なし'
        : status === 'today' && isWeekend(day)
          ? '所定休日'
          : 'まだ登録していません';
  // 先の日は登録できないが、平日なら開ける（その日の有給休暇を申請するため）
  const tappable = status !== 'future' || !isWeekend(day);
  return `<div class="row${tappable ? ' chev' : ''}" ${tappable ? openAttrs('frmAttendanceDtl', { day }) : ''}>
  <div class="main"><div class="title">${esc(dayLabel(day))}</div><div class="sub">${esc(sub)}</div></div>
  ${STATUS_TAG[status]}
</div>`;
}

function top(state: DemoState): DemoPage {
  const pending = state.applications.filter((a) => a.status === '承認待ち').length;
  return {
    // 題名は、マイアプリの一覧の名前と同じ（本物の画面も、一覧の名前のまま開く）
    title: '勤怠 TiMS',
    body: `
<div class="pad muted">👤 ${esc(DEMO_PERSON)}（第1開発部）</div>
<h2>お知らせ</h2>
<div class="card">
  <div class="row"><div class="main"><div class="title">年末年始の勤怠締めについて</div><div class="sub">12月分の締めは 1月5日（月）です。早めの登録をお願いします。</div></div></div>
  <div class="row"><div class="main"><div class="title">在宅勤務の区分を追加しました</div><div class="sub">在宅で勤務した日は「在宅勤務」を選んでください。</div></div></div>
</div>
<div class="card">
  <div class="row chev" ${openAttrs('frmAttendance')}><div class="tile">🗓</div><div class="main"><div class="title">勤務表</div><div class="sub">毎日の登録</div></div></div>
  <div class="row chev" ${openAttrs('frmApply')}><div class="tile">📝</div><div class="main"><div class="title">申請（残業・休暇など）</div><div class="sub">申請と、その状況</div></div>${pending ? `<span class="tag wait">申請中 ${pending}</span>` : ''}</div>
</div>`,
  };
}

function attendance(state: DemoState, q: URLSearchParams): DemoPage {
  const months = attendanceMonths(state);
  const month = months.includes(q.get('month') ?? '') ? (q.get('month') as string) : monthOf(state.today);
  const index = months.indexOf(month);
  const prev = months[index - 1];
  const next = months[index + 1];
  const days = daysOfMonth(month);
  const missing = unregisteredDays(state).filter((d) => monthOf(d) === month || month === monthOf(state.today));
  const isCurrent = month === monthOf(state.today);
  const todayRecord = recordOf(state, state.today);
  // 上に出した日（今日・過ぎたのに未登録の日）は、下の一覧でくり返さない（本物の勤務表と同じ分け方）
  const onTop = new Set([...(isCurrent ? [state.today] : []), ...missing]);
  const rest = days.filter((d) => !onTop.has(d));
  return {
    title: '勤務表',
    body: `
<div class="pad" style="display:flex;align-items:center;justify-content:space-between">
  ${prev ? `<a class="btn small sub" ${openAttrs('frmAttendance', { month: prev })}>‹ 前の月</a>` : '<span></span>'}
  <strong>${esc(monthLabel(month))}</strong>
  ${next ? `<a class="btn small sub" ${openAttrs('frmAttendance', { month: next })}>次の月 ›</a>` : '<span></span>'}
</div>
${
  isCurrent
    ? `<h2>今日</h2>
<div class="card">${dayRow(state, state.today)}</div>
${
  // 休みの日（土日）には、大きなボタンで登録をすすめない（休日に出勤した日は、上の行から登録できる）
  todayRecord || isWeekend(state.today) ? '' : `<a class="btn" ${openAttrs('frmAttendanceDtl', { day: state.today })}>今日の勤怠を登録する</a>`
}`
    : ''
}
${
  missing.length
    ? `<h2>過ぎたのに未登録の日（${missing.length}日）</h2>
<div class="card">${missing.map((d) => dayRow(state, d)).join('')}</div>`
    : ''
}
${onTop.size ? '<h2>ほかの日</h2>' : ''}
<div class="card">${rest.map((d) => dayRow(state, d)).join('')}</div>`,
  };
}

function attendanceDetail(state: DemoState, q: URLSearchParams): DemoPage {
  const day = q.get('day') ?? state.today;
  if (day > state.today) {
    const leave = leaveOn(state, day);
    return {
      title: '勤怠実績登録',
      body: `
<h2>${esc(dayLabel(day))}</h2>
<div class="card pad">先の日は、まだ登録できません。</div>
${
  !parseDay(day) || isWeekend(day)
    ? ''
    : leave
      ? `<div class="card pad muted">この日の有給休暇（${esc(leave.detail)}）は、${leave.status === '承認済み' ? '承認済みです' : '申請中です'}。</div>`
      : `<a class="btn sub" ${openAttrs('frmApply_yukyu', { day }, { sheet: true })}>この日の有給休暇を申請する</a>`
}`,
    };
  }
  const record = recordOf(state, day) ?? { kind: '出勤', start: '09:00', end: '18:00', rest: '01:00', note: '' };
  // 休憩は時刻ではなく長さ。時刻の欄（type="time"）にすると、英語の Android では「1:00 AM」と出ていた（2026-12-09）
  const restOptions = (current: string) =>
    [...new Set(['00:00', '00:30', '00:45', '01:00', '01:30', '02:00', current])]
      .sort()
      .map((v) => `<option value="${esc(v)}"${v === current ? ' selected' : ''}>${esc(v.replace(/^0(\d)/, '$1'))}</option>`)
      .join('');
  const options = ATTENDANCE_KINDS.map((k) => `<option${k === record.kind ? ' selected' : ''}>${esc(k)}</option>`).join('');
  return {
    title: '勤怠実績登録',
    body: `
<form data-action="attendance.save" data-back="1">
  <input type="hidden" name="day" value="${esc(day)}">
  <h2>${esc(dayLabel(day))}</h2>
  <div class="card">
    <label class="field"><span>区分</span><select name="kind" id="kind">${options}</select></label>
    <div id="times">
      <label class="field"><span>出勤</span><input type="time" name="start" value="${esc(record.start || '09:00')}"></label>
      <label class="field"><span>退勤</span><input type="time" name="end" value="${esc(record.end || '18:00')}"></label>
      <label class="field"><span>休憩</span><select name="rest">${restOptions(record.rest || '01:00')}</select></label>
    </div>
    <label class="field"><span>備考</span><textarea name="note" maxlength="200" placeholder="（任意）">${esc(record.note)}</textarea></label>
  </div>
  <div class="error"></div>
  <button class="btn" type="submit">登録</button>
</form>
<a class="btn sub" ${openAttrs('frmApply_zangyo', { day }, { sheet: true })}>この日の残業を申請する</a>`,
    script: `
(function () {
  var kind = document.getElementById('kind');
  var times = document.getElementById('times');
  function sync() {
    var working = kind.value === '出勤' || kind.value === '在宅勤務';
    times.classList.toggle('hidden', !working);
    Array.prototype.forEach.call(times.querySelectorAll('input'), function (i) { i.disabled = !working; });
  }
  kind.addEventListener('change', sync);
  sync();
})();`,
  };
}

function apply(state: DemoState): DemoPage {
  // 日付の新しい順（申請した順のままだと、日付がばらばらに並ぶ）
  const rows = [...state.applications]
    .sort((a, b) => b.day.localeCompare(a.day))
    .map(
      (a) => `<div class="row">
  <div class="main"><div class="title">${esc(KIND_NAME[a.kind])}</div>
  <div class="sub">${esc(dayLabel(a.day))}・${esc(a.kind === 'zangyo' ? `${a.detail} まで` : a.detail)}</div>
  <div class="sub">${esc(a.reason)}</div></div>
  ${applicationTag(a)}
  ${a.status === '承認待ち' ? `<button class="btn small danger" data-action="apply.cancel" data-data="${esc(JSON.stringify({ id: a.id }))}" data-confirm="この申請を取り下げますか？">取り下げ</button>` : ''}
</div>`,
    )
    .join('');
  return {
    title: '申請',
    body: `
<div class="card">
  <div class="row chev" ${openAttrs('frmApply_zangyo')}><div class="tile">⏱</div><div class="main"><div class="title">残業申請</div><div class="sub">決められた時間より長く働くとき</div></div></div>
  <div class="row chev" ${openAttrs('frmApply_yukyu')}><div class="tile">🏖</div><div class="main"><div class="title">有給休暇申請</div><div class="sub">残り ${PAID_LEAVE_DAYS} 日</div></div></div>
</div>
<h2>申請の状況</h2>
<div class="card">${rows || '<div class="pad muted">申請はありません。</div>'}</div>`,
  };
}

function zangyo(state: DemoState, q: URLSearchParams): DemoPage {
  const day = q.get('day') ?? state.today;
  return {
    title: '残業申請',
    body: `
<form data-action="apply.create" data-back="1">
  <input type="hidden" name="kind" value="zangyo">
  <div class="card">
    <label class="field"><span>日付</span><input type="date" name="day" value="${esc(day)}" max="${esc(addDays(state.today, 31))}"></label>
    <label class="field"><span>終わる予定の時刻</span><input type="time" name="detail" value="20:00"></label>
    <label class="field"><span>理由</span><textarea name="reason" maxlength="200" placeholder="例: リリース前の確認のため"></textarea></label>
  </div>
  <p class="muted" style="margin:0 20px 12px">申請すると、上長に承認の依頼が届きます。</p>
  <div class="error"></div>
  <button class="btn" type="submit">申請</button>
</form>`,
  };
}

function yukyu(state: DemoState, q: URLSearchParams): DemoPage {
  // 勤怠実績登録から開いたときは、その日（明日より後の日だけ。有給休暇は、先の日のもの）。ほかは 1 週間後
  const asked = q.get('day') ?? '';
  const day = parseDay(asked) && asked > state.today ? asked : addDays(state.today, 7);
  const pending = state.applications.filter((a) => a.kind === 'yukyu' && a.status === '承認待ち').length;
  return {
    title: '有給休暇申請',
    body: `
<div class="card pad center">
  <div class="muted">有給休暇の残り</div>
  <div class="big">${PAID_LEAVE_DAYS}<span style="font-size:17px"> 日</span></div>
  ${pending ? `<div class="muted">申請中 ${pending} 件</div>` : ''}
</div>
<form data-action="apply.create" data-back="1">
  <input type="hidden" name="kind" value="yukyu">
  <div class="card">
    <label class="field"><span>日付</span><input type="date" name="day" value="${esc(day)}" min="${esc(addDays(state.today, 1))}"></label>
    <div class="field" style="padding:10px 16px"><div class="muted" style="margin-bottom:6px">取る時間</div>
      <div class="seg">
        <label><input type="radio" name="detail" value="全日" checked><span>全日</span></label>
        <label><input type="radio" name="detail" value="午前"><span>午前</span></label>
        <label><input type="radio" name="detail" value="午後"><span>午後</span></label>
      </div>
    </div>
    <label class="field"><span>理由</span><textarea name="reason" maxlength="200">私用のため</textarea></label>
  </div>
  <div class="error"></div>
  <button class="btn" type="submit">申請</button>
</form>`,
  };
}

/** 勤怠 TiMS のデモのページ。知らない画面なら null */
export function timsPage(state: DemoState, form: string, q: URLSearchParams): DemoPage | null {
  switch (form) {
    case 'frmLTiMSTop':
      return top(state);
    case 'frmAttendance':
      return attendance(state, q);
    case 'frmAttendanceDtl':
      return attendanceDetail(state, q);
    case 'frmApply':
      return apply(state);
    case 'frmApply_zangyo':
      return zangyo(state, q);
    case 'frmApply_yukyu':
      return yukyu(state, q);
    default:
      return null;
  }
}
