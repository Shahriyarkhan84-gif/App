import { cn } from '@/lib/cn';

export function StatCard({
  label,
  value,
  delta,
  className,
}: {
  label: string;
  value: string;
  delta?: { value: string; positive: boolean };
  className?: string;
}) {
  return (
    <div className={cn('rounded-lg border border-border bg-surface p-4', className)}>
      <p className="text-xs text-muted">{label}</p>
      <div className="mt-1 flex items-baseline gap-2">
        <p className="text-xl font-extrabold text-text">{value}</p>
        {delta && (
          <span className={cn('text-xs font-semibold', delta.positive ? 'text-success' : 'text-danger')}>
            {delta.positive ? '+' : ''}
            {delta.value}
          </span>
        )}
      </div>
    </div>
  );
}

/** Loading placeholder matching StatCard's shape. */
export function StatCardSkeleton() {
  return (
    <div className="animate-pulse rounded-lg border border-border bg-surface p-4">
      <div className="h-3 w-20 rounded bg-white/10" />
      <div className="mt-2 h-6 w-16 rounded bg-white/10" />
    </div>
  );
}
