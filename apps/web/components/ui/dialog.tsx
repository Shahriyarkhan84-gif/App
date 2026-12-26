'use client';

import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

import { Button } from './button';

/**
 * Confirmation dialog for risky actions (ban, payout, diamond transfer).
 * On phones this slides up from the bottom like a native sheet; on
 * desktop it centers as a modal. Same component, same props — the
 * breakpoint classes below do the adapting.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  danger,
  confirmLabel = 'Confirm',
  onConfirm,
  confirmLoading,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  danger?: boolean;
  confirmLabel?: string;
  onConfirm?: () => void;
  confirmLoading?: boolean;
  children?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 md:items-center" role="dialog" aria-modal>
      <div className="w-full max-w-md rounded-t-lg border border-border bg-surface p-6 md:rounded-lg">
        <div className="flex items-start justify-between gap-4">
          <h2 className="text-lg font-bold text-text">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/5">
            <X className="h-4 w-4 text-muted" />
          </button>
        </div>
        {description && <p className="mt-2 text-sm text-muted">{description}</p>}
        {children && <div className="mt-4">{children}</div>}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {onConfirm && (
            <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={confirmLoading}>
              {confirmLabel}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
