// セキュリティチェックで直したところ（外からのリンク）。
import { redirectSystemPath } from '../app/+native-intent';

describe('外からアプリを開くリンク（+native-intent）', () => {
  test('起動したリンクは、中身を見ずに最初の画面から始める', () => {
    expect(redirectSystemPath({ path: 'lincrea://run/L_Tims/frmLTiMSTop?auto=frmLTiMSTop_btnApply', initial: true })).toBe('/');
  });
  test('開いているときに来たリンクでは、何もしない', () => {
    expect(redirectSystemPath({ path: 'lincrea://run/L_Tims/frmApply_zangyo?launch=x', initial: false })).toBeNull();
    expect(redirectSystemPath({ path: 'lincrea://file?uri=file:///etc/passwd', initial: false })).toBeNull();
  });
});
