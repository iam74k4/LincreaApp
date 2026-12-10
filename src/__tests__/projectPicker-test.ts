// プロジェクトを選ぶシート（src/attendance/projectPicker.ts・src/server/ezcraft/tims/day.ts の searchProjects・fetchUsedProjects）:
// 打った文字の分け方、番号の一部でも当たる探し方、今月・先月に使ったものを上に出す並べ方。
import { LAST_MONTH, matchesTerms, OTHERS, projectChoices, projectTerms, THIS_MONTH } from '../attendance/projectPicker';
import { groupsOf } from '../components/ui/pickers';
import { getData } from '../server/ezcraft/session/client';
import { fetchUsedProjects, searchProjects } from '../server/ezcraft/tims/day';

jest.mock('../server/ezcraft/session/client', () => ({ getData: jest.fn() }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('expo-haptics', () => ({ selectionAsync: () => Promise.resolve() }));
jest.mock('../components/ReloginSheet', () => ({ ReloginHost: () => null }));
const mockedGetData = getData as jest.MockedFunction<typeof getData>;

const project = (no: string, name: string, customer = '', team = '') => ({ no, name, customer, team });

describe('projectTerms', () => {
  it('空白（全角も）で語に分け、# は外す。全角の英数は半角の書き方も足す', () => {
    expect(projectTerms('')).toEqual([]);
    expect(projectTerms('  ')).toEqual([]);
    expect(projectTerms('98')).toEqual([['98']]);
    expect(projectTerms('#98414')).toEqual([['98414']]);
    expect(projectTerms('９８　基盤')).toEqual([['９８', '98'], ['基盤']]);
    expect(projectTerms('ＡＢ 商事')).toEqual([['ＡＢ', 'AB'], ['商事']]);
  });
});

describe('matchesTerms', () => {
  it('語を全部含むものだけ。語は、どの欄の一部でもよく、英字の大小は見ない', () => {
    const fields = ['98414', 'デモ 基盤更改', 'デモ物産', 'ABC チーム'];
    expect(matchesTerms(fields, [])).toBe(true);
    expect(matchesTerms(fields, projectTerms('84'))).toBe(true);
    expect(matchesTerms(fields, projectTerms('基盤 物産'))).toBe(true);
    expect(matchesTerms(fields, projectTerms('abc'))).toBe(true);
    expect(matchesTerms(fields, projectTerms('９８４'))).toBe(true);
    expect(matchesTerms(fields, projectTerms('基盤 商事'))).toBe(false);
  });
});

describe('projectChoices', () => {
  const used = [
    { no: '12345', name: '業務システム開発', content: 'プログラミング', date: '2026-12-09' },
    { no: '98415', name: '基盤更改（試験）', content: 'テスト', date: '2026-11-28' },
    { no: '777', name: '前々月の案件', content: '', date: '2026-10-30' },
  ];
  const found = [project('901', '社内業務'), project('12345', '業務システム開発', '商事'), project('98414', '基盤更改', '物産', '基盤'), project('98415', '基盤更改（試験）', '物産')];

  it('何も打っていなければ、今月・先月に使ったもの（新しい順）を上に、ほかをその下に出す', () => {
    expect(projectChoices(found, used, [], '2026-12-10')).toEqual([
      { group: THIS_MONTH, no: '12345', name: '業務システム開発', detail: 'プログラミング' },
      { group: LAST_MONTH, no: '98415', name: '基盤更改（試験）', detail: 'テスト' },
      { group: OTHERS, no: '901', name: '社内業務', detail: '' },
      { group: OTHERS, no: '98414', name: '基盤更改', detail: '物産 / 基盤' },
    ]);
  });

  it('今月・先月は、開いている日の月で決める', () => {
    const choices = projectChoices(found, used, [], '2026-11-05');
    expect(choices.filter((c) => c.group === THIS_MONTH).map((c) => c.no)).toEqual(['98415']);
    expect(choices.filter((c) => c.group === LAST_MONTH).map((c) => c.no)).toEqual(['777']);
  });

  it('使ったものがなければ、小見出しを付けない', () => {
    expect(projectChoices([project('1', 'A')], [], [], '2026-12-10')).toEqual([{ group: undefined, no: '1', name: 'A', detail: '' }]);
  });

  it('打った数があれば、番号がその数で始まるものを先に出す（ほかは探した結果の順）', () => {
    const list = [project('19801', '番号の途中に 98'), project('98414', '基盤更改'), project('500', '名前に 98 を含む'), project('98100', '別の基盤')];
    expect(projectChoices(list, [], projectTerms('98'), '2026-12-10').map((c) => c.no)).toEqual(['98414', '98100', '19801', '500']);
  });

  it('打った語に当たる使ったものだけを上に出す。顧客名で当たって探した結果に入ったものも', () => {
    const terms = projectTerms('物産');
    const hit = [project('98414', '基盤更改', '物産'), project('98415', '基盤更改（試験）', '物産')];
    expect(projectChoices(hit, used, terms, '2026-12-10')).toEqual([
      { group: LAST_MONTH, no: '98415', name: '基盤更改（試験）', detail: 'テスト' },
      { group: OTHERS, no: '98414', name: '基盤更改', detail: '物産' },
    ]);
  });

  it('同じ番号は 1 つに。ほかは limit 件まで', () => {
    const many = [project('1', 'A'), project('1', 'A'), project('2', 'B'), project('3', 'C')];
    expect(projectChoices(many, [], [], '2026-12-10', 2).map((c) => c.no)).toEqual(['1', '2']);
  });
});

describe('groupsOf（探す欄の小見出し）', () => {
  it('続けて同じ group の行をまとめる。group がなければ小見出しなし', () => {
    expect(groupsOf([{ group: 'a', k: 1 }, { group: 'a', k: 2 }, { group: 'b', k: 3 }])).toEqual([
      { title: 'a', items: [{ group: 'a', k: 1 }, { group: 'a', k: 2 }] },
      { title: 'b', items: [{ group: 'b', k: 3 }] },
    ]);
    expect(groupsOf<{ group?: string; k: number }>([{ k: 1 }, { k: 2 }])).toEqual([{ title: undefined, items: [{ k: 1 }, { k: 2 }] }]);
    expect(groupsOf([])).toEqual([]);
  });
});

describe('searchProjects（サーバー）', () => {
  beforeEach(() => mockedGetData.mockReset());

  it('語ごとに、番号（文字にして）・名前・顧客名・チームのどれかに、書き方のどれかを含むものを探す', async () => {
    mockedGetData.mockResolvedValue({ rows: [], truncated: false });
    await searchProjects(projectTerms('９８ 基盤'), '2026-11-10', '2027-01-10');
    const [projects, others] = mockedGetData.mock.calls.map((c) => c[0].text);
    const period = "PRJ_START_YMD <= '2027/01/10' and PRJ_END_YMD >= '2026/11/10'";
    expect(projects).toBe(
      `select * from vm_proj where ${period} and ` +
        "(CAST(PRJ_NO AS CHAR) like '%９８%' or CAST(PRJ_NO AS CHAR) like '%98%' or PRJ_NM like '%９８%' or PRJ_NM like '%98%' or CUST_INC_NM like '%９８%' or CUST_INC_NM like '%98%' or TEAM_NM like '%９８%' or TEAM_NM like '%98%')" +
        " and (CAST(PRJ_NO AS CHAR) like '%基盤%' or PRJ_NM like '%基盤%' or CUST_INC_NM like '%基盤%' or TEAM_NM like '%基盤%') order by PRJ_NO",
    );
    expect(others).toBe(
      `select * from m_proj_int where ${period} and ` +
        "(CAST(PRJ_NO AS CHAR) like '%９８%' or CAST(PRJ_NO AS CHAR) like '%98%' or PRJ_NM like '%９８%' or PRJ_NM like '%98%')" +
        " and (CAST(PRJ_NO AS CHAR) like '%基盤%' or PRJ_NM like '%基盤%') order by PRJ_NO",
    );
  });

  it('語がなければ、期間にかかる全部。% と _ は文字として探す', async () => {
    mockedGetData.mockResolvedValue({ rows: [], truncated: false });
    await searchProjects([], '2026-11-10', '2027-01-10');
    expect(mockedGetData.mock.calls[0][0].text).toBe("select * from vm_proj where PRJ_START_YMD <= '2027/01/10' and PRJ_END_YMD >= '2026/11/10' order by PRJ_NO");
    mockedGetData.mockClear();
    await searchProjects(projectTerms('50%_'), '2026-11-10', '2027-01-10');
    expect(mockedGetData.mock.calls[1][0].text).toContain("PRJ_NM like '%50\\\\%\\\\_%'");
  });
});

describe('fetchUsedProjects（サーバー）', () => {
  it('その人の期間の工数を新しい日から読み、同じプロジェクトは最後に使った日の 1 つに。番号のない行は外す', async () => {
    mockedGetData.mockReset();
    mockedGetData.mockResolvedValue({
      rows: [
        { work_dt: '2026-12-09', proj_no: 12345, proj_nm: '開発', work_detail: 'プログラミング' },
        { work_dt: '2026-12-09', proj_no: '', proj_nm: '', work_detail: '' },
        { work_dt: '2026-12-08', proj_no: 12345, proj_nm: '開発', work_detail: 'テスト' },
        { work_dt: '2026-11-30', proj_no: 901, proj_nm: '社内業務', work_detail: 'その他' },
      ],
      truncated: false,
    });
    expect(await fetchUsedProjects('E001', '2026-11-01', '2027-01-01')).toEqual([
      { no: '12345', name: '開発', content: 'プログラミング', date: '2026-12-09' },
      { no: '901', name: '社内業務', content: 'その他', date: '2026-11-30' },
    ]);
    expect(mockedGetData.mock.calls[0][0].text).toBe(
      "select work_dt, proj_no, proj_nm, work_detail from t_attd_work_details where emp_no = 'E001' and work_dt >= '2026/11/01' and work_dt < '2027/01/01' order by work_dt desc, pk",
    );
    // 一部でよい（上限で切られても、古い分が欠けるだけ）
    expect(mockedGetData.mock.calls[0][1].allowPartial).toBe(true);
  });
});
