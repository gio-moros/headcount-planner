import { addDays, addMonths, monthStart, monthsFor, today } from './dates';
import type { Position, ScenarioInputs } from './types';
import { defaultProjectThemes } from './projectClassification';
export const uid = () => globalThis.crypto.randomUUID();
export function emptyInputs(start = monthStart(today())): ScenarioInputs {
  return {
    projectThemes: defaultProjectThemes(),
    teams: [],
    positions: [],
    changes: [],
    projects: [],
    estimates: [],
    expenses: [],
    assumptions: {
      startDate: start,
      horizonMonths: 24,
      sizing: { XS: 1, S: 2, M: 4, L: 8, XL: 16 },
      hiringLeadDays: 45,
      rampDays: 60,
      confirmed: false,
      fx: {},
      roleDefaults: [],
    },
  };
}
export function newPosition(teamId: string, startDate: string): Position {
  return {
    id: uid(),
    teamId,
    name: '',
    role: 'Software engineer',
    level: '',
    kind: 'employee',
    status: 'planned',
    fte: 1,
    startDate,
    endDate: null,
    currency: 'USD',
    annualSalary: null,
    bonusPercent: 0,
    employerPercent: 0,
    annualBenefits: 0,
    contractorMode: 'hourly',
    hourlyRate: null,
    paidHoursPerWeek: 40,
    monthlyFee: null,
    recruitingCost: 0,
    equipmentCost: 0,
    rampDays: 60,
  };
}
export function sampleInputs(start = monthStart(today())): ScenarioInputs {
  const s = emptyInputs(start);
  s.teams = [
    {
      id: uid(),
      name: 'Platform',
      description: 'Infrastructure, reliability & developer experience',
      color: '#347968',
      availability: 0.65,
      archived: false,
    },
    {
      id: uid(),
      name: 'Product engineering',
      description: 'Customer experience & core product',
      color: '#7393C1',
      availability: 0.7,
      archived: false,
    },
    {
      id: uid(),
      name: 'Data & intelligence',
      description: 'Data platform, analytics & applied AI',
      color: '#C49A5D',
      availability: 0.6,
      archived: false,
    },
  ];
  const names = [
    'Alex Morgan',
    'Jamie Chen',
    'Sam Rivera',
    'Taylor Brooks',
    'Jordan Lee',
    'Casey Patel',
    'Riley Park',
    'Drew Ellis',
    'Quinn Blake',
    'Avery Kim',
    'Morgan Reed',
    'Robin Diaz',
  ];
  s.positions = names.map((name, index) => ({
    ...newPosition(s.teams[Math.floor(index / 4)]!.id, addMonths(start, -6)),
    name,
    role: index % 4 === 0 ? 'Engineering lead' : index > 7 ? 'Data engineer' : 'Software engineer',
    level: index % 4 === 0 ? 'L5' : 'L4',
    status: 'current',
    annualSalary: [165000, 140000, 155000, 130000][index % 4]!,
    currency: index % 3 === 0 ? 'CAD' : 'USD',
    employerPercent: 15,
    bonusPercent: 10,
    annualBenefits: 6000,
    rampDays: 0,
  }));
  s.positions.push(
    {
      ...newPosition(s.teams[1]!.id, addMonths(start, 2)),
      role: 'Software engineer',
      level: 'L4',
      annualSalary: 140000,
      employerPercent: 15,
      bonusPercent: 10,
      annualBenefits: 6000,
    },
    {
      ...newPosition(s.teams[0]!.id, addMonths(start, 4)),
      role: 'Platform engineer',
      level: 'L4',
      annualSalary: 150000,
      employerPercent: 15,
      bonusPercent: 10,
      annualBenefits: 6000,
    },
  );
  s.projects = [
    {
      id: uid(),
      name: 'Core platform modernization',
      description: 'A stronger foundation for the next stage of growth.',
      startDate: start,
      deadline: addDays(addMonths(start, 3), -1),
      priority: 1,
      archived: false,
    },
    {
      id: uid(),
      name: 'Customer workspace 2.0',
      description: 'A faster, more connected customer experience.',
      startDate: addDays(start, 14),
      deadline: addDays(addMonths(start, 5), -1),
      priority: 2,
      archived: false,
    },
    {
      id: uid(),
      name: 'Intelligence layer',
      description: 'Self-service insights and better product decisions.',
      startDate: addMonths(start, 1),
      deadline: addDays(addMonths(start, 6), -1),
      priority: 3,
      archived: false,
    },
  ];
  s.estimates = [
    {
      id: uid(),
      projectId: s.projects[0]!.id,
      teamId: s.teams[0]!.id,
      size: 'custom',
      personWeeks: 40,
    },
    {
      id: uid(),
      projectId: s.projects[1]!.id,
      teamId: s.teams[1]!.id,
      size: 'custom',
      personWeeks: 64,
    },
    { id: uid(), projectId: s.projects[1]!.id, teamId: s.teams[0]!.id, size: 'L', personWeeks: 8 },
    {
      id: uid(),
      projectId: s.projects[2]!.id,
      teamId: s.teams[2]!.id,
      size: 'custom',
      personWeeks: 48,
    },
  ];
  s.expenses = [
    {
      id: uid(),
      name: 'Cloud infrastructure',
      teamId: s.teams[0]!.id,
      category: 'Software',
      amount: 4200,
      currency: 'USD',
      cadence: 'monthly',
      startDate: start,
      endDate: null,
    },
    {
      id: uid(),
      name: 'Engineering tools',
      teamId: null,
      category: 'Software',
      amount: 1800,
      currency: 'USD',
      cadence: 'monthly',
      startDate: start,
      endDate: null,
    },
  ];
  s.projects.forEach((project, index) => {
    project.primaryTeamId = s.teams[index]!.id;
    project.engineeringOwner = s.positions[index * 4]!.name;
    project.productOwner = ['Morgan Patel', 'Avery Ross', 'Casey Kim'][index]!;
  });
  const deliverables = [
    'Migrate shared services, add observability, and validate production readiness.',
    'Build the workspace UI and workflows, then validate the customer beta.',
    'Deliver authenticated APIs and a stable integration contract for the workspace.',
    'Build the analytics model and self-service insight experience.',
  ];
  s.estimates.forEach((estimate, index) => {
    estimate.deliverable = deliverables[index];
  });
  s.milestones = s.projects.flatMap((project) => [
    {
      id: uid(),
      projectId: project.id,
      name: 'First usable increment',
      description: 'Review a working increment with engineering and product owners.',
      owner: project.engineeringOwner!,
      teamId: project.primaryTeamId!,
      effortPercent: 25,
      targetDate: addDays(project.startDate, 30),
      status: 'planned' as const,
      completedDate: null,
    },
    {
      id: uid(),
      projectId: project.id,
      name: 'Ready for delivery',
      description: 'All team contributions complete, acceptance criteria met, and launch approved.',
      owner: project.productOwner!,
      teamId: null,
      effortPercent: 100,
      targetDate: project.deadline,
      status: 'planned' as const,
      completedDate: null,
    },
  ]);
  s.businessUnits = [
    { id: uid(), name: 'Core business', owner: 'Morgan Patel' },
    { id: uid(), name: 'New markets', owner: 'Casey Kim' },
  ];
  s.projects.forEach((p, i) => {
    p.businessUnitId = s.businessUnits![i === 2 ? 1 : 0]!.id;
    p.themeId = ['theme-protect-revenue', 'theme-revenue-generator', 'theme-growth'][i];
  });
  s.departments = [
    { id: uid(), name: 'Product & platform', owner: 'Jordan Lee' },
    { id: uid(), name: 'Data & insights', owner: 'Morgan Chen' },
  ];
  s.teams.forEach((team, i) => {
    team.departmentId = s.departments![i === 2 ? 1 : 0]!.id;
  });
  s.initiatives = [
    { id: uid(), name: 'Customer experience', owner: 'Avery Ross' },
    { id: uid(), name: 'Engineering foundations', owner: 'Morgan Patel' },
  ];
  s.projects.forEach((project, i) => {
    project.initiativeId = s.initiatives![i === 0 ? 1 : 0]!.id;
    project.budgetUSD = [400000, 650000, 450000][i];
  });
  s.estimates.forEach((e) => {
    e.optimistic = e.personWeeks * 0.8;
    e.pessimistic = e.personWeeks * 1.3;
  });
  s.dependencies = [
    {
      id: uid(),
      projectId: s.projects[1]!.id,
      teamId: s.teams[1]!.id,
      predecessorProjectId: s.projects[1]!.id,
      predecessorTeamId: s.teams[0]!.id,
      predecessorMilestoneId: null,
      lagDays: 0,
    },
  ];
  s.positions
    .filter((p) => p.status === 'planned')
    .forEach((p) => {
      p.hiringStage = 'recruiting';
    });
  s.assumptions.fx = Object.fromEntries(
    monthsFor(start, 24).map((m) => [m, { CAD: 0.73, EUR: 1.08, GBP: 1.27 }]),
  );
  s.assumptions.roleDefaults = [
    { id: uid(), name: 'Software engineer', level: 'L4', annualSalary: 140000, currency: 'USD' },
    { id: uid(), name: 'Engineering lead', level: 'L5', annualSalary: 165000, currency: 'USD' },
  ];
  return s;
}
