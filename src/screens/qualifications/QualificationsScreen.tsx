// 資格取得者の検索: 取得年度・春秋・資格名・姓・名で探して、名前と資格と取得年度を並べる。
import { useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button, Empty, Field, Loaded, Note, Row, Screen, Section } from '../../components/ui/kit';
import { SelectField, type Option } from '../../components/ui/pickers';
import { failureOf, useServerData, useWithSession, type LoadFailure } from '../../components/ui/useServerData';
import { useColors } from '../../core/theme';
import type { QualificationHit, QualificationQuery } from '../../models/qualification';
import { findQualifications, loadQualificationFilters } from '../../qualifications/qualificationsSource';
import { useSession } from '../../session/SessionContext';

const EMPTY: QualificationQuery = { year: '', season: '', exam: '', lastName: '', firstName: '' };
const ALL: Option<string> = { value: '', label: 'すべて' };

export function QualificationsScreen() {
  const { session } = useSession();
  const c = useColors();
  const filters = useServerData((signal) => loadQualificationFilters(session!, { signal }), [session]);
  const withSession = useWithSession();
  const [query, setQuery] = useState<QualificationQuery>(EMPTY);
  const [hits, setHits] = useState<QualificationHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [failure, setFailure] = useState<LoadFailure | null>(null);
  const current = useRef<AbortController | null>(null);

  const search = async () => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    setSearching(true);
    setFailure(null);
    try {
      const found = await withSession(() => findQualifications(session!, query, { signal: controller.signal }));
      if (!controller.signal.aborted) setHits(found);
    } catch (e) {
      if (!controller.signal.aborted) setFailure(failureOf(e));
    } finally {
      if (!controller.signal.aborted) setSearching(false);
    }
  };
  const clear = () => {
    current.current?.abort();
    setQuery(EMPTY);
    setHits(null);
    setFailure(null);
    setSearching(false);
  };

  return (
    <Screen refreshing={filters.refreshing} onRefresh={filters.refresh}>
      <Loaded data={filters.data} failure={filters.failure} loading={filters.loading} onRetry={filters.reload}>
        {(f) => (
          <>
            <Section title="条件">
              <SelectField
                first
                label="取得年度"
                value={query.year}
                options={[ALL, ...f.years.map((y) => ({ value: y, label: `${y}年度` }))]}
                onChange={(year) => setQuery({ ...query, year })}
                placeholder="すべて"
              />
              <SelectField
                label="春・秋"
                value={query.season}
                options={[ALL, ...f.seasons]}
                onChange={(season) => setQuery({ ...query, season })}
                placeholder="すべて"
              />
              <SelectField label="資格名" value={query.exam} options={[ALL, ...f.exams]} onChange={(exam) => setQuery({ ...query, exam })} placeholder="すべて" />
              <Field label="姓" value={query.lastName} onChangeText={(lastName) => setQuery({ ...query, lastName })} maxLength={20} returnKeyType="search" onSubmitEditing={search} />
              <Field label="名" value={query.firstName} onChangeText={(firstName) => setQuery({ ...query, firstName })} maxLength={20} returnKeyType="search" onSubmitEditing={search} />
            </Section>
            <View style={styles.buttons}>
              <View style={styles.button}>
                <Button title="クリア" kind="secondary" onPress={clear} />
              </View>
              <View style={styles.button}>
                <Button title="検索" onPress={search} busy={searching} />
              </View>
            </View>
            {searching && hits === null ? (
              <ActivityIndicator color={c.textSecondary} />
            ) : failure ? (
              <Note text={failure.message} />
            ) : hits === null ? (
              <Empty text={'条件を選んで「検索」を押してください。'} />
            ) : hits.length === 0 ? (
              <Empty text={'該当する人はいません。\n条件を変えて、もう一度検索してください。'} />
            ) : (
              <Section title={`${hits.length}件`}>
                {hits.map((h, i) => (
                  <Row key={`${h.name}-${h.exam}-${h.year}-${i}`} first={i === 0} label={h.name} detail={`${h.exam}\n${h.year}`} />
                ))}
              </Section>
            )}
          </>
        )}
      </Loaded>
    </Screen>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: 'row', gap: 10 },
  button: { flex: 1 },
});
