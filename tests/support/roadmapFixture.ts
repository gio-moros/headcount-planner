import { emptyInputs, newPosition } from '../../src/domain/sample';

export function roadmapFixture() {
  const s = emptyInputs('2027-01-01');
  Object.assign(s.assumptions, {
    horizonMonths: 3,
    hiringLeadDays: 0,
    rampDays: 0,
    confirmed: true,
  });
  s.teams = [
    {
      id: 'platform',
      name: 'Platform',
      code: 'CORE',
      description: '',
      color: '#347968',
      availability: 1,
      archived: false,
    },
    {
      id: 'support',
      name: 'Support',
      code: 'SUP',
      description: '',
      color: '#347968',
      availability: 1,
      archived: false,
    },
  ];
  s.positions = s.teams.map((t) => ({
    ...newPosition(t.id, '2026-01-01'),
    id: t.id,
    annualSalary: 120000,
    status: 'current' as const,
    rampDays: 0,
  }));
  const project = (id: string, priority: number, deadline: string) => ({
    id,
    name: id,
    description: '',
    startDate: '2027-01-04',
    deadline,
    priority,
    archived: false,
  });
  s.projects = [
    {
      ...project('Alpha', 1, '2027-01-22'),
      primaryTeamId: 'platform',
      engineeringOwner: 'Alex',
      productOwner: 'Jamie',
    },
    { ...project('Beta', 2, '2027-02-26'), primaryTeamId: 'platform' },
    { ...project('Future', 3, '2027-04-30'), startDate: '2027-04-05' },
    project('Idea', 4, '2027-03-31'),
    { ...project('Archived', 5, '2027-01-29'), archived: true },
  ];
  s.estimates = [
    { id: 'a1', projectId: 'Alpha', teamId: 'platform', size: 'S', personWeeks: 2 },
    { id: 'a2', projectId: 'Alpha', teamId: 'support', size: 'M', personWeeks: 4 },
    { id: 'b', projectId: 'Beta', teamId: 'platform', size: 'S', personWeeks: 2 },
    { id: 'f', projectId: 'Future', teamId: 'platform', size: 'S', personWeeks: 2 },
    { id: 'old', projectId: 'Archived', teamId: 'support', size: 'S', personWeeks: 2 },
  ];
  s.milestones = [
    {
      id: 'half',
      projectId: 'Alpha',
      name: 'Halfway',
      description: '',
      owner: 'Alex',
      teamId: null,
      effortPercent: 50,
      targetDate: '2027-01-15',
      status: 'planned',
      completedDate: null,
    },
    {
      id: 'api',
      projectId: 'Alpha',
      name: 'API ready',
      description: '',
      owner: 'Jamie',
      teamId: 'support',
      effortPercent: 100,
      targetDate: '2027-01-22',
      status: 'planned',
      completedDate: null,
    },
  ];
  s.expenses = [
    {
      id: 'shared',
      name: 'Tools',
      teamId: null,
      category: 'Software',
      amount: 1000,
      currency: 'USD',
      cadence: 'monthly',
      startDate: '2027-01-01',
      endDate: null,
    },
  ];
  return s;
}
