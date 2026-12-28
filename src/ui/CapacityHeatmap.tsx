import React, { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import type { Forecast, Team } from '../domain/types';
import { sortedTeams, teamLabel } from '../domain/teams';
import { Button, T } from './primitives';
import { colors, monthLabel, formatFte, number, styles } from './theme';

export function CapacityHeatmap({
  teams,
  forecast,
  months,
}: {
  teams: Team[];
  forecast: Forecast;
  months: string[];
}) {
  const [selection, setSelection] = useState<{ teamId: string; month: string } | null>(null);
  const ordered = sortedTeams(teams);
  const values = new Map(forecast.capacity.map((c) => [`${c.teamId}:${c.month}`, c]));
  const selected =
    selection && months.includes(selection.month) && teams.some((t) => t.id === selection.teamId)
      ? values.get(`${selection.teamId}:${selection.month}`)
      : null;
  return (
    <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
      <View style={{ padding: 22, gap: 8 }}>
        <T accessibilityRole="header" style={styles.sectionTitle}>
          Team workload by month
        </T>
        <T style={styles.caption}>
          Scheduled effort ÷ available project capacity. Every cell shows its percentage; darker
          cells are more committed. “—” means no available capacity. Select a cell for details.
        </T>
      </View>
      <ScrollView style={{ maxHeight: 420 }} nestedScrollEnabled>
        <View style={{ flexDirection: 'row' }}>
          <View style={{ width: 230 }}>
            <View
              style={{
                height: 43,
                justifyContent: 'center',
                paddingHorizontal: 15,
                backgroundColor: colors.sidebar,
              }}
            >
              <T style={styles.label}>Team</T>
            </View>
            {ordered.map((team) => (
              <View
                key={team.id}
                style={{
                  height: 46,
                  paddingHorizontal: 15,
                  justifyContent: 'center',
                  borderBottomWidth: 1,
                  borderColor: colors.line,
                }}
              >
                <T numberOfLines={2} style={{ fontSize: 12 }}>
                  {teamLabel(team)}
                </T>
              </View>
            ))}
          </View>
          <ScrollView horizontal style={{ flex: 1 }} nestedScrollEnabled>
            <View>
              <View style={{ flexDirection: 'row' }}>
                {months.map((month) => (
                  <View
                    key={month}
                    style={{
                      width: 80,
                      height: 43,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: colors.sidebar,
                    }}
                  >
                    <T style={{ fontSize: 11 }}>{monthLabel(month)}</T>
                  </View>
                ))}
              </View>
              {ordered.map((team) => (
                <View key={team.id} style={{ flexDirection: 'row' }}>
                  {months.map((month) => {
                    const cap = values.get(`${team.id}:${month}`);
                    const ratio = cap?.personWeeks ? cap.usedPersonWeeks / cap.personWeeks : null;
                    const focused = selected?.teamId === team.id && selected.month === month;
                    return (
                      <Pressable
                        key={month}
                        accessibilityRole="button"
                        accessibilityLabel={`${teamLabel(team)}, ${monthLabel(month)}: ${ratio === null ? 'no capacity' : `${number(ratio * 100)} percent scheduled`}. Inspect capacity.`}
                        accessibilityState={{ selected: focused }}
                        onPress={() => setSelection({ teamId: team.id, month })}
                        style={{ width: 80, height: 46, padding: 4 }}
                      >
                        <View
                          style={{
                            flex: 1,
                            borderRadius: 4,
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderWidth: focused ? 2 : 0,
                            borderColor: colors.ink,
                            backgroundColor:
                              ratio === null
                                ? '#F2F3F0'
                                : ratio >= 0.8
                                  ? colors.accent
                                  : ratio >= 0.4
                                    ? '#BFD4BF'
                                    : '#E7EFE3',
                          }}
                        >
                          <T
                            style={{
                              fontSize: 12,
                              fontFamily: 'DMSans_600SemiBold',
                              color: ratio !== null && ratio >= 0.8 ? '#fff' : colors.ink,
                            }}
                          >
                            {ratio === null ? '—' : `${number(ratio * 100)}%`}
                          </T>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>
          </ScrollView>
        </View>
      </ScrollView>
      {selected && (
        <View style={[styles.wrap, { padding: 18, alignItems: 'center' }]}>
          <View style={{ flex: 1, minWidth: 240, gap: 4 }}>
            <T style={{ fontFamily: 'DMSans_600SemiBold' }}>
              {teamLabel(teams.find((t) => t.id === selected.teamId)!)} ·{' '}
              {monthLabel(selected.month)}
            </T>
            <T style={styles.caption}>
              {number(selected.usedPersonWeeks)} of {number(selected.personWeeks)} person-weeks
              scheduled · {selected.headcount} seats · {formatFte(selected.fte)} FTE
            </T>
          </View>
          <Button
            small
            variant="secondary"
            onPress={() =>
              router.push({
                pathname: '/resources',
                params: { teamId: selected.teamId, month: selected.month },
              })
            }
          >
            Explore team resources
          </Button>
        </View>
      )}
    </View>
  );
}
