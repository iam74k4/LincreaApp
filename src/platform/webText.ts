// ページ（WebView）の文字を、端末の文字の大きさの設定に合わせる方法のうち、端末で違うもの。
import { Platform } from 'react-native';

/**
 * ページの文字の大きさを、ページの CSS（-webkit-text-size-adjust）で変えるか。
 *
 * iPhone（WKWebView）: 端末の文字の大きさに合わせないので、CSS で大きくする（src/webview/page/ezcraftSkin.ts の textScaleJs）。
 * Android: WebView が自分で合わせる。大きさは WebView の textZoom で決める（CSS の指定は効かないので、入れない）。
 *          textZoom は iPhone では使われないので、どの端末にも渡してよい
 */
export const PAGE_TEXT_BY_CSS = Platform.OS === 'ios';
