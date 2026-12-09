// 選ぶ部品の、文字の直し方（src/components/ui/pickers.tsx）
import { dateLabel, normalizeTime } from '../components/ui/pickers';

jest.mock('expo-symbols', () => ({ SymbolView: () => null }));

describe('normalizeTime（打った時刻を HH:MM に直す）', () => {
  it.each([
    ['930', '09:30'],
    ['0930', '09:30'],
    ['9:30', '09:30'],
    ['９：３０', '09:30'],
    ['9', '09:00'],
    ['1800', '18:00'],
    ['25:15', '25:15'],
    ['', ''],
    ['  ', ''],
  ])('%s → %s', (input, out) => {
    expect(normalizeTime(input)).toBe(out);
  });

  it.each(['12:60', '48:00', 'abc', '9時', '12345'])('%s は読めない（null）', (input) => {
    expect(normalizeTime(input)).toBeNull();
  });
});

describe('dateLabel', () => {
  it('YYYY/MM/DD(曜) にする。空は空', () => {
    expect(dateLabel('2026-12-09')).toBe('2026/12/09(水)');
    expect(dateLabel('')).toBe('');
  });
});
