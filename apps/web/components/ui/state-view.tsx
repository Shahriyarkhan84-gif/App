import { AlertTriangle, Inbox, Loader2, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from './button';

/**
 * Covers the 7 states every screen must handle (see AGENTS.md):
 * loading · success · error · empty · offline · permission · disabled.
 * Pass `state="success"` (or omit) to just render `children` directly.
 */
export function StateView({
  state,
  message,
  onRetry,
  children,
}: {
  state: 'loading' | 'success' | 'error' | 'empty' | 'offline' | 'permission' | 'disabled';
  message?: string;
  onRetry?: () => void;
  children?: ReactNode;
}) {
  if (state === 'success') return <>{children}</>;

  if (state === 'loading') {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-16 text-muted">
        <Loader2 className="h-6 w-6 animate-spin" />
        <p className="text-sm">{message ?? 'Loading…'}</p>
      </div>
    );
  }

  if (state === 'empty') {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border py-16 text-muted">
        <Inbox className="h-6 w-6" />
        <p className="text-sm">{message ?? 'Nothing here yet.'}</p>
      </div>
    );
  }

  if (state === 'offline') {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-16 text-muted">
        <WifiOff className="h-6 w-6" />
        <p className="text-sm">{message ?? 'You are offline. Check your connection.'}</p>
        {onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            Retry
          </Button>
        )}
      </div>
    );
  }

  if (state === 'permission') {
    return (
      <div className="flex flex-col items-center justify-center gap-2 py-16 text-muted">
        <AlertTriangle className="h-6 w-6 text-warning" />
        <p className="text-sm">{message ?? "You don't have permission to view this."}</p>
      </div>
    );
  }

  if (state === 'disabled') {
    return <div className="pointer-events-none select-none opacity-50">{children}</div>;
  }

  // error
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-16 text-danger">
      <AlertTriangle className="h-6 w-6" />
      <p className="text-sm">{message ?? 'Something went wrong.'}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}
