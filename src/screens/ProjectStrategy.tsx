import React, { useState } from 'react';
import { View } from 'react-native';
import { usePlanner } from '../data/PlannerContext';
import { projectThemes } from '../domain/projectClassification';
import { strategyRollups } from '../domain/strategyRollups';
import { uid } from '../domain/sample';
import { csvString, download } from '../domain/transfers';
import type { Project } from '../domain/types';
import { Banner, Button, DataTable, FormDialog, T, type FormConfig } from '../ui/primitives';
import { Select } from '../ui/Select';
import { financialMoney, number, styles } from '../ui/theme';
export default function ProjectStrategy({ projects }: { projects: Project[] }) {
  const { scenario, forecast, update, canEdit, saving } = usePlanner();
  const [dimension, setDimension] = useState<'businessUnit' | 'theme'>('businessUnit');
  const [form, setForm] = useState<FormConfig | null>(null);
  const [error, setError] = useState('');
  if (!scenario || !forecast) return null;
  const s = scenario.inputs;
  const editable = canEdit && !saving;
  const groups = strategyRollups(s, forecast, dimension, projects);
  const edit = (kind: 'businessUnit' | 'theme', id?: string) => {
    const existing =
      kind === 'businessUnit'
        ? s.businessUnits?.find((x) => x.id === id)
        : projectThemes(s).find((x) => x.id === id);
    setForm({
      title: `${existing ? 'Edit' : 'Create'} ${kind === 'businessUnit' ? 'business unit' : 'project theme'}`,
      initial: existing ?? { name: '', owner: '', description: '' },
      fields: [
        { key: 'name', label: 'Name', required: true },
        kind === 'businessUnit'
          ? { key: 'owner', label: 'Accountable owner' }
          : { key: 'description', label: 'What this theme covers', type: 'textarea' },
      ],
      save: async (v) =>
        update((d) => {
          if (kind === 'businessUnit')
            d.businessUnits = [
              ...(d.businessUnits ?? []).filter((x) => x.id !== id),
              { id: id ?? uid(), name: v.name.trim(), owner: v.owner ?? '' },
            ];
          else
            d.projectThemes = [
              ...projectThemes(d).filter((x) => x.id !== id),
              { id: id ?? uid(), name: v.name.trim(), description: v.description ?? '' },
            ];
        }),
    });
  };
  const remove = async (id: string) => {
    setError('');
    try {
      await update((d) => {
        if (dimension === 'businessUnit')
          d.businessUnits = d.businessUnits?.filter((x) => x.id !== id);
        else d.projectThemes = projectThemes(d).filter((x) => x.id !== id);
      });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const key = dimension === 'businessUnit' ? 'businessUnitId' : 'themeId';
  return (
    <View style={[styles.card, { gap: 16 }]}>
      <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <T style={styles.sectionTitle}>Investment by business unit and theme</T>
        <View style={styles.wrap}>
          <Button
            small
            variant="secondary"
            disabled={!editable}
            onPress={() => edit('businessUnit')}
          >
            New business unit
          </Button>
          <Button small variant="secondary" disabled={!editable} onPress={() => edit('theme')}>
            New theme
          </Button>
        </View>
      </View>
      <T style={styles.caption}>
        Projects have one accountable business unit and one primary theme. These rollups use the
        filtered project list and count each project once. Project costs include all its
        contributing teams; unallocated organization costs remain in the reconciliation below.
        Archived projects retain their costs and budgets but add no remaining effort.
      </T>
      {!!error && <Banner error>{error}</Banner>}
      <View style={styles.wrap}>
        <Select
          label="Investment grouping"
          value={dimension}
          onChange={(v) => setDimension(v as typeof dimension)}
          options={[
            { label: 'Business unit', value: 'businessUnit' },
            { label: 'Project theme', value: 'theme' },
          ]}
        />
        <Button
          small
          variant="ghost"
          onPress={() =>
            download(
              csvString(
                groups.map((g) => ({
                  Group: g.name,
                  Projects: g.projectCount,
                  'Archived projects': g.archivedCount,
                  'Active remaining PW': g.effort,
                  'Known allocated USD': g.cost,
                  'Set budgets USD': g.budget,
                  'Projects missing budgets': g.unbudgeted,
                  Complete: g.complete,
                })),
              ),
              `investment-by-${dimension}.csv`,
              'text/csv',
            )
          }
        >
          Export filtered rollup
        </Button>
      </View>
      <DataTable
        minWidth={1150}
        columns={[
          {
            label: dimension === 'businessUnit' ? 'Business unit / owner' : 'Theme / purpose',
            flex: 1.8,
          },
          { label: 'Projects' },
          { label: 'Remaining PW' },
          { label: 'Known allocated cost' },
          { label: 'Set budgets / missing', flex: 1.2 },
          { label: 'Actions', flex: 1.2 },
        ]}
        rows={groups.map((g) => {
          const detail =
            dimension === 'businessUnit'
              ? s.businessUnits?.find((x) => x.id === g.id)?.owner
              : projectThemes(s).find((x) => x.id === g.id)?.description;
          const used =
            s.projects.some((p) => p[key] === g.id) ||
            (s.portfolioViews ?? []).some((v) => v[key] === g.id);
          return [
            <View style={{ gap: 4 }}>
              <T>{g.name}</T>
              {!!detail && <T style={styles.caption}>{detail}</T>}
            </View>,
            `${g.projectCount}${g.archivedCount ? ` (${g.archivedCount} archived)` : ''}`,
            number(g.effort),
            `${financialMoney(g.cost)}${g.complete ? '' : ' · incomplete'}`,
            `${financialMoney(g.budget)} / ${g.unbudgeted} unset`,
            g.id ? (
              <View style={styles.wrap}>
                <Button
                  small
                  variant="ghost"
                  disabled={!editable}
                  onPress={() => edit(dimension, g.id)}
                >
                  Edit
                </Button>
                <Button
                  small
                  variant="ghost"
                  disabled={!editable || used}
                  onPress={() => void remove(g.id)}
                >
                  Remove
                </Button>
              </View>
            ) : (
              'Assign in project editor'
            ),
          ];
        })}
      />
      <T style={styles.caption}>
        Reassign projects and remove saved views using a category before removing it. Missing
        budgets are shown separately, not treated as zero-budget approvals.
      </T>
      <FormDialog config={form} onClose={() => setForm(null)} />
    </View>
  );
}
