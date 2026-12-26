import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';

export type Column<T> = {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  className?: string;
};

/**
 * Desktop table that becomes a stacked list of ListRow-style cards on
 * small screens. Pass the same columns; `mobileRow` renders the compact
 * card for phones (falls back to a simple key/value stack if omitted).
 */
export function DataTable<T extends { id: string | number }>({
  columns,
  rows,
  mobileRow,
  loading,
  emptyMessage = 'Nothing here yet.',
}: {
  columns: Column<T>[];
  rows: T[] | null;
  mobileRow?: (row: T) => ReactNode;
  loading?: boolean;
  emptyMessage?: string;
}) {
  if (loading || rows === null) {
    return (
      <div className="space-y-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-14 animate-pulse rounded-md border border-border bg-surface" />
        ))}
      </div>
    );
  }

  if (rows.length === 0) {
    return <div className="rounded-md border border-dashed border-border p-8 text-center text-sm text-muted">{emptyMessage}</div>;
  }

  return (
    <>
      {/* Desktop/tablet table */}
      <div className="hidden overflow-hidden rounded-lg border border-border md:block">
        <table className="w-full text-sm">
          <thead className="bg-surface text-xs uppercase tracking-wide text-muted">
            <tr>
              {columns.map((col) => (
                <th key={col.key} className={cn('px-4 py-3 text-left font-semibold', col.className)}>
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((row) => (
              <tr key={row.id} className="bg-bg hover:bg-surface">
                {columns.map((col) => (
                  <td key={col.key} className={cn('px-4 py-3', col.className)}>
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile stacked cards */}
      <div className="flex flex-col gap-2 md:hidden">
        {rows.map((row) =>
          mobileRow ? (
            <div key={row.id}>{mobileRow(row)}</div>
          ) : (
            <div key={row.id} className="rounded-lg border border-border bg-surface p-3 text-sm">
              {columns.map((col) => (
                <div key={col.key} className="flex items-center justify-between py-1">
                  <span className="text-xs text-muted">{col.header}</span>
                  <span>{col.render(row)}</span>
                </div>
              ))}
            </div>
          ),
        )}
      </div>
    </>
  );
}

/** A single touch-friendly row for mobile lists (44px+ target, title/subtitle/trailing). */
export function ListRow({
  title,
  subtitle,
  trailing,
  onClick,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  trailing?: ReactNode;
  onClick?: () => void;
}) {
  const Comp = onClick ? 'button' : 'div';
  return (
    <Comp
      onClick={onClick}
      className={cn(
        'flex min-h-touch w-full items-center justify-between gap-3 rounded-lg border border-border bg-surface px-3 py-3 text-left',
        onClick && 'hover:border-primary/40',
      )}
    >
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-text">{title}</p>
        {subtitle && <p className="truncate text-xs text-muted">{subtitle}</p>}
      </div>
      {trailing && <div className="shrink-0">{trailing}</div>}
    </Comp>
  );
}
