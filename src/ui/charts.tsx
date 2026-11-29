import React from 'react';
import { View } from 'react-native';
import Svg, { Circle, G, Line, Path, Text as SvgText } from 'react-native-svg';
import { colors, money, monthLabel } from './theme';
import type { Forecast } from '../domain/types';
export function SpendChart({
  forecast,
  cumulative = false,
}: {
  forecast: Forecast;
  cumulative?: boolean;
}) {
  const rows = forecast.monthlyCosts;
  const w = 800,
    h = 245,
    left = 53,
    right = 30,
    top = 22,
    bottom = 35;
  const values = rows.map((r) => (cumulative ? r.cumulative : r.total));
  const max = Math.max(...values, 1) * 1.2;
  const x = (i: number) => left + (i * (w - left - right)) / Math.max(1, rows.length - 1);
  const y = (v: number) => h - bottom - (v / max) * (h - top - bottom);
  const path = values.map((v, i) => `${i ? 'L' : 'M'} ${x(i)} ${y(v)}`).join(' ');
  return (
    <View style={{ width: '100%', aspectRatio: 800 / 245 }}>
      <Svg
        viewBox={`0 0 ${w} ${h}`}
        width="100%"
        height="100%"
        accessibilityLabel={`${cumulative ? 'Cumulative' : 'Monthly'} engineering expense chart. Detailed values are in the financial forecast table.`}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => (
          <G key={frac}>
            <Line
              x1={left}
              x2={w - right}
              y1={y(max * frac)}
              y2={y(max * frac)}
              stroke={colors.line}
              strokeDasharray={frac ? '3 5' : undefined}
            />
            <SvgText
              x={left - 12}
              y={y(max * frac) + 4}
              textAnchor="end"
              fill={colors.muted}
              fontSize={10}
              fontFamily="DMSans_400Regular"
            >
              {money(max * frac, true)}
            </SvgText>
          </G>
        ))}
        {!!values.length && (
          <>
            <Path
              d={`${path} L ${x(values.length - 1)} ${h - bottom} L ${x(0)} ${h - bottom} Z`}
              fill="#E9F0DE"
            />
            <Path d={path} stroke={colors.accent} strokeWidth={2.5} fill="none" />
            {values.map(
              (v, i) =>
                (i === 0 || i === values.length - 1 || i % Math.ceil(values.length / 5) === 0) && (
                  <Circle
                    key={i}
                    cx={x(i)}
                    cy={y(v)}
                    r={3.5}
                    fill="#FFF"
                    stroke={colors.accent}
                    strokeWidth={2}
                  />
                ),
            )}
          </>
        )}
        {rows.map(
          (r, i) =>
            (i % Math.ceil(rows.length / 6) === 0 || i === rows.length - 1) && (
              <SvgText
                key={r.month}
                x={x(i)}
                y={h - 8}
                textAnchor="middle"
                fill={colors.muted}
                fontSize={10}
                fontFamily="DMSans_400Regular"
              >
                {monthLabel(r.month)}
              </SvgText>
            ),
        )}
      </Svg>
    </View>
  );
}
