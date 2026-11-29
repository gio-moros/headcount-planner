import React from 'react';
import { usePlanner } from '../data/PlannerContext';

/** Reset drafts and detail selections when their planning context changes, without remounting routing. */
export function ScenarioScope({
  children,
  detail = '',
}: {
  children: React.ReactNode;
  detail?: string;
}) {
  const { mode, session, workspace, scenario } = usePlanner();
  const key = JSON.stringify([
    mode,
    session?.user.id,
    workspace?.id,
    workspace?.role,
    scenario?.id,
    detail,
  ]);
  return <React.Fragment key={key}>{children}</React.Fragment>;
}
