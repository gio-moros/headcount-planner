import React from 'react';
import { Platform } from 'react-native';
import { DataTable } from './primitives';
import { colors } from './theme';

type Props = Pick<React.ComponentProps<typeof DataTable>, 'columns' | 'rows'> & {
  label: string;
  minWidth: number;
};

function scrollColumns(event: React.KeyboardEvent<HTMLDivElement>) {
  if (
    event.target !== event.currentTarget ||
    event.ctrlKey ||
    event.altKey ||
    event.metaKey ||
    event.shiftKey
  )
    return;
  const area = event.currentTarget;
  const end = Math.max(0, area.scrollWidth - area.clientWidth);
  if (!end) return;
  const step = Math.min(220, Math.floor(area.clientWidth / 2));
  switch (event.key) {
    case 'Home':
      area.scrollLeft = 0;
      break;
    case 'End':
      area.scrollLeft = end;
      break;
    case 'ArrowLeft':
      area.scrollLeft = Math.max(0, area.scrollLeft - step);
      break;
    case 'ArrowRight':
      area.scrollLeft = Math.min(end, area.scrollLeft + step);
      break;
    default:
      return;
  }
  event.preventDefault();
}

/** Keep the period and column headings in view during long budget reviews. */
export function FinancialTable({ columns, rows, minWidth, label }: Props) {
  if (Platform.OS !== 'web')
    return <DataTable fitColumns label={label} columns={columns} rows={rows} minWidth={minWidth} />;
  const last = columns.length - 1;
  const cell = (index: number, header = false): React.CSSProperties => ({
    padding: '10px 14px',
    boxSizing: 'border-box',
    height: header ? 46 : 60,
    backgroundColor: header ? '#F8FAF6' : colors.white,
    borderBottom: '1px solid ' + colors.line,
    textAlign: index === 0 || index === last ? 'left' : 'right',
    fontWeight: 'normal',
    overflowWrap: 'anywhere',
    ...(header && {
      position: 'sticky',
      top: 0,
      zIndex: 2,
      fontFamily: 'DMSans_600SemiBold, sans-serif',
      fontSize: 10,
      letterSpacing: 0.7,
      color: colors.muted,
      textTransform: 'uppercase',
    }),
    ...(index === 0 && {
      position: 'sticky',
      left: 0,
      zIndex: header ? 3 : 1,
      borderRight: '1px solid ' + colors.line,
      fontFamily: 'DMSans_600SemiBold, sans-serif',
    }),
  });
  return (
    <div
      role="region"
      aria-label="Scroll financial forecast"
      tabIndex={0}
      onKeyDown={scrollColumns}
      style={{
        overflow: 'auto',
        maxHeight: 'min(65vh, 660px)',
        outlineOffset: -3,
        outlineColor: colors.accent,
      }}
    >
      <table
        aria-label={label}
        style={{
          width: '100%',
          minWidth,
          tableLayout: 'fixed',
          borderSpacing: 0,
          fontFamily: 'DMSans_400Regular, sans-serif',
          color: colors.text,
          fontSize: 13,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        <thead>
          <tr>
            {columns.map((column, index) => (
              <th
                key={column.label}
                scope="col"
                style={{
                  ...cell(index, true),
                  width:
                    index === 0
                      ? `min(${column.width ?? 120}px, 31vw)`
                      : index === last
                        ? 156
                        : undefined,
                }}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              <th scope="row" style={cell(0)}>
                {row[0]}
              </th>
              {row.slice(1).map((value, j) => (
                <td key={j} style={cell(j + 1)}>
                  {j + 1 === last ? <div style={{ display: 'inline-flex' }}>{value}</div> : value}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
