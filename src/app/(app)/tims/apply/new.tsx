// 新規申請（form: frmApply_zangyo など。date: 初めに入れておく日）
import { Stack, useLocalSearchParams } from 'expo-router';

import { formLabel, isApplyForm } from '../../../../apply/applyRules';
import { Empty } from '../../../../components/ui/kit';
import { NewApplyScreen } from '../../../../screens/tims/ApplyScreens';

export default function Route() {
  const { form, date } = useLocalSearchParams<{ form: string; date?: string }>();
  const f = String(form ?? '');
  if (!isApplyForm(f)) {
    return (
      <>
        <Stack.Screen options={{ title: '申請' }} />
        <Empty text="この申請の画面はありません。申請の一覧から選んでください。" />
      </>
    );
  }
  return (
    <>
      <Stack.Screen options={{ title: formLabel(f) }} />
      <NewApplyScreen form={f} date={date && /^\d{4}-\d{2}-\d{2}$/.test(String(date)) ? String(date) : undefined} />
    </>
  );
}
