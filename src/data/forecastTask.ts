import { calculateForecast } from '../domain/forecast';
import { scenarioEngineVersion } from '../domain/versions';
import type { Forecast, Scenario, ScenarioInputs } from '../domain/types';

export type ForecastTask = { inputs: ScenarioInputs; version: string; staffing?: boolean };
export type ForecastReply = { forecast: Forecast } | { error: string };

export function scenarioTask(scenario: Scenario): ForecastTask {
  return { inputs: scenario.inputs, version: scenarioEngineVersion(scenario) };
}

export function runForecastTask({ inputs, version, staffing }: ForecastTask): ForecastReply {
  try {
    return { forecast: calculateForecast(inputs, { version, staffing }) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Could not calculate this plan.' };
  }
}
