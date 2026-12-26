'use client';

import { useState, type ReactNode } from 'react';

import type { ManagementRole } from '@/lib/nav-config';

import { MobileSidebarDrawer, Sidebar } from './sidebar';
import { TopBar } from './top-bar';

export function AppShell({
  role,
  title,
  userLabel,
  badgeCounts = {},
  onLogout,
  children,
}: {
  role: ManagementRole;
  title: string;
  userLabel?: string;
  badgeCounts?: Record<string, number>;
  onLogout: () => void;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex h-dvh bg-bg text-text">
      <Sidebar
        role={role}
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed((c) => !c)}
        badgeCounts={badgeCounts}
        onLogout={onLogout}
      />
      <MobileSidebarDrawer open={mobileOpen} onClose={() => setMobileOpen(false)} role={role} badgeCounts={badgeCounts} onLogout={onLogout} />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar title={title} onOpenMenu={() => setMobileOpen(true)} unreadNotifications={badgeCounts.unreadNotifications ?? 0} userLabel={userLabel} />
        <main className="flex-1 overflow-y-auto p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
