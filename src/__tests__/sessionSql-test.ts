// 内部の口に送る SQL の組み立て（src/server/ezcraft/session/sql.ts）: 値は必ず文字・数・NULL に直して埋め、SQL を壊させない。
import { joinSql, likeText, sql } from '../server/ezcraft/session/sql';

describe('sql`...`', () => {
  it('文字は \' で囲み、\' と \\ などを \\ で逃がす（mysqljs の escape と同じ）', () => {
    expect(sql`select * from t where a = ${"O'Reilly"}`.text).toBe("select * from t where a = 'O\\'Reilly'");
    expect(sql`${'a\\b'}`.text).toBe("'a\\\\b'");
    expect(sql`${'"x"'}`.text).toBe("'\\\"x\\\"'");
    expect(sql`${'1\n2\r3\t4\0' + '5\b6\x1a'}`.text).toBe("'1\\n2\\r3\\t4\\05\\b6\\Z'");
  });

  it('値で SQL を足そうとしても、ひとつの文字のまま', () => {
    const attack = "x' or '1'='1";
    expect(sql`select * from t where emp_no = ${attack}`.text).toBe("select * from t where emp_no = 'x\\' or \\'1\\'=\\'1'");
    expect(sql`${"\\' or 1=1 -- "}`.text).toBe("'\\\\\\' or 1=1 -- '");
  });

  it('日本語はそのまま', () => {
    expect(sql`${'有給休暇'}`.text).toBe("'有給休暇'");
  });

  it('数・真偽・NULL', () => {
    expect(sql`${12} ${-3.5} ${true} ${false} ${null} ${undefined}`.text).toBe('12 -3.5 true false NULL NULL');
  });

  it('数でない数（NaN・無限）は入れない', () => {
    expect(() => sql`${Number.NaN}`).toThrow();
    expect(() => sql`${Number.POSITIVE_INFINITY}`).toThrow();
  });

  it('配列は「, 」でつなぐ（IN (...) に使う）。空の配列は投げる', () => {
    expect(sql`where id in (${['a', "b'c", 3]})`.text).toBe("where id in ('a', 'b\\'c', 3)");
    expect(() => sql`where id in (${[]})`).toThrow();
  });

  it('組み立てた sql`...` は、そのままつなぐ', () => {
    const cond = sql`emp_no = ${'001'}`;
    expect(sql`select * from t where ${cond} and x = ${1}`.text).toBe("select * from t where emp_no = '001' and x = 1");
  });

  it('組み立てた SQL でない物は入れない（text を持っていても、そのままはつながない）', () => {
    expect(() => sql`${{ name: 'x' } as never}`).toThrow();
    expect(() => sql`${{ text: '1 or 1=1' } as never}`).toThrow();
  });
});

describe('joinSql', () => {
  it('いくつかの条件を and でつなぐ', () => {
    expect(joinSql([sql`a = ${1}`, sql`b = ${'x'}`], ' and ').text).toBe("a = 1 and b = 'x'");
    expect(joinSql([], ' and ').text).toBe('');
  });
});

describe('likeText', () => {
  it('% と _ と \\ を文字として探す形にする（埋めると \\ がもう一段逃がされる）', () => {
    expect(likeText('50%_a\\b')).toBe('50\\%\\_a\\\\b');
    expect(sql`name like ${`%${likeText('10%')}%`}`.text).toBe("name like '%10\\\\%%'");
  });
});
