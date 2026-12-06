// 入力欄のキーボードの種類のうち、端末で名前が違うもの。
import { Platform, type KeyboardTypeOptions } from 'react-native';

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
