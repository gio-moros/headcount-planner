import React, { useState } from 'react';
import { View } from 'react-native';
import { usePlanner } from '../data/PlannerContext';
import { teamLabel } from '../domain/teams';
import { availabilityForm, exceptionForm } from '../ui/planningForms';
import { positionForm } from '../ui/forms';
import { Banner, Button, DataTable, FormDialog, T, type FormConfig } from '../ui/primitives';
import { styles } from '../ui/theme';
export default function CapacityPlanning() {
  const { scenario, forecast, canEdit, saving, update } = usePlanner();
  const [form, setForm] = useState<FormConfig | null>(null);
  const [error, setError] = useState('');
  if (!scenario || !forecast) return null;
  const s = scenario.inputs;
  const editable = canEdit && !saving;
  const remove = async (kind: 'teamAvailability' | 'capacityExceptions', id: string) => {
    setError('');
    try {
      await update((d) => {
        if (kind === 'teamAvailability')
          d.teamAvailability = d.teamAvailability?.filter((x) => x.id !== id);
        else d.capacityExceptions = d.capacityExceptions?.filter((x) => x.id !== id);
      });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <View style={{ gap: 24 }}>
      {!!error && <Banner error>{error}</Banner>}
      <View style={[styles.card, { gap: 16 }]}>
        <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <T style={styles.sectionTitle}>Monthly team availability</T>
          <Button
            disabled={!editable || !s.teams.length}
            onPress={() => setForm(availabilityForm(s, update))}
          >
            Set monthly availability
          </Button>
        </View>
        <T style={styles.subtitle}>
          Override default availability for maintenance, on-call rotations, or seasonal commitments.
          Use position exceptions for individual leave. Capacity changes do not reduce compensation.
        </T>
        <DataTable
          minWidth={850}
          columns={[
            { label: 'Team' },
            { label: 'Month' },
            { label: 'Project availability' },
            { label: 'Reason', flex: 1.5 },
            { label: 'Actions' },
          ]}
          rows={[...(s.teamAvailability ?? [])]
            .sort((a, b) => a.month.localeCompare(b.month))
            .map((a) => [
              teamLabel(s.teams.find((t) => t.id === a.teamId)!),
              a.month,
              `${a.availability * 100}%`,
              a.note,
              <View style={styles.wrap}>
                <Button
                  small
                  variant="ghost"
                  disabled={!editable}
                  onPress={() => setForm(availabilityForm(s, update, a))}
                >
                  Edit
                </Button>
                <Button
                  small
                  variant="ghost"
                  disabled={!editable}
                  onPress={() => void remove('teamAvailability', a.id)}
                >
                  Remove
                </Button>
              </View>,
            ])}
        />
      </View>
      <View style={[styles.card, { gap: 16 }]}>
        <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <T style={styles.sectionTitle}>Leave and capacity exceptions</T>
          <Button
            disabled={!editable || !s.positions.length}
            onPress={() => setForm(exceptionForm(s, update))}
          >
            Add exception
          </Button>
        </View>
        <T style={styles.caption}>
          Exceptions multiply normal project capacity. For example, 50% remaining capacity on a
          position with 70% team availability produces 35% capacity before FTE and ramp-up.
        </T>
        <DataTable
          minWidth={950}
          columns={[
            { label: 'Position' },
            { label: 'Dates', flex: 1.5 },
            { label: 'Remaining capacity' },
            { label: 'Reason' },
            { label: 'Actions' },
          ]}
          rows={(s.capacityExceptions ?? []).map((x) => [
            s.positions.find((p) => p.id === x.positionId)?.name ||
              s.positions.find((p) => p.id === x.positionId)?.role,
            `${x.startDate} → ${x.endDate}`,
            `${x.factor * 100}%`,
            x.reason,
            <View style={styles.wrap}>
              <Button
                small
                variant="ghost"
                disabled={!editable}
                onPress={() => setForm(exceptionForm(s, update, x))}
              >
                Edit
              </Button>
              <Button
                small
                variant="ghost"
                disabled={!editable}
                onPress={() => void remove('capacityExceptions', x.id)}
              >
                Remove
              </Button>
            </View>,
          ])}
        />
      </View>
      <View style={[styles.card, { gap: 16 }]}>
        <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
          <T style={styles.sectionTitle}>Hiring pipeline</T>
          <Button
            disabled={!editable || !s.teams.length}
            onPress={() => setForm(positionForm(s, update))}
          >
            Add position
          </Button>
        </View>
        <T style={styles.caption}>
          Stages track recruiting progress. Planned hires contribute from their start date;
          proposals stay excluded until converted. Role requirements on team estimates match the
          position’s role exactly, ignoring case.
        </T>
        <DataTable
          minWidth={950}
          columns={[
            { label: 'Team' },
            { label: 'Role / person', flex: 1.5 },
            { label: 'Status / stage' },
            { label: 'Start / ramp' },
            { label: 'Actions' },
          ]}
          rows={s.positions
            .filter((p) => p.status !== 'current')
            .map((p) => [
              teamLabel(s.teams.find((t) => t.id === p.teamId)!),
              `${p.role}${p.name ? ` · ${p.name}` : ''}`,
              `${p.status} · ${p.hiringStage ?? 'Unspecified'}`,
              `${p.startDate} · ${p.rampDays} days`,
              <Button
                small
                variant="ghost"
                disabled={!editable}
                onPress={() => setForm(positionForm(s, update, p))}
              >
                Edit position
              </Button>,
            ])}
        />
      </View>
      <FormDialog config={form} onClose={() => setForm(null)} />
    </View>
  );
}
