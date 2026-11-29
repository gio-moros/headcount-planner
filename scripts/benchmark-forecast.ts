import { performance } from 'node:perf_hooks';
import { createHash } from 'node:crypto';
import { calculateForecast } from '../src/domain/forecast';
import { emptyInputs, newPosition } from '../src/domain/sample';
import { addMonths } from '../src/domain/dates';

const inputs = emptyInputs('2027-01-01');
inputs.assumptions.confirmed = true;
inputs.teams = Array.from({ length: 36 }, (_, index) => ({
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
inputs.projects = Array.from({ length: 90 }, (_, index) => ({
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
    teamId: inputs.teams[(index + offset) % 36]!.id,
    size: 'custom' as const,
    personWeeks: offset === 0 ? 16 : 8,
  })),
);
inputs.dependencies = inputs.projects.map((project, index) => ({
  id: `${project.id}-handoff`,
  projectId: project.id,
  teamId: inputs.teams[(index + 1) % 36]!.id,
  predecessorProjectId: project.id,
  predecessorTeamId: inputs.teams[index % 36]!.id,
  predecessorMilestoneId: null,
  lagDays: 2,
}));
const pressure = process.argv.includes('--deadline-pressure');
if (pressure) {
  inputs.assumptions.hiringLeadDays = 0;
  inputs.assumptions.rampDays = 0;
  for (const project of inputs.projects.slice(0, 3)) {
    project.deadline = '2027-01-29';
    inputs.estimates.find((estimate) => estimate.projectId === project.id)!.personWeeks = 80;
  }
}
const samples: number[] = [];
let forecast;
for (let run = 0; run < (process.argv.includes('--once') ? 1 : 3); run++) {
  const start = performance.now();
  forecast = calculateForecast(inputs);
  samples.push(Math.round(performance.now() - start));
}
console.log(
  JSON.stringify(
    {
      workload: {
        deadlinePressure: pressure,
        teams: inputs.teams.length,
        positions: inputs.positions.length,
        projects: inputs.projects.length,
        teamEstimates: inputs.estimates.length,
        dependencies: inputs.dependencies.length,
        horizonMonths: inputs.assumptions.horizonMonths,
      },
      elapsedMs: samples,
      maximumMs: Math.max(...samples),
      forecastHash: createHash('sha256').update(JSON.stringify(forecast)).digest('hex'),
      recommendedAdditionalFte: forecast!.staffingGaps.reduce(
        (n, gap) => n + (gap.additionalFte ?? 0),
        0,
      ),
      note: 'Node calculation timing only; browser rendering and interactive responsiveness require separate measurements.',
    },
    null,
    2,
  ),
);
