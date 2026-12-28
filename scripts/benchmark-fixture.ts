import { emptyInputs, newPosition } from '../src/domain/sample';
import { addDays, addMonths } from '../src/domain/dates';

export function benchmarkFixture({ teams = 36, pressure = false, complex = false } = {}) {
  const inputs = emptyInputs('2027-01-01');
  inputs.assumptions.confirmed = true;
  inputs.teams = Array.from({ length: teams }, (_, index) => ({
    id: `team-${index}`,
    name: `Team ${index + 1}`,
    code: `T${index + 1}`,
    description: '',
    color: '#2D6753',
    availability: 0.65,
    archived: false,
  }));
  inputs.positions = inputs.teams.flatMap((team) =>
    Array.from({ length: 8 }, (_, index) => ({
      ...newPosition(team.id, '2026-01-01'),
      id: `${team.id}-position-${index}`,
      status: 'current' as const,
      annualSalary: 120000,
      employerPercent: 20,
      rampDays: 0,
    })),
  );
  inputs.projects = Array.from({ length: Math.round(teams * 2.5) }, (_, index) => ({
    id: `project-${index}`,
    name: `Project ${index + 1}`,
    description: '',
    startDate: addMonths('2027-01-01', Math.floor(index / 30)),
    deadline: addMonths('2027-01-01', 6 + Math.floor(index / 30)),
    priority: index + 1,
    archived: false,
  }));
  inputs.estimates = inputs.projects.flatMap((project, index) =>
    Array.from({ length: 3 }, (_, offset) => ({
      id: `${project.id}-estimate-${offset}`,
      projectId: project.id,
      teamId: inputs.teams[(index + offset) % teams]!.id,
      size: 'custom' as const,
      personWeeks: offset === 0 ? 16 : 8,
    })),
  );
  inputs.dependencies = inputs.projects.map((project, index) => ({
    id: `${project.id}-handoff`,
    projectId: project.id,
    teamId: inputs.teams[(index + 1) % teams]!.id,
    predecessorProjectId: project.id,
    predecessorTeamId: inputs.teams[index % teams]!.id,
    predecessorMilestoneId: null,
    lagDays: 2,
  }));
  if (pressure) {
    inputs.assumptions.hiringLeadDays = 0;
    inputs.assumptions.rampDays = 0;
    for (const project of inputs.projects.slice(0, 3)) {
      project.deadline = '2027-01-29';
      inputs.estimates.find((estimate) => estimate.projectId === project.id)!.personWeeks = 80;
    }
  }
  if (complex) {
    inputs.changes = inputs.positions.flatMap((position, index) =>
      Array.from({ length: 6 }, (_, change) => ({
        id: `${position.id}-change-${change}`,
        positionId: position.id,
        effectiveDate: addMonths('2027-01-01', 3 + change * 3),
        annualSalary: 122000 + change * 2000,
        bonusPercent: change % 2 ? 5 : 0,
        fte: change % 2 ? 0.8 : 1,
        teamId: inputs.teams[(Math.floor(index / 8) + change) % teams]!.id,
      })),
    );
    inputs.teamAvailability = inputs.teams.flatMap((team) =>
      Array.from({ length: 6 }, (_, index) => ({
        id: `${team.id}-availability-${index}`,
        teamId: team.id,
        month: addMonths('2027-01-01', index * 3).slice(0, 7),
        availability: index % 2 ? 0.55 : 0.75,
        note: 'Synthetic quarterly availability',
      })),
    );
    inputs.capacityExceptions = inputs.positions.map((position, index) => ({
      id: `${position.id}-leave`,
      positionId: position.id,
      startDate: addDays('2027-02-01', index % 20),
      endDate: addDays('2027-02-01', (index % 20) + 4),
      factor: 0,
      reason: 'Synthetic leave',
    }));
  }
  return inputs;
}

/** Every team must wait on an overloaded external predecessor in the first release. */
export function handoffPressureFixture(teams: number) {
  const inputs = benchmarkFixture({ teams, complex: true });
  inputs.assumptions.hiringLeadDays = 0;
  inputs.assumptions.rampDays = 0;
  for (const project of inputs.projects.slice(0, teams)) {
    project.startDate = '2027-01-01';
    project.deadline = '2027-02-26';
    inputs.estimates.find((estimate) => estimate.projectId === project.id)!.personWeeks = 60;
  }
  return inputs;
}
