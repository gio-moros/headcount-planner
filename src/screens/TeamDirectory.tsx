import React, { useState } from 'react';
import { TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Archive, Copy, Pencil } from 'lucide-react-native';
import { usePlanner } from '../data/PlannerContext';
import { uid } from '../domain/sample';
import { findTeams } from '../domain/teams';
import type { Team } from '../domain/types';
import { Button, Chip, DataTable, Empty, T } from '../ui/primitives';
import { Select } from '../ui/Select';
import { colors, number, styles } from '../ui/theme';

const pageSize = 12;
export default function TeamDirectory({
  onEdit,
  onAdd,
  onPositions,
}: {
  onEdit: (team: Team) => void;
  onAdd: () => void;
  onPositions: (team: Team) => void;
}) {
  const { scenario, forecast, update, canEdit, saving } = usePlanner();
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [chosenView, setChosenView] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  if (!scenario || !forecast) return null;
  const teams = scenario.inputs.teams;
  const filtered = findTeams(teams, query, archived);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages - 1);
  const visible = filtered.slice(currentPage * pageSize, (currentPage + 1) * pageSize);
  const view = chosenView ?? (teams.length > 8 ? 'list' : 'cards');
  const editable = canEdit && !saving;
  const label = (team: Team) => (
    <View style={{ gap: 6, flex: 1, minWidth: 0 }}>
      <View style={[styles.row, { gap: 8, flexWrap: 'wrap' }]}>
        <T style={{ fontFamily: 'Manrope_700Bold', fontSize: 16, flexShrink: 1 }}>{team.name}</T>
        {!!team.code && <Chip tone="neutral">{team.code}</Chip>}
        {team.archived && <Chip tone="neutral">Archived</Chip>}
      </View>
      <T style={styles.caption}>{team.description || 'Add a description of this team’s remit.'}</T>
    </View>
  );
  const actions = (team: Team) => (
    <View style={[styles.row, { gap: 2, flexWrap: 'wrap' }]}>
      <Button small variant="ghost" icon={Pencil} disabled={!editable} onPress={() => onEdit(team)}>
        Edit
      </Button>
      <Button
        small
        variant="ghost"
        icon={Copy}
        disabled={!editable}
        onPress={() =>
          void update(
            (d) =>
              d.teams.push({
                ...team,
                id: uid(),
                name: `${team.name} copy`,
                code: '',
                archived: false,
              }),
            'Team settings copied. Add a code and positions for the new team.',
          ).catch(() => {})
        }
      >
        Duplicate
      </Button>
      <Button
        small
        variant="ghost"
        icon={Archive}
        disabled={!editable}
        onPress={() =>
          void update((d) => {
            d.teams = d.teams.map((t) => (t.id === team.id ? { ...t, archived: !t.archived } : t));
          }).catch(() => {})
        }
      >
        {team.archived ? 'Restore' : 'Archive'}
      </Button>
    </View>
  );
  const links = (team: Team) => (
    <View style={[styles.row, { gap: 5, flexWrap: 'wrap' }]}>
      <Button small variant="secondary" onPress={() => onPositions(team)}>
        Positions
      </Button>
      <Button
        small
        variant="ghost"
        onPress={() => router.push({ pathname: '/resources', params: { teamId: team.id } })}
      >
        Resources
      </Button>
    </View>
  );
  return (
    <View style={{ gap: 16, marginBottom: 30 }}>
      <View style={[styles.row, { flexWrap: 'wrap' }]}>
        <TextInput
          accessibilityLabel="Search teams"
          placeholder="Search team name, code, or description"
          value={query}
          onChangeText={(value) => {
            setQuery(value);
            setPage(0);
          }}
          style={[styles.input, { flex: 1, minWidth: 220 }]}
        />
        <Select
          label="Team directory view"
          value={view}
          onChange={setChosenView}
          options={[
            { label: 'List', value: 'list' },
            { label: 'Cards', value: 'cards' },
          ]}
        />
        <Button
          small
          variant="ghost"
          onPress={() => {
            setArchived(!archived);
            setPage(0);
          }}
        >
          {archived ? 'Hide archived teams' : 'Show archived teams'}
        </Button>
        {!!query && (
          <Button
            small
            variant="ghost"
            onPress={() => {
              setQuery('');
              setPage(0);
            }}
          >
            Clear search
          </Button>
        )}
      </View>
      <T style={styles.caption}>
        {filtered.length} of {teams.length} teams · A–Z · Names and optional codes identify teams;
        colors are decorative.
      </T>
      {!visible.length ? (
        <View style={styles.card}>
          <Empty
            title={teams.length ? 'No matching teams' : 'Make room for your first team'}
            description={
              teams.length
                ? 'Try another name or code, or include archived teams.'
                : 'Add a team and set its project availability before adding positions.'
            }
            action={
              !teams.length ? (
                <Button disabled={!editable} onPress={onAdd}>
                  Create team
                </Button>
              ) : undefined
            }
          />
        </View>
      ) : view === 'list' ? (
        <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
          <DataTable
            minWidth={1050}
            columns={[
              { label: 'Team', flex: 2.3 },
              { label: 'Month-end seats', width: 110 },
              { label: 'Project availability', width: 125 },
              { label: 'Explore', width: 190 },
              { label: 'Manage', width: 300 },
            ]}
            rows={visible.map((team) => [
              label(team),
              forecast.capacity.find((c) => c.teamId === team.id)?.headcount ?? 0,
              `${number(team.availability * 100)}%`,
              links(team),
              actions(team),
            ])}
          />
        </View>
      ) : (
        <View style={styles.wrap}>
          {visible.map((team) => (
            <View
              key={team.id}
              style={[styles.card, { flex: 1, minWidth: 265, maxWidth: 460, gap: 18 }]}
            >
              {label(team)}
              <View style={[styles.row, { justifyContent: 'space-between' }]}>
                <View>
                  <T style={{ fontFamily: 'Manrope_700Bold', fontSize: 25 }}>
                    {forecast.capacity.find((c) => c.teamId === team.id)?.headcount ?? 0}
                  </T>
                  <T style={styles.caption}>Month-end seats</T>
                </View>
                <View>
                  <T style={{ fontFamily: 'Manrope_700Bold', fontSize: 25 }}>
                    {number(team.availability * 100)}%
                  </T>
                  <T style={styles.caption}>Project availability</T>
                </View>
              </View>
              <View style={{ height: 4, backgroundColor: colors.line, borderRadius: 4 }}>
                <View
                  style={{
                    height: 4,
                    width: `${team.availability * 100}%`,
                    backgroundColor: team.color,
                    borderRadius: 4,
                  }}
                />
              </View>
              {links(team)}
              {actions(team)}
            </View>
          ))}
        </View>
      )}
      {filtered.length > pageSize && (
        <View style={[styles.row, { justifyContent: 'space-between' }]}>
          <T style={styles.caption}>
            Teams {currentPage * pageSize + 1}–
            {Math.min((currentPage + 1) * pageSize, filtered.length)} of {filtered.length}
          </T>
          <View style={styles.row}>
            <Button
              small
              variant="secondary"
              disabled={!currentPage}
              onPress={() => setPage(currentPage - 1)}
            >
              Previous teams
            </Button>
            <Button
              small
              variant="secondary"
              disabled={currentPage >= pages - 1}
              onPress={() => setPage(currentPage + 1)}
            >
              Next teams
            </Button>
          </View>
        </View>
      )}
    </View>
  );
}
