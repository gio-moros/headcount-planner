import React from 'react';
import Overview from '../src/screens/Overview';
import { ScenarioScope } from '../src/ui/ScenarioScope';
export default function Index() {
  return (
    <ScenarioScope>
      <Overview />
    </ScenarioScope>
  );
}
