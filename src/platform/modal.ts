// シート（RN の Modal）を閉じ終えたことが分かるか。
//
// iPhone: 閉じる動きの途中で確かめ（Alert）を出すと、iOS がそれを出さずに捨てる。閉じ終えたときに Modal の onDismiss が届くので、
//         それを待ってから出す。
// Android: onDismiss は届かない（RN の Modal は iOS だけ）。確かめは閉じる途中でも出るので、隠したときに、そのまま出してよい。
import { Platform } from 'react-native';

/** Modal の onDismiss（閉じ終えた知らせ）が届くか */
export const MODAL_REPORTS_DISMISS = Platform.OS === 'ios';
