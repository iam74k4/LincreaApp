// 会社のデータの字を、画面で読みやすい字にそろえる（見せるときだけ。サーバーへ送る字や、比べる字は変えない）。
// 半角カナ（ﾗｲﾌﾌﾟﾗﾝ）は全角に、全角の英数字（ＩＴ）は半角にする。○付き数字や全角のかっこ・空白は、そのまま残す。

/** 半角カナを全角に、全角の英数字を半角にする */
export function tidyText(text: string): string {
  return text
    .replace(/[｡-ﾟ]+/g, (m) => m.normalize('NFKC'))
    .replace(/[０-９Ａ-Ｚａ-ｚ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
}
