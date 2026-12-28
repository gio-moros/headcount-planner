import React, { useState } from 'react';
import Decimal from 'decimal.js';
import { ScrollView, View } from 'react-native';
import { summarizeTeamSpend, type TeamSpend } from '../domain/teams';
import { Button, T } from './primitives';
import { colors, money, number, styles } from './theme';

function amount(value: number, incomplete?: boolean) {
  if (!incomplete) return money(value);
  return value ? money(value) + ' · partial' : 'Unpriced';
}
export function TeamSpendBreakdown({
  teams,
  shared,
  sharedIncomplete = false,
}: {
  teams: TeamSpend[];
  shared: number;
  sharedIncomplete?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const summary = summarizeTeamSpend(teams);
  const total = new Decimal(summary.total).add(shared).toNumber();
  const incomplete = sharedIncomplete || summary.ordered.some((t) => t.incomplete);
  const rows = [
    ...(expanded ? summary.ordered : summary.leading).map((t) => ({ ...t, id: `team:${t.id}` })),
    ...(!expanded && summary.remainingCount
      ? [
          {
            id: 'aggregate',
            name: `${summary.remainingCount} other teams`,
            value: summary.remainingTotal,
            incomplete: summary.ordered.slice(summary.leading.length).some((t) => t.incomplete),
          },
        ]
      : []),
    ...(shared || sharedIncomplete
      ? [{ id: 'shared', name: 'Shared costs', value: shared, incomplete: sharedIncomplete }]
      : []),
  ];
  return (
    <View style={{ gap: 16, marginTop: 18 }}>
      <T style={{ fontFamily: 'Manrope_700Bold', fontSize: 26 }}>{amount(total, incomplete)}</T>
      <ScrollView style={{ maxHeight: 400 }} contentContainerStyle={{ gap: 16, paddingRight: 6 }}>
        {rows.map((row) => (
          <View key={row.id} style={{ gap: 7 }}>
            <View
              style={[
                styles.row,
                { justifyContent: 'space-between', alignItems: 'flex-start', gap: 14 },
              ]}
            >
              <T style={{ fontSize: 12, flex: 1 }}>{row.name}</T>
              <View style={{ alignItems: 'flex-end' }}>
                <T style={{ fontFamily: 'DMSans_600SemiBold', fontSize: 12 }}>
                  {amount(row.value, row.incomplete)}
                </T>
                {row.value > 0 && (
                  <T style={styles.caption}>{number((row.value / total) * 100)}%</T>
                )}
              </View>
            </View>
            <View
              aria-hidden={true}
              style={{ height: 5, borderRadius: 5, backgroundColor: colors.line }}
            >
              <View
                style={{
                  height: 5,
                  borderRadius: 5,
                  width: `${total ? (row.value / total) * 100 : 0}%`,
                  backgroundColor: colors.accent,
                }}
              />
            </View>
          </View>
        ))}
        {!rows.length && <T style={styles.caption}>No known costs in this horizon.</T>}
      </ScrollView>
      {summary.remainingCount > 0 && (
        <Button small variant="secondary" onPress={() => setExpanded(!expanded)}>
          {expanded ? 'Show largest teams' : `Show all ${summary.ordered.length} teams`}
        </Button>
      )}
      <T style={styles.caption}>
        {incomplete
          ? 'Percentages show share of known spend. Unpriced items are excluded.'
          : 'Percentages show share of total forecast spend.'}
      </T>
    </View>
  );
}
