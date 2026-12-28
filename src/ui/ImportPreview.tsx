import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useForecastBatch } from '../data/useForecastBatch';
import { importExpenseSummary, type ImportKind, type previewImport } from '../domain/transfers';
import type { Position } from '../domain/types';
import { ENGINE_VERSION } from '../domain/versions';
import { ForecastProgress } from './ForecastProgress';
import { Button, Chip, DataTable, T } from './primitives';
import { colors, financialMoney, styles } from './theme';

function positionImportDetails(position: Position) {
  const compensation =
    position.kind === 'employee'
      ? `Employee · annual full-time salary ${position.annualSalary ?? 'missing'} ${position.currency} · bonus ${position.bonusPercent}% · employer contributions ${position.employerPercent}% · annual full-time benefits ${position.annualBenefits} ${position.currency}`
      : position.contractorMode === 'hourly'
        ? `Contractor · hourly rate ${position.hourlyRate ?? 'missing'} ${position.currency} · ${position.paidHoursPerWeek} paid hours/week`
        : `Contractor · monthly fee ${position.monthlyFee ?? 'missing'} ${position.currency}`;
  return `${compensation} · recruiting ${position.recruitingCost} ${position.currency} · equipment ${position.equipmentCost} ${position.currency} · ${position.fte} FTE · ${position.status}${position.hiringStage ? ` (${position.hiringStage})` : ''} · ${position.startDate} to ${position.endDate ?? 'no end date'} · ${position.rampDays}-day ramp-up`;
}

const pageSize = 5;
export function ImportPreview({
  preview,
  kind,
  stale,
  disabled,
  onImport,
}: {
  preview: ReturnType<typeof previewImport>;
  kind: ImportKind;
  stale: boolean;
  disabled: boolean;
  onImport: () => void;
}) {
  const { next, errors, rows } = preview;
  const [start, setStart] = useState(0);
  const count = errors.length || rows;
  const last = Math.floor((count - 1) / pageSize) * pageSize;
  const end = Math.min(start + pageSize, count);
  const tasks = useMemo(
    () =>
      next && !stale && kind !== 'estimates'
        ? [{ inputs: next, version: ENGINE_VERSION, staffing: false }]
        : [],
    [next, kind, stale],
  );
  const { forecasts, error, retry } = useForecastBatch(tasks);
  const forecast = forecasts?.[0];
  const summary = useMemo(
    () =>
      forecast && next && kind !== 'estimates'
        ? importExpenseSummary(forecast, kind, next[kind].slice(-rows))
        : undefined,
    [forecast, next, kind, rows],
  );
  const ready = !!next && !stale && (kind === 'estimates' || !!summary);
  const offset = next ? next[kind].length - rows : 0;
  const teamName = (id: string | null) => next?.teams.find((t) => t.id === id)?.name ?? 'Shared';
  const projectName = (id: string) => next?.projects.find((p) => p.id === id)?.name ?? id;
  return (
    <View style={{ gap: 12 }}>
      <View style={[styles.row, { flexWrap: 'wrap' }]}>
        <Chip tone={errors.length ? 'red' : summary?.incomplete || !ready ? 'amber' : 'green'}>
          {errors.length
            ? `${count} validation error${count === 1 ? '' : 's'}`
            : `${rows} row${rows === 1 ? '' : 's'} ${ready ? 'ready to import' : 'in preview'}`}
        </Chip>
        {count > pageSize && (
          <>
            <T style={styles.caption} accessibilityLiveRegion="polite">
              {errors.length ? 'Errors' : 'Records'} {start + 1}–{end} of {count}
            </T>
            <Button variant="secondary" disabled={!start} onPress={() => setStart(0)}>
              First
            </Button>
            <Button
              variant="secondary"
              disabled={!start}
              onPress={() => setStart(start - pageSize)}
            >
              Previous
            </Button>
            <Button
              variant="secondary"
              disabled={start >= last}
              onPress={() => setStart(start + pageSize)}
            >
              Next
            </Button>
            <Button variant="secondary" disabled={start >= last} onPress={() => setStart(last)}>
              Last
            </Button>
          </>
        )}
      </View>
      {errors.slice(start, end).map((message, i) => (
        <T key={i} style={{ color: colors.red, fontSize: 12 }}>
          {message}
        </T>
      ))}
      {next && (
        <>
          {stale ? (
            <T style={{ color: colors.amber }}>
              The plan changed. Validate again before importing.
            </T>
          ) : kind !== 'estimates' && !summary ? (
            <ForecastProgress
              label="Calculating the expense from all new rows…"
              error={error}
              retry={retry}
            />
          ) : null}
          {summary && forecast && (
            <View style={{ gap: 4 }} accessibilityLiveRegion="polite">
              <T style={styles.sectionTitle}>
                Known expense from new rows · {financialMoney(summary.known)} USD
              </T>
              <T style={styles.caption}>
                {forecast.monthlyCosts[0]!.month} through {forecast.monthlyCosts.at(-1)!.month} ·
                All pages combined. Excludes existing records, proposals and charges outside this
                period.
              </T>
              {summary.incomplete > 0 && (
                <T style={{ color: colors.amber }} accessibilityRole="alert">
                  Incomplete total · {summary.incomplete} of {rows} records · Missing compensation
                  or exchange rates. Only priced charges are included.
                </T>
              )}
            </View>
          )}
          <DataTable
            fitColumns
            minWidth={700}
            columns={[
              { label: 'CSV row', width: 64 },
              { label: 'Record', flex: 1 },
              ...(summary ? [{ label: 'Known USD', width: 125 }] : []),
              { label: 'Details', flex: 3 },
            ]}
            rows={next[kind].slice(offset + start, offset + end).map((item, i) => {
              const row = start + i + 2;
              const team = teamName(item.teamId);
              if ('personWeeks' in item) {
                const terms = [
                  team,
                  `${item.personWeeks} person-weeks`,
                  item.optimistic !== undefined && `optimistic ${item.optimistic}`,
                  item.pessimistic !== undefined && `pessimistic ${item.pessimistic}`,
                  item.requiredRole && `requires ${item.requiredRole}`,
                ];
                return [row, projectName(item.projectId), terms.filter(Boolean).join(' · ')];
              }
              const costs = summary?.totals.get(item.id);
              const amount = costs
                ? [
                    costs.known.isZero() && (costs.missingPay || costs.missingFx)
                      ? '—'
                      : financialMoney(costs.known.toNumber()),
                    costs.missingPay && 'Missing pay',
                    costs.missingFx && 'Missing FX',
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : '';
              const details =
                'role' in item
                  ? [team, item.role, item.level, positionImportDetails(item)]
                  : [
                      team,
                      item.projectId && projectName(item.projectId),
                      item.category,
                      `${item.amount} ${item.currency} · ${item.cadence}`,
                      item.cadence === 'once'
                        ? item.startDate
                        : `${item.startDate} to ${item.endDate ?? 'no end date'}`,
                    ];
              return [
                row,
                'role' in item ? item.name || item.role : item.name,
                ...(summary ? [amount] : []),
                details.filter(Boolean).join(' · '),
              ];
            })}
          />
          <Button disabled={!ready || disabled} onPress={onImport}>
            Import validated rows
          </Button>
        </>
      )}
    </View>
  );
}
