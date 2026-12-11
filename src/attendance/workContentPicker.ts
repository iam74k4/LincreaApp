// 作業内訳を選ぶシートの並べ方。大分類（開発・管理…）ごとに小見出しで区切り、下の小さい字は中分類にする。
// 大分類は最初に出てきた順（ページの一覧と同じ番号順）、同じ大分類の中も番号順のまま。

/** 作業内訳（ページの m_work_content の 1 行。並べるのに使う所だけ） */
type Content = { id: string; major: string; mid: string; name: string };

/** シートの 1 行（group はその行の上の小見出し） */
export type ContentChoice = { value: string; label: string; detail?: string; group?: string };

export function workContentChoices(contents: readonly Content[]): ContentChoice[] {
  const order = [...new Set(contents.map((c) => c.major))];
  return [...contents]
    .sort((a, b) => order.indexOf(a.major) - order.indexOf(b.major))
    .map((c) => ({
      value: c.id,
      label: c.name,
      // 中分類が大分類や名前と同じ（その他 / その他）なら、重ねて出さない
      detail: c.mid && c.mid !== c.major && c.mid !== c.name ? c.mid : undefined,
      group: c.major || undefined,
    }));
}
