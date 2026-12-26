'use client';

import { Bell, Menu } from 'lucide-react';

import { CountBadge } from '@/components/ui/badge';

export function TopBar({
  title,
  onOpenMenu,
  unreadNotifications = 0,
  userLabel,
}: {
  title: string;
  onOpenMenu: () => void;
  unreadNotifications?: number;
  userLabel?: string;
}) {
  return (
    <header className="flex min-h-touch items-center justify-between gap-3 border-b border-border bg-bg px-4 py-3 md:px-6">
      <div className="flex items-center gap-3">
        <button
          onClick={onOpenMenu}
          aria-label="Open menu"
          className="flex h-10 w-10 items-center justify-center rounded-md text-muted hover:bg-white/5 hover:text-text md:hidden"
        >
          <Menu className="h-5 w-5" />
        </button>
        <h1 className="text-lg font-bold text-text md:text-xl">{title}</h1>
      </div>
      <div className="flex items-center gap-3">
        {userLabel && <span className="hidden text-sm text-muted sm:inline">{userLabel}</span>}
        <button
          aria-label="Notifications"
          className="relative flex h-10 w-10 items-center justify-center rounded-md text-muted hover:bg-white/5 hover:text-text"
        >
          <Bell className="h-5 w-5" />
          {unreadNotifications > 0 && (
            <span className="absolute right-1 top-1">
              <CountBadge count={unreadNotifications} />
            </span>
          )}
        </button>
      </div>
    </header>
  );
}
