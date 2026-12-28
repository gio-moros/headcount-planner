import Decimal from 'decimal.js';
import type { Team } from './types';

export const teamLabel = (team: Team) => (team.code ? `${team.code} · ${team.name}` : team.name);
export const sortedTeams = (teams: Team[]) =>
  [...teams].sort(
    (a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) ||
      a.id.localeCompare(b.id),
  );
export function findTeams(teams: Team[], query: string, includeArchived = false) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return sortedTeams(
    teams.filter(
      (t) =>
        (includeArchived || !t.archived) &&
        terms.every((term) =>
          `${t.name} ${t.code ?? ''} ${t.description}`.toLocaleLowerCase().includes(term),
        ),
    ),
  );
}
export interface TeamSpend {
  id: string;
  name: string;
  value: number;
  incomplete?: boolean;
}
export function summarizeTeamSpend(items: TeamSpend[], limit = 5) {
  const ordered = items
    .filter((i) => i.value > 0 || i.incomplete)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  const sum = (values: TeamSpend[]) =>
    values.reduce((total, item) => total.add(item.value), new Decimal(0)).toNumber();
  const count = Math.max(1, Math.floor(limit));
  return {
    ordered,
    leading: ordered.slice(0, count),
    remainingCount: Math.max(0, ordered.length - count),
    remainingTotal: sum(ordered.slice(count)),
    total: sum(ordered),
  };
}
