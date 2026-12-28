import { StyleSheet } from 'react-native';
export const colors = {
  bg: '#F7F8F4',
  sidebar: '#F0F2EB',
  white: '#FFFFFF',
  ink: '#243D35',
  text: '#33493F',
  muted: '#55685C',
  faint: '#657369',
  line: '#E3E8DF',
  accent: '#2D6753',
  light: '#E6EFE6',
  lime: '#D7E9AE',
  amber: '#805C24',
  amberBg: '#FBF3E5',
  red: '#A34D43',
  redBg: '#F9ECE8',
  blue: '#7898BD',
};
export const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  card: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 14,
    padding: 24,
  },
  title: { fontFamily: 'Manrope_700Bold', fontSize: 30, letterSpacing: -1, color: colors.ink },
  subtitle: { fontSize: 14, color: colors.muted, lineHeight: 22 },
  label: { fontFamily: 'DMSans_600SemiBold', fontSize: 12, color: colors.text, marginBottom: 7 },
  input: {
    fontFamily: 'DMSans_400Regular',
    fontSize: 14,
    color: colors.ink,
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#D7DED3',
    borderRadius: 7,
    minHeight: 42,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  sectionTitle: {
    fontFamily: 'Manrope_700Bold',
    fontSize: 17,
    color: colors.ink,
    letterSpacing: -0.4,
  },
  caption: { fontSize: 12, color: colors.muted, lineHeight: 18 },
  tableHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 43,
    borderBottomWidth: 1,
    borderColor: colors.line,
    backgroundColor: '#F8FAF6',
    paddingHorizontal: 18,
  },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 64,
    borderBottomWidth: 1,
    borderColor: '#EDF0EA',
    paddingHorizontal: 18,
    gap: 12,
  },
  chip: {
    borderRadius: 6,
    paddingHorizontal: 9,
    paddingVertical: 5,
    backgroundColor: colors.light,
  },
  error: {
    backgroundColor: colors.redBg,
    padding: 15,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#EACCC4',
  },
});
const usdFormat = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
export const financialMoney = (amount: number) => usdFormat.format(amount);
const compactUsd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  notation: 'compact',
  maximumFractionDigits: 1,
});
export const money = (amount: number, compact = false) =>
  compact ? compactUsd.format(amount) : financialMoney(amount);
const fteFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 20 });
export const formatFte = (value: number) =>
  value !== 0 && Math.abs(value) < 1e-20 ? String(value) : fteFormat.format(value);
const roundedNumber = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
export const number = (n: number) => roundedNumber.format(n);
export const monthLabel = (month: string, short = false) =>
  new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    ...(short ? {} : { year: '2-digit' }),
    timeZone: 'UTC',
  });
