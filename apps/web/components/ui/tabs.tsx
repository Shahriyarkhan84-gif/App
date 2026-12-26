'use client';

import { cn } from '@/lib/cn';

export function Tabs({
  tabs,
  value,
  onChange,
}: {
  tabs: { value: string; label: string; badge?: number }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto rounded-md border border-border bg-surface p-1">
      {tabs.map((tab) => (
        <button
          key={tab.value}
          role="tab"
          aria-selected={tab.value === value}
          onClick={() => onChange(tab.value)}
          className={cn(
            'flex min-h-touch items-center gap-2 whitespace-nowrap rounded-sm px-3 text-sm font-medium transition-colors',
            tab.value === value ? 'bg-primary text-black' : 'text-muted hover:text-text',
          )}
        >
          {tab.label}
          {typeof tab.badge === 'number' && tab.badge > 0 && (
            <span
              className={cn(
                'rounded-full px-1.5 text-xs font-bold',
                tab.value === value ? 'bg-black/20 text-black' : 'bg-primary/20 text-primary',
              )}
            >
              {tab.badge}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
