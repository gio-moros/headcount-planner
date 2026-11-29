import React from 'react';
import { View } from 'react-native';
import type { TeamProjectGroup } from '../domain/projectGroups';
import type { Project, Team } from '../domain/types';
import { Button, Chip, DataTable, T } from '../ui/primitives';
import { number, styles } from '../ui/theme';

export default function TeamProjects({
  groups,
  unsizedProjects,
  canEdit,
  onEditEffort,
  onEditProject,
  onResources,
  onOpenProject,
}: {
  groups: TeamProjectGroup[];
  unsizedProjects: Project[];
  canEdit: boolean;
  onEditEffort: (project: Project, team: Team) => void;
  onEditProject: (project: Project) => void;
  onResources: (project: Project, team: Team) => void;
  onOpenProject: (project: Project) => void;
}) {
  return (
    <View style={{ gap: 22 }}>
      {groups.map(({ team, entries, personWeeks }) => (
        <View
          key={team.id}
          role="region"
          accessibilityLabel={`${team.name} projects`}
          style={[styles.card, { padding: 0, overflow: 'hidden' }]}
        >
          <View style={{ padding: 24, gap: 10 }}>
            <View style={[styles.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
              <View style={[styles.row, { flexWrap: 'wrap' }]}>
                <T accessibilityRole="header" style={styles.sectionTitle}>
                  {team.name}
                </T>
                {!!team.code && <Chip tone="neutral">{team.code}</Chip>}
                {team.archived && <Chip tone="neutral">Archived team</Chip>}
              </View>
              <T style={{ fontFamily: 'DMSans_600SemiBold', fontSize: 14 }}>
                {number(personWeeks)} person-weeks
              </T>
            </View>
            <T style={styles.caption}>
              {entries.length} {entries.length === 1 ? 'project' : 'projects'} ·{' '}
              {number(team.availability * 100)}% project availability · Effort for this team
            </T>
          </View>
          {entries.length ? (
            <DataTable
              minWidth={1050}
              columns={[
                { label: 'Project', flex: 1.8 },
                { label: 'Size', width: 80 },
                { label: 'Team effort', flex: 1.1 },
                { label: 'Target date' },
                { label: 'Team completion', flex: 1.2 },
                { label: 'Team outlook', width: 140 },
                { label: 'Actions', width: 205 },
              ]}
              rows={entries.map(({ project, estimate, delivery }) => [
                <View style={{ gap: 5 }}>
                  <Button small variant="ghost" onPress={() => onOpenProject(project)}>
                    {project.name}
                  </Button>
                  <T style={styles.caption}>
                    Priority {project.priority}
                    {project.primaryTeamId
                      ? project.primaryTeamId === team.id
                        ? ' · Primary team'
                        : ' · Dependency team'
                      : ''}
                    {project.archived ? ' · Archived project' : ''}
                  </T>
                  {!!estimate.deliverable && <T style={styles.caption}>{estimate.deliverable}</T>}
                </View>,
                estimate.size,
                `${number(estimate.personWeeks)} person-wks`,
                project.deadline,
                delivery?.completionDate ?? (project.archived ? 'Not scheduled' : 'Beyond horizon'),
                <Chip
                  tone={
                    !delivery || delivery.onTime === null
                      ? 'neutral'
                      : delivery.onTime
                        ? 'green'
                        : 'amber'
                  }
                >
                  {!delivery
                    ? 'Not scheduled'
                    : delivery.onTime === null
                      ? 'Beyond horizon'
                      : delivery.onTime
                        ? 'On track'
                        : delivery.completionDate
                          ? 'After target'
                          : 'Unfinished'}
                </Chip>,
                <View style={[styles.row, { gap: 4 }]}>
                  <Button small variant="secondary" onPress={() => onResources(project, team)}>
                    Resources
                  </Button>
                  <Button
                    small
                    variant="secondary"
                    disabled={!canEdit}
                    onPress={() => onEditEffort(project, team)}
                  >
                    Edit effort
                  </Button>
                </View>,
              ])}
            />
          ) : (
            <T style={[styles.subtitle, { paddingHorizontal: 24, paddingBottom: 24 }]}>
              No projects sized for this team. Edit a project to add this team’s contribution.
            </T>
          )}
        </View>
      ))}
      {!!unsizedProjects.length && (
        <View
          role="region"
          accessibilityLabel="Projects without team estimates"
          style={[styles.card, { padding: 0, overflow: 'hidden' }]}
        >
          <View style={{ padding: 24, gap: 8 }}>
            <T accessibilityRole="header" style={styles.sectionTitle}>
              Needs team sizing
            </T>
            <T style={styles.caption}>
              Assign a separate effort estimate to each team involved in these projects.
            </T>
          </View>
          <DataTable
            columns={[
              { label: 'Project', flex: 2 },
              { label: 'Priority' },
              { label: 'Target date' },
              { label: 'Actions', width: 130 },
            ]}
            rows={unsizedProjects.map((project) => [
              project.name,
              project.priority,
              project.deadline,
              <Button
                small
                variant="secondary"
                disabled={!canEdit}
                onPress={() => onEditProject(project)}
              >
                Edit project
              </Button>,
            ])}
          />
        </View>
      )}
    </View>
  );
}
