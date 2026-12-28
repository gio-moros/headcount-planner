import React from 'react';
import type { Scenario } from '../domain/types';
import { Banner } from './primitives';

export function AssumptionsNotice({ scenario }: { scenario: Scenario }) {
  if (scenario.inputs.assumptions.confirmed) return null;
  return (
    <Banner>
      Draft forecast. Capacity, compensation, hiring timing and exchange rates are unconfirmed.{' '}
      {scenario.kind === 'snapshot'
        ? 'An editor can duplicate this snapshot and review the assumptions in Settings.'
        : 'An editor can review and confirm these assumptions in Settings.'}
    </Banner>
  );
}
