import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { addDays, daysBetween } from '../domain/dates';
import {
  clipTimelineSpan,
  roadmapStatusLabels,
  timelineBuckets,
  timelinePoint,
  type RoadmapGroup,
  type RoadmapRow,
} from '../domain/roadmap';
import { Chip, T } from './primitives';
import { colors, monthLabel, styles } from './theme';

const rowHeight = 104;
const headerHeight = 48;
const groupHeight = 34;
export function RoadmapChart({
  groups,
  months,
  start,
  end,
  horizonStart,
  horizonEnd,
  scale,
  selectedId,
  onSelect,
}: {
  groups: RoadmapGroup[];
  months: string[];
  start: string;
  end: string;
  horizonStart: string;
  horizonEnd: string;
  scale: 'month' | 'quarter';
  selectedId?: string;
  onSelect: (row: RoadmapRow) => void;
}) {
  const width = Math.max(720, months.length * (scale === 'month' ? 110 : 44));
  const duration = Math.max(1, daysBetween(start, end));
  const buckets = timelineBuckets(months, scale);
  const entries: ({ kind: 'group'; group: RoadmapGroup } | { kind: 'row'; row: RoadmapRow })[] =
    groups.flatMap((group) => [
      { kind: 'group' as const, group },
      ...group.rows.map((row) => ({ kind: 'row' as const, row })),
    ]);
  return (
    <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
      <View style={[styles.wrap, { padding: 18, gap: 20 }]}>
        <T style={styles.caption}>▱ Planned window</T>
        <T style={styles.caption}>━ Forecast window</T>
        <T style={styles.caption}>┄ Unfinished at horizon</T>
        <T style={styles.caption}>◇ Milestone target</T>
        <T style={styles.caption}>● Milestone forecast / completion</T>
      </View>
      <ScrollView style={{ maxHeight: 620 }} nestedScrollEnabled>
        <View style={{ flexDirection: 'row' }}>
          <View style={{ width: 265, borderRightWidth: 1, borderColor: colors.line }}>
            <View style={{ height: headerHeight, padding: 15, backgroundColor: colors.sidebar }}>
              <T style={styles.label}>Project · select to inspect</T>
            </View>
            {entries.map((entry) =>
              entry.kind === 'group' ? (
                <View
                  key={`group:${entry.group.id}`}
                  style={{
                    height: groupHeight,
                    paddingHorizontal: 14,
                    justifyContent: 'center',
                    backgroundColor: '#EDF2EA',
                  }}
                >
                  <T
                    accessibilityRole="header"
                    numberOfLines={1}
                    style={{ fontFamily: 'DMSans_600SemiBold', fontSize: 12 }}
                  >
                    {entry.group.name}
                  </T>
                </View>
              ) : (
                <Pressable
                  key={entry.row.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Inspect ${entry.row.project.name}${entry.row.teamId ? `, ${entry.row.teamLabel}` : ''}`}
                  accessibilityState={{ selected: selectedId === entry.row.id }}
                  onPress={() => onSelect(entry.row)}
                  style={{
                    height: rowHeight,
                    padding: 12,
                    gap: 5,
                    borderBottomWidth: 1,
                    borderColor: colors.line,
                    backgroundColor: selectedId === entry.row.id ? colors.light : '#fff',
                  }}
                >
                  <T numberOfLines={2} style={{ fontFamily: 'DMSans_600SemiBold', fontSize: 13 }}>
                    {entry.row.project.name}
                  </T>
                  <T numberOfLines={1} style={{ fontSize: 11, color: colors.muted }}>
                    P{entry.row.project.priority} · {entry.row.teamLabel}
                  </T>
                  <Chip
                    tone={
                      entry.row.status === 'at_risk'
                        ? 'amber'
                        : entry.row.status === 'on_track'
                          ? 'green'
                          : 'neutral'
                    }
                  >
                    {roadmapStatusLabels[entry.row.status]}
                  </Chip>
                </Pressable>
              ),
            )}
          </View>
          <ScrollView
            horizontal
            style={{ flex: 1 }}
            nestedScrollEnabled
            showsHorizontalScrollIndicator
          >
            <View style={{ width }}>
              <View style={{ height: headerHeight, backgroundColor: colors.sidebar }}>
                {buckets.map((bucket) => (
                  <View
                    key={bucket.key}
                    style={{
                      position: 'absolute',
                      left: (daysBetween(start, bucket.start) / duration) * width,
                      width: (daysBetween(bucket.start, bucket.end) / duration) * width,
                      height: headerHeight,
                      borderLeftWidth: 1,
                      borderColor: colors.line,
                      padding: 12,
                    }}
                  >
                    <T style={{ fontSize: 12, fontFamily: 'DMSans_600SemiBold' }}>
                      {scale === 'month' ? monthLabel(bucket.label) : bucket.label}
                    </T>
                  </View>
                ))}
              </View>
              {entries.map((entry) => {
                if (entry.kind === 'group')
                  return (
                    <View
                      key={`group:${entry.group.id}`}
                      style={{ height: groupHeight, backgroundColor: '#EDF2EA' }}
                    />
                  );
                const row = entry.row;
                const planned = clipTimelineSpan(
                  row.project.startDate,
                  row.project.deadline,
                  start,
                  end,
                );
                const forecastStart =
                  row.project.startDate > horizonStart ? row.project.startDate : horizonStart;
                const unresolved =
                  !row.forecastDate && row.status !== 'needs_sizing' && row.status !== 'archived';
                const predicted =
                  row.status === 'archived' || row.status === 'needs_sizing'
                    ? null
                    : clipTimelineSpan(
                        forecastStart,
                        row.forecastDate ?? addDays(horizonEnd, -1),
                        start,
                        end,
                      );
                const tone = row.status === 'at_risk' ? colors.amber : colors.accent;
                return (
                  <Pressable
                    key={row.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${row.project.name}: planned ${row.project.startDate} to ${row.project.deadline}; forecast ${row.forecastDate ?? (unresolved ? 'unfinished at forecast horizon' : 'not available')}; ${row.markers.length} milestones. Inspect project.`}
                    onPress={() => onSelect(row)}
                    style={{
                      height: rowHeight,
                      borderBottomWidth: 1,
                      borderColor: colors.line,
                      backgroundColor: selectedId === row.id ? '#F4F8EF' : '#fff',
                    }}
                  >
                    {buckets.map((bucket) => (
                      <View
                        key={bucket.key}
                        aria-hidden={true}
                        style={{
                          position: 'absolute',
                          left: (daysBetween(start, bucket.start) / duration) * width,
                          top: 0,
                          bottom: 0,
                          borderLeftWidth: 1,
                          borderColor: '#EDF0EA',
                        }}
                      />
                    ))}
                    {planned && (
                      <View
                        aria-hidden={true}
                        style={{
                          position: 'absolute',
                          top: 15,
                          left: planned.left * width,
                          width: Math.max(2, planned.width * width),
                          height: 14,
                          borderWidth: 1,
                          borderColor: '#85988A',
                          borderRadius: 3,
                          backgroundColor: '#E8EEE5',
                        }}
                      />
                    )}
                    {predicted && (
                      <View
                        aria-hidden={true}
                        style={{
                          position: 'absolute',
                          top: 41,
                          left: predicted.left * width,
                          width: Math.max(2, predicted.width * width),
                          height: 14,
                          borderWidth: unresolved ? 2 : 0,
                          borderStyle: unresolved ? 'dashed' : 'solid',
                          borderColor: tone,
                          borderRadius: 3,
                          backgroundColor: unresolved ? 'transparent' : tone,
                        }}
                      />
                    )}
                    {!planned && !predicted && (
                      <T style={[styles.caption, { position: 'absolute', left: 16, top: 32 }]}>
                        {row.project.startDate >= end
                          ? 'Starts after this window →'
                          : row.project.deadline < start
                            ? '← Target before this window'
                            : 'No forecast available'}
                      </T>
                    )}
                    {predicted && (predicted.clippedEnd || unresolved) && (
                      <T
                        aria-hidden={true}
                        style={{ position: 'absolute', right: 4, top: 36, color: tone }}
                      >
                        →
                      </T>
                    )}
                    {row.markers.flatMap((marker) => {
                      const target = timelinePoint(marker.milestone.targetDate, start, end);
                      const result = marker.forecastDate
                        ? timelinePoint(marker.forecastDate, start, end)
                        : null;
                      return [
                        target !== null ? (
                          <View
                            key={`${marker.milestone.id}:target`}
                            aria-hidden={true}
                            style={{
                              position: 'absolute',
                              left: target * width - 4,
                              top: 73,
                              width: 8,
                              height: 8,
                              transform: [{ rotate: '45deg' }],
                              borderWidth: 1.5,
                              borderColor: colors.ink,
                              backgroundColor: '#fff',
                            }}
                          />
                        ) : null,
                        result !== null ? (
                          <View
                            key={`${marker.milestone.id}:forecast`}
                            aria-hidden={true}
                            style={{
                              position: 'absolute',
                              left: result * width - 4,
                              top: 87,
                              width: 8,
                              height: 8,
                              borderRadius: 4,
                              backgroundColor:
                                marker.onTime === false || marker.state === 'blocked'
                                  ? colors.amber
                                  : colors.accent,
                            }}
                          />
                        ) : null,
                      ];
                    })}
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
        </View>
      </ScrollView>
      <T style={[styles.caption, { padding: 16 }]}>
        Scroll for more projects and later dates. Forecast windows include waiting time before
        capacity is allocated. Dashed windows have no completion date within the model horizon.
        Select a row for exact dates and milestone details.
      </T>
    </View>
  );
}
