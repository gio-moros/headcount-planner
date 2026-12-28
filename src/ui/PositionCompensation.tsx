import React from 'react';
import { View } from 'react-native';
import type { Position } from '../domain/types';
import { T } from './primitives';
import { styles } from './theme';

export function PositionCompensation({ position: p }: { position: Position }) {
  const employee = p.kind === 'employee';
  const hourly = !employee && p.contractorMode === 'hourly';
  const rate = employee ? p.annualSalary : hourly ? p.hourlyRate : p.monthlyFee;
  const period = employee ? 'year' : hourly ? 'hr' : 'mo';
  return (
    <View style={{ gap: 3 }}>
      <T style={{ fontSize: 12 }}>
        {rate === null
          ? 'Compensation needed'
          : `${rate.toLocaleString('en-US', { maximumFractionDigits: 20 })} ${p.currency}/${period}`}
      </T>
      <T style={styles.caption}>
        {employee
          ? 'Annual full-time base'
          : hourly
            ? `${p.paidHoursPerWeek} paid hours/week`
            : 'Fixed monthly fee'}
      </T>
    </View>
  );
}
