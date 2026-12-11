// 各種申請（近道から開く）: 勤怠 TiMS の「申請」のタブへ
import { Redirect } from 'expo-router';

export default function Route() {
  return <Redirect href={{ pathname: '/tims', params: { tab: 'apply' } }} />;
}
