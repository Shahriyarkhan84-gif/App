'use client';

import { Search } from 'lucide-react';
import { forwardRef, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react';

import { cn } from '@/lib/cn';

export type InputProps = InputHTMLAttributes<HTMLInputElement> & { error?: string };

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ className, error, ...props }, ref) {
  return (
    <div className="flex flex-col gap-1">
      <input
        ref={ref}
        className={cn(
          'h-11 w-full rounded-md border border-border bg-surface px-3 text-sm text-text placeholder:text-muted',
          'focus:outline-none focus:ring-2 focus:ring-primary/60',
          'disabled:cursor-not-allowed disabled:opacity-50',
          error && 'border-danger focus:ring-danger/60',
          className,
        )}
        {...props}
      />
      {error && <span className="text-xs text-danger">{error}</span>}
    </div>
  );
});

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement>;

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ className, children, ...props }, ref) {
  return (
    <select
      ref={ref}
      className={cn(
        'h-11 rounded-md border border-border bg-surface px-3 text-sm text-text',
        'focus:outline-none focus:ring-2 focus:ring-primary/60',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    >
      {children}
    </select>
  );
});

export function SearchInput({ className, ...props }: InputProps) {
  return (
    <div className={cn('relative flex items-center', className)}>
      <Search className="pointer-events-none absolute left-3 h-4 w-4 text-muted" aria-hidden />
      <input
        className={cn(
          'h-11 w-full rounded-md border border-border bg-surface pl-9 pr-3 text-sm text-text placeholder:text-muted',
          'focus:outline-none focus:ring-2 focus:ring-primary/60',
        )}
        {...props}
      />
    </div>
  );
}
