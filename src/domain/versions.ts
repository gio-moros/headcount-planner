import type { Scenario, ScenarioInputs } from './types';
import { COMPENSATION_CHANGE_KEYS } from './positions';
import { assertInputs } from './validation';

export const LEGACY_ENGINE_VERSION = '2.0.0';
export const PREVIOUS_ENGINE_VERSION = '2.0.1';
export const COMPENSATION_ENGINE_VERSION = '2.1.0';
export const ACCRUAL_ENGINE_VERSION = '2.1.1';
export const CLOSING_BALANCE_ENGINE_VERSION = '2.1.2';
export const ENGINE_VERSION = CLOSING_BALANCE_ENGINE_VERSION;
export const SUPPORTED_ENGINES = [
  LEGACY_ENGINE_VERSION,
  PREVIOUS_ENGINE_VERSION,
  COMPENSATION_ENGINE_VERSION,
  ACCRUAL_ENGINE_VERSION,
  CLOSING_BALANCE_ENGINE_VERSION,
] as const;

export function scenarioEngineVersion(scenario: Pick<Scenario, 'kind' | 'snapshotEngineVersion'>) {
  return scenario.kind === 'snapshot'
    ? (scenario.snapshotEngineVersion ?? LEGACY_ENGINE_VERSION)
    : ENGINE_VERSION;
}

/** Validate the version's interpreted inputs, retaining the stored record unchanged. */
export function inputsForEngine(inputs: unknown, version: string): ScenarioInputs {
  if (!SUPPORTED_ENGINES.some((supported) => supported === version))
    throw new Error(
      'This calculation version is not supported. Update the application to open this snapshot.',
    );
  let interpreted = inputs;
  if (
    (version === LEGACY_ENGINE_VERSION || version === PREVIOUS_ENGINE_VERSION) &&
    inputs !== null &&
    typeof inputs === 'object' &&
    'changes' in inputs &&
    Array.isArray(inputs.changes)
  ) {
    interpreted = {
      ...inputs,
      changes: inputs.changes.map((change: unknown) =>
        change !== null && typeof change === 'object' && !Array.isArray(change)
          ? Object.fromEntries(
              Object.entries(change).filter(
                ([key]) => !COMPENSATION_CHANGE_KEYS.some((field) => field === key),
              ),
            )
          : change,
      ),
    };
  }
  assertInputs(interpreted);
  return interpreted;
}
