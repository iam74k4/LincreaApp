// 承認待ち: 勤怠 TiMS の「承認」のタブへ
import { Redirect } from 'expo-router';

export default function Route() {
  return <Redirect href={{ pathname: '/tims', params: { tab: 'approval' } }} />;
}
