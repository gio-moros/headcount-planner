import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import type { ProjectionMonth } from '../domain/roadmap';
import { T } from './primitives';
import { colors, formatFte, monthLabel, styles } from './theme';

export interface ProjectionSeries {
  label: string;
  key:
    | 'headcount'
    | 'fte'
    | 'available'
    | 'scheduled'
    | 'cost'
    | 'cumulative'
    | 'targetCompletions'
    | 'forecastCompletions';
  color: string;
  dashed?: boolean;
}
export function ProjectionChart({
  title,
  description,
  rows,
  series,
  selectedMonth,
  onMonth,
  format,
}: {
  title: string;
  description: string;
  rows: ProjectionMonth[];
  series: ProjectionSeries[];
  selectedMonth: string;
  onMonth: (month: string) => void;
  format: (n: number) => string;
}) {
  const w = 640,
    h = 235,
    left = 62,
    right = 22,
    top = 20,
    bottom = 35;
  const max = Math.max(1, ...series.flatMap((s) => rows.map((row) => row[s.key]))) * 1.15;
  const x = (i: number) =>
    rows.length <= 1 ? (w + left - right) / 2 : left + (i / (rows.length - 1)) * (w - left - right);
  const y = (v: number) => h - bottom - (v / max) * (h - top - bottom);
  const selectedIndex = rows.findIndex((row) => row.month === selectedMonth);
  const selected = rows[selectedIndex];
  return (
    <View style={[styles.card, { flex: 1, minWidth: 300, gap: 10 }]}>
      <T accessibilityRole="header" style={styles.sectionTitle}>
        {title}
      </T>
      <T style={styles.caption}>{description}</T>
      <View style={{ width: '100%', aspectRatio: w / h }}>
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${w} ${h}`}
          accessibilityLabel={`${title}. ${description} Values are available in the monthly table and CSV. Use Inspect month to select a month.`}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((fraction) => (
            <G key={fraction}>
              <Line
                x1={left}
                x2={w - right}
                y1={y(max * fraction)}
                y2={y(max * fraction)}
                stroke={colors.line}
                strokeDasharray="3 4"
              />
              <SvgText
                x={left - 10}
                y={y(max * fraction) + 4}
                textAnchor="end"
                fill={colors.muted}
                fontSize={10}
                fontFamily="DMSans_400Regular"
              >
                {format(max * fraction)}
              </SvgText>
            </G>
          ))}
          {selectedIndex >= 0 && (
            <Line
              x1={x(selectedIndex)}
              x2={x(selectedIndex)}
              y1={top}
              y2={h - bottom}
              stroke={colors.muted}
              strokeDasharray="2 4"
            />
          )}
          {series.map((s) => (
            <G key={s.key}>
              <Path
                d={rows.map((row, i) => `${i ? 'L' : 'M'} ${x(i)} ${y(row[s.key])}`).join(' ')}
                fill="none"
                stroke={s.color}
                strokeWidth={2.5}
                strokeDasharray={s.dashed ? '6 5' : undefined}
              />
              {rows.map((row, i) => (
                <Circle
                  key={row.month}
                  cx={x(i)}
                  cy={y(row[s.key])}
                  r={i === selectedIndex ? 4.5 : 2.3}
                  fill={s.dashed ? '#fff' : s.color}
                  stroke={s.color}
                  strokeWidth={1.5}
                />
              ))}
            </G>
          ))}
          {rows.map((row, i) => (
            <G key={row.month}>
              {(i % Math.max(1, Math.ceil(rows.length / 5)) === 0 || i === rows.length - 1) && (
                <SvgText
                  x={x(i)}
                  y={h - 8}
                  textAnchor="middle"
                  fill={colors.muted}
                  fontSize={10}
                  fontFamily="DMSans_400Regular"
                >
                  {monthLabel(row.month)}
                </SvgText>
              )}
              <Rect
                x={i === 0 ? left : (x(i - 1) + x(i)) / 2}
                y={top}
                width={
                  rows.length === 1
                    ? w - left - right
                    : ((i === rows.length - 1 || i === 0 ? 0.5 : 1) * (w - left - right)) /
                      (rows.length - 1)
                }
                height={h - top - bottom}
                fill="transparent"
                onPress={() => onMonth(row.month)}
              />
            </G>
          ))}
        </Svg>
      </View>
      <View style={[styles.wrap, { gap: 15 }]}>
        {series.map((s) => (
          <View key={s.key} style={[styles.row, { gap: 7 }]}>
            <View
              aria-hidden={true}
              style={{
                width: 20,
                borderTopWidth: 2,
                borderColor: s.color,
                borderStyle: s.dashed ? 'dashed' : 'solid',
              }}
            />
            <T style={styles.caption}>
              {s.label}
              {selected ? ` · ${(s.key === 'fte' ? formatFte : format)(selected[s.key])}` : ''}
            </T>
          </View>
        ))}
      </View>
      {selected && <T style={styles.caption}>Selected: {monthLabel(selected.month)}</T>}
    </View>
  );
}
