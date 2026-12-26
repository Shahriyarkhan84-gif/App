'use client';

import { ChevronsLeft, ChevronsRight, X } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { CountBadge } from '@/components/ui/badge';
import { cn } from '@/lib/cn';
import { COMMON_NAV, LOGOUT_ITEM, NAV_BY_ROLE, ROLE_LABEL, type ManagementRole, type NavItem } from '@/lib/nav-config';

function NavLink({
  item,
  collapsed,
  active,
  badgeCount,
  onNavigate,
}: {
  item: NavItem;
  collapsed: boolean;
  active: boolean;
  badgeCount?: number;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex min-h-touch items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors',
        collapsed && 'justify-center px-0',
        active ? 'bg-primary/15 text-primary' : 'text-muted hover:bg-white/5 hover:text-text',
      )}
      title={collapsed ? item.label : undefined}
    >
      <Icon className="h-5 w-5 shrink-0" aria-hidden />
      {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
      {!collapsed && typeof badgeCount === 'number' && <CountBadge count={badgeCount} />}
    </Link>
  );
}

export function SidebarContent({
  role,
  collapsed,
  badgeCounts,
  onNavigate,
  onLogout,
}: {
  role: ManagementRole;
  collapsed: boolean;
  badgeCounts: Record<string, number>;
  onNavigate?: () => void;
  onLogout: () => void;
}) {
  const pathname = usePathname();
  const sections = NAV_BY_ROLE[role];

  return (
    <div className="flex h-full flex-col">
      <div className={cn('flex items-center gap-2 px-4 py-5', collapsed && 'justify-center px-0')}>
        <Image src="/logo.png" alt="Zynalive" width={28} height={28} className="rounded-sm" />
        {!collapsed && (
          <div className="min-w-0">
            <p className="truncate text-sm font-extrabold text-text">Zynalive</p>
            <p className="truncate text-xs text-muted">{ROLE_LABEL[role]}</p>
          </div>
        )}
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-2 pb-4">
        {sections.map((section, i) => (
          <div key={section.title ?? i} className="space-y-1">
            {section.title && !collapsed && (
              <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">{section.title}</p>
            )}
            {section.items.map((item) => (
              <NavLink
                key={item.href}
                item={item}
                collapsed={collapsed}
                active={pathname === item.href}
                badgeCount={item.badgeKey ? badgeCounts[item.badgeKey] : undefined}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        ))}
      </nav>

      <div className="space-y-1 border-t border-border px-2 py-3">
        {COMMON_NAV.map((item) => (
          <NavLink
            key={item.href}
            item={item}
            collapsed={collapsed}
            active={pathname === item.href}
            badgeCount={item.badgeKey ? badgeCounts[item.badgeKey] : undefined}
            onNavigate={onNavigate}
          />
        ))}
        <button
          onClick={onLogout}
          className={cn(
            'flex min-h-touch w-full items-center gap-3 rounded-md px-3 text-sm font-medium text-muted transition-colors hover:bg-danger/10 hover:text-danger',
            collapsed && 'justify-center px-0',
          )}
          title={collapsed ? LOGOUT_ITEM.label : undefined}
        >
          <LOGOUT_ITEM.icon className="h-5 w-5 shrink-0" aria-hidden />
          {!collapsed && <span>{LOGOUT_ITEM.label}</span>}
        </button>
      </div>
    </div>
  );
}

export function Sidebar({
  role,
  collapsed,
  onToggleCollapsed,
  badgeCounts,
  onLogout,
}: {
  role: ManagementRole;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  badgeCounts: Record<string, number>;
  onLogout: () => void;
}) {
  return (
    <aside
      className={cn(
        'relative hidden shrink-0 border-r border-border bg-surface transition-[width] duration-200 md:flex md:flex-col',
        collapsed ? 'w-[76px]' : 'w-64',
      )}
    >
      <SidebarContent role={role} collapsed={collapsed} badgeCounts={badgeCounts} onLogout={onLogout} />
      <button
        onClick={onToggleCollapsed}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        className="absolute -right-3 top-6 flex h-6 w-6 items-center justify-center rounded-full border border-border bg-surface text-muted hover:text-text"
      >
        {collapsed ? <ChevronsRight className="h-3.5 w-3.5" /> : <ChevronsLeft className="h-3.5 w-3.5" />}
      </button>
    </aside>
  );
}

export function MobileSidebarDrawer({
  open,
  onClose,
  role,
  badgeCounts,
  onLogout,
}: {
  open: boolean;
  onClose: () => void;
  role: ManagementRole;
  badgeCounts: Record<string, number>;
  onLogout: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex md:hidden">
      <div className="absolute inset-0 bg-black/60" onClick={onClose} aria-hidden />
      <div className="relative flex w-72 max-w-[85vw] flex-col bg-surface shadow-xl">
        <button
          onClick={onClose}
          aria-label="Close menu"
          className="absolute right-2 top-2 flex h-9 w-9 items-center justify-center rounded-md text-muted hover:text-text"
        >
          <X className="h-5 w-5" />
        </button>
        <SidebarContent role={role} collapsed={false} badgeCounts={badgeCounts} onNavigate={onClose} onLogout={onLogout} />
      </div>
    </div>
  );
}
