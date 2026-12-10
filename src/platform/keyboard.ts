// 入力欄のキーボードの種類のうち、端末で名前が違うもの。キーボードの出入りの知らせ方も、端末で違うので、ここにまとめる。
import { Dimensions, Keyboard, Platform, type KeyboardEvent, type KeyboardTypeOptions } from 'react-native';

/**
 * 英数字の ID（ユーザー名など）を打つ欄のキーボード。日本語のキーボードを使っている人にも、英字の配列を最初から出す
 * （指定しないと、かなの配列が出て、切り替えてから打つことになる）。
 *
 * iPhone: 英字のキーボード（ascii-capable。iPhone だけの指定）。
 * Android: 英字だけを出す指定がないので、メールアドレス用のキーボード（英字の配列に「@」が付く）。
 *          英字になる指定はもう1つ（visible-password）あるが、パスワードの欄と見分けにくくなるので使わない
 */
export const ID_KEYBOARD: KeyboardTypeOptions = Platform.OS === 'ios' ? 'ascii-capable' : 'email-address';

/**
 * パスワードの欄のキーボード。隠しているあいだは、どの端末も英字の配列を出す。目のボタンで見えるようにすると
 * ふつうの欄になり、iPhone ではかなの配列に変わる（打ったパスワードが、かなになる）。見えているあいだも英字にする。
 *
 * iPhone: 英字のキーボード（ascii-capable）。隠しているあいだに付けていても、変わらない。
 * Android: 指定しない。見えるパスワード用の指定（visible-password）はあるが、隠す・見せるを切り替える欄で
 *          文字が隠れたままになるか、実機で確かめていないので、まだ使わない
 */
export const PASSWORD_KEYBOARD: KeyboardTypeOptions = Platform.OS === 'ios' ? 'ascii-capable' : 'default';

/**
 * キーボードの上端が動いたら知らせる。top は上端の位置（ウインドウの上から。引っ込んだら null）。event は、
 * 画面を同じ動きで動かすために Keyboard.scheduleLayoutAnimation に渡すもの。返す関数で、知らせを止める。
 *
 * iPhone: 動き始めに知らせる（keyboardWillChangeFrame。出る・引っ込む・高さが変わる、どれも）。
 *         「クロスフェードのトランジションを優先」がオンだと、引っ込むときに高さ 0・位置 0 で知らせてくるので、引っ込んだことにする。
 * Android: 動き終えてから知らせる（keyboardDidShow・keyboardDidHide。前もって知らせる仕組みがない）。
 *          端まで描く（edge-to-edge）ので、キーボードが出ても画面は縮まない。アプリの側で上へずらす
 */
export function watchKeyboard(onChange: (top: number | null, event: KeyboardEvent) => void): () => void {
  const hidden = (e: KeyboardEvent) => e.endCoordinates.height === 0 || e.endCoordinates.screenY >= Dimensions.get('screen').height - 1;
  const subs =
    Platform.OS === 'ios'
      ? [Keyboard.addListener('keyboardWillChangeFrame', (e) => onChange(hidden(e) ? null : e.endCoordinates.screenY, e))]
      : [
          Keyboard.addListener('keyboardDidShow', (e) => onChange(hidden(e) ? null : e.endCoordinates.screenY, e)),
          Keyboard.addListener('keyboardDidHide', (e) => onChange(null, e)),
        ];
  return () => subs.forEach((sub) => sub.remove());
}
