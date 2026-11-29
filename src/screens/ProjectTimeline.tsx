import React from 'react';
import { View } from 'react-native';
import { daysBetween } from '../domain/dates';
import { T } from '../ui/primitives';
import { colors, styles } from '../ui/theme';

export interface TimelineEntry {
  id: string;
  label: string;
  target: string;
  forecast: string | null;
  actual?: boolean;
}
export default function ProjectTimeline({
  start,
  entries,
}: {
  start: string;
  entries: TimelineEntry[];
}) {
  const end = [start, ...entries.flatMap((e) => [e.target, ...(e.forecast ? [e.forecast] : [])])]
    .sort()
    .at(-1)!;
  const duration = Math.max(1, daysBetween(start, end));
  const percent = (day: string): `${number}%` =>
    `${Math.max(0, Math.min(100, (daysBetween(start, day) / duration) * 100))}%`;
  return (
    <View style={[styles.card, { gap: 18 }]}>
      <T style={styles.sectionTitle}>Delivery timeline</T>
      <T style={styles.caption}>
        Solid line: capacity forecast or recorded completion · Outline marker: target date
      </T>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <T style={styles.caption}>{start}</T>
        <T style={styles.caption}>{end}</T>
      </View>
      {entries.map((entry) => (
        <View key={entry.id} style={{ gap: 9 }}>
          <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
            <T style={{ fontFamily: 'DMSans_600SemiBold', fontSize: 13 }}>{entry.label}</T>
            <T style={styles.caption}>
              Target {entry.target} · {entry.actual ? 'Completed' : 'Forecast'}{' '}
              {entry.forecast ?? 'not available'}
            </T>
          </View>
          <View
            aria-hidden={true}
            style={{ height: 12, marginHorizontal: 5, justifyContent: 'center' }}
          >
            <View style={{ height: 4, backgroundColor: colors.line, borderRadius: 4 }}>
              {entry.forecast && (
                <View
                  style={{
                    height: 4,
                    width: percent(entry.forecast),
                    backgroundColor: entry.forecast > entry.target ? colors.amber : colors.accent,
                    borderRadius: 4,
                  }}
                />
              )}
            </View>
            <View
              style={{
                position: 'absolute',
                left: percent(entry.target),
                marginLeft: -5,
                width: 10,
                height: 10,
                borderRadius: 5,
                borderColor: colors.ink,
                borderWidth: 2,
                backgroundColor: '#fff',
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
