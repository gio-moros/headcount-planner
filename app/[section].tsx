import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import Planning from '../src/screens/Planning';
import Efficiency from '../src/screens/Efficiency';
import Teams from '../src/screens/Teams';
import Projects from '../src/screens/Projects';
import Roadmap from '../src/screens/Roadmap';
import Resources from '../src/screens/Resources';
import Hiring from '../src/screens/Hiring';
import Financial from '../src/screens/Financial';
import Scenarios from '../src/screens/Scenarios';
import Settings from '../src/screens/Settings';
import { Empty } from '../src/ui/primitives';
import { ScenarioScope } from '../src/ui/ScenarioScope';
export default function Section() {
  const { section, projectId, teamId, tab } = useLocalSearchParams<{
    section: string;
    projectId?: string;
    teamId?: string;
    tab?: string;
  }>();
  return (
    <ScenarioScope detail={JSON.stringify([section, projectId, teamId, tab])}>
      <SectionScreen />
    </ScenarioScope>
  );
}
function SectionScreen() {
  const { section } = useLocalSearchParams<{ section: string }>();
  switch (section) {
    case 'efficiency':
      return <Efficiency />;
    case 'planning':
      return <Planning />;
    case 'teams':
      return <Teams />;
    case 'projects':
      return <Projects />;
    case 'roadmap':
      return <Roadmap />;
    case 'resources':
      return <Resources />;
    case 'hiring':
      return <Hiring />;
    case 'forecast':
      return <Financial />;
    case 'scenarios':
      return <Scenarios />;
    case 'settings':
      return <Settings />;
    default:
      return (
        <Empty title="Page not found" description="Choose a page from the planning navigation." />
      );
  }
}
