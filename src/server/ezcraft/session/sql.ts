// 内部の口（getData）に送る SQL を組み立てる。値は必ずここで文字に直して埋める（そのまま文字をつなげない）。
//
//   sql`select holiday_dt from s_holiday where holiday_dt >= ${from} order by holiday_dt`
//
// ${...} に入れた値は、MySQL の文字・数・NULL に直して埋める（文字は '...' で囲み、\ と ' などを \ で逃がす。
// mysqljs の escape と同じ）。表と項目の名前は値として埋めない（コードに書いたものだけを使う）。
// 配列は「'a', 'b'」にする（IN (${ids}) と書く）。空の配列は、何も選ばない SQL になって気づきにくいので、投げる。
// 別の sql`...` を ${...} に入れると、そのままつなぐ（条件を組み合わせるとき）。

/** 組み立て済みの SQL（sql`...` と joinSql だけが作る。text を持つだけの物は、SQL として埋めない） */
class SqlFragment {
  constructor(readonly text: string) {
    Object.freeze(this);
  }
}

export type Sql = SqlFragment;

type Scalar = string | number | boolean | null | undefined;
export type SqlValue = Scalar | Sql | readonly Scalar[];

export function sql(strings: TemplateStringsArray, ...values: SqlValue[]): Sql {
  let text = strings[0];
  values.forEach((value, i) => {
    text += toSqlText(value) + strings[i + 1];
  });
  return make(text);
}

/** いくつかの sql`...` を、separator でつなぐ（条件を and でつなぐときなど）。空なら空の SQL */
export function joinSql(parts: readonly Sql[], separator: ', ' | ' and ' | ' or ' | ' '): Sql {
  return make(parts.map((part) => part.text).join(separator));
}

/** 表と項目の名前（コードに書いた物だけを渡す。'K1.R01_C01' のような「別名.列」まで）。それ以外の字があれば投げる */
export function ident(name: string): Sql {
  if (!/^[A-Za-z_]\w*(\.[A-Za-z_]\w*)?$/.test(name)) throw new Error('SQL の名前が正しくありません');
  return make(name);
}

/** LIKE の % と _ と \ を、文字そのものとして探すように逃がす（sql`... like ${'%' + likeText(s) + '%'}` と使う） */
export function likeText(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function make(text: string): Sql {
  return new SqlFragment(text);
}

function toSqlText(value: SqlValue): string {
  if (value instanceof SqlFragment) return value.text;
  if (Array.isArray(value)) {
    if (value.length === 0) throw new Error('SQL に空の一覧を入れようとしました');
    return value.map(scalarText).join(', ');
  }
  return scalarText(value as Scalar);
}

function scalarText(value: Scalar): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('SQL に数でない値を入れようとしました');
    return String(value);
  }
  if (typeof value === 'string') return quote(value);
  throw new Error('SQL に入れられない値です');
}

const ESCAPES: Record<string, string> = {
  '\0': '\\0',
  '\b': '\\b',
  '\t': '\\t',
  '\n': '\\n',
  '\r': '\\r',
  '\x1a': '\\Z',
  '"': '\\"',
  "'": "\\'",
  '\\': '\\\\',
};

function quote(value: string): string {
  return `'${value.replace(/[\0\b\t\n\r\x1a"'\\]/g, (c) => ESCAPES[c])}'`;
}
