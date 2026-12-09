// 明細の中身（給与・賞与・SAP・源泉徴収票）: 名前・所属・支給日、差引支給額、組ごとの項目と値。
// 閲覧パスワードを確かめていなければ（一覧を通らずに来たとき）、中身を読まない。
import { router } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Button, Empty, Loaded, Row, Screen, Section } from '../../components/ui/kit';
import { dateLabel } from '../../components/ui/pickers';
import { useServerData } from '../../components/ui/useServerData';
import { sizes, useColors } from '../../core/theme';
import type { PayslipEntry } from '../../models/payslip';
import { netPay } from '../../payslip/payslipRules';
import { isPayslipUnlocked, loadPayslipDetail, notePayslipOpened } from '../../payslip/payslipSource';
import { useSession } from '../../session/SessionContext';
import { usePrivacyScreen } from '../../components/ui/usePrivacyScreen';

export function PayslipDetailScreen({ entry }: { entry: PayslipEntry }) {
  usePrivacyScreen('payslip-detail');
  const { session } = useSession();
  const unlocked = session ? isPayslipUnlocked(session) : false;
  if (!unlocked) {
    return (
      <Screen>
        <Empty text="明細の一覧から開いてください。" />
        <Button title="一覧へ戻る" kind="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }
  return <Detail entry={entry} />;
}

function Detail({ entry }: { entry: PayslipEntry }) {
  const { session } = useSession();
  const c = useColors();
  // 中身がない（null）と、読み込み中（data が null）を分けるため、包んで持つ
  const detail = useServerData(async (signal) => ({ found: await loadPayslipDetail(session!, entry, { signal }) }), [session, entry.kind, entry.payDateRaw]);

  useEffect(() => {
    if (session) notePayslipOpened(session, entry);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Screen refreshing={detail.refreshing} onRefresh={detail.refresh}>
      <Loaded data={detail.data} failure={detail.failure} loading={detail.loading} onRetry={detail.reload}>
        {({ found: d }) => {
          if (!d) return <Empty text="この明細の中身が見つかりませんでした。" />;
          const net = entry.kind === '源泉' ? null : netPay(d.sections);
          return (
            <>
              <View style={[styles.head, { backgroundColor: c.card }]}>
                <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
                  {entry.title || entry.kind}
                </Text>
                <Text style={[styles.sub, { color: c.textSecondary }]}>{entry.kind === '源泉' ? `${entry.payDate.slice(0, 4)}年分` : `支給日 ${dateLabel(entry.payDate)}`}</Text>
                <Text style={[styles.sub, { color: c.textSecondary }]}>{[d.header.dept, d.header.post, d.header.name].filter(Boolean).join('　')}</Text>
                {net ? (
                  <View style={styles.net}>
                    <Text style={[styles.netLabel, { color: c.textSecondary }]}>差引支給額</Text>
                    <Text style={[styles.netValue, { color: c.text }]}>{net}円</Text>
                  </View>
                ) : null}
              </View>
              {d.sections.map((s) => (
                <Section key={s.title} title={s.title}>
                  {s.items.map((item, i) => (
                    <Row key={`${item.label}-${i}`} first={i === 0} label={item.label} value={item.value} />
                  ))}
                </Section>
              ))}
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { borderRadius: sizes.cardRadius, padding: 16, gap: 4 },
  title: { fontSize: 20, fontWeight: '700' },
  sub: { fontSize: 14 },
  net: { marginTop: 10, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  netLabel: { fontSize: 14 },
  netValue: { fontSize: 26, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
