import type { LucideIcon } from 'lucide-react';
import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  Building2,
  Clock,
  FileText,
  Flag,
  Gem,
  Gift,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Radio,
  ReceiptText,
  ScrollText,
  Send,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Store,
  TrendingUp,
  UserCircle,
  Users,
  Wallet,
} from 'lucide-react';

/**
 * Management-system roles. Distinct from the backend's raw AppRole enum
 * (OWNER_ADMIN/SUPER_ADMIN/AGENCY_ADMIN/...) so the sidebar can be built
 * now and wired to real permissions in step 2 without changing this file.
 */
export type ManagementRole = 'OWNER' | 'ADMIN' | 'AGENCY_OWNER' | 'RESELLER';

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Key into a badge-counts map (e.g. "pendingReports") — resolved at render time. */
  badgeKey?: string;
};

export type NavSection = {
  title?: string;
  items: NavItem[];
};

const OWNER_NAV: NavSection[] = [
  { title: 'Overview', items: [
    { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { label: 'Analytics', href: '/analytics', icon: BarChart3 },
  ] },
  { title: 'People', items: [
    { label: 'Users', href: '/users', icon: Users },
    { label: 'Hosts', href: '/hosts', icon: Radio },
    { label: 'Agencies', href: '/agencies', icon: Building2 },
    { label: 'Resellers', href: '/resellers', icon: Store },
    { label: 'Staff', href: '/staff', icon: ShieldCheck },
  ] },
  { title: 'Live', items: [
    { label: 'Live rooms', href: '/live-rooms', icon: Radio },
    { label: 'Reports', href: '/reports', icon: Flag, badgeKey: 'pendingReports' },
  ] },
  { title: 'Money', items: [
    { label: 'Diamond wallet', href: '/wallet', icon: Gem },
    { label: 'Transactions', href: '/transactions', icon: ArrowLeftRight },
    { label: 'Gifts', href: '/gifts', icon: Gift },
    { label: 'Payouts', href: '/payouts', icon: ReceiptText, badgeKey: 'pendingPayouts' },
  ] },
  { title: 'System', items: [
    { label: 'Roles', href: '/roles', icon: KeyRound },
    { label: 'Audit log', href: '/audit-log', icon: ScrollText },
    { label: 'Settings', href: '/settings', icon: Settings },
  ] },
];

const ADMIN_NAV: NavSection[] = [
  { items: [
    { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { label: 'Users', href: '/users', icon: Users },
    { label: 'Hosts', href: '/hosts', icon: Radio },
    { label: 'Agencies', href: '/agencies', icon: Building2 },
    { label: 'Live rooms', href: '/live-rooms', icon: Radio },
    { label: 'Reports', href: '/reports', icon: Flag, badgeKey: 'pendingReports' },
  ] },
];

const AGENCY_OWNER_NAV: NavSection[] = [
  { items: [
    { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { label: 'My hosts', href: '/my-hosts', icon: Radio },
    { label: 'Applications', href: '/applications', icon: FileText, badgeKey: 'pendingApplications' },
    { label: 'Live hours', href: '/live-hours', icon: Clock },
    { label: 'Earnings', href: '/earnings', icon: TrendingUp },
    { label: 'Payouts', href: '/payouts', icon: ReceiptText },
  ] },
];

const RESELLER_NAV: NavSection[] = [
  { items: [
    { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
    { label: 'My wallet', href: '/my-wallet', icon: Wallet },
    { label: 'Send diamonds', href: '/send-diamonds', icon: Send },
    { label: 'Buy request', href: '/buy-request', icon: ShoppingCart },
    { label: 'Sales history', href: '/sales-history', icon: History },
  ] },
];

export const NAV_BY_ROLE: Record<ManagementRole, NavSection[]> = {
  OWNER: OWNER_NAV,
  ADMIN: ADMIN_NAV,
  AGENCY_OWNER: AGENCY_OWNER_NAV,
  RESELLER: RESELLER_NAV,
};

/** Shown under every role, pinned to the bottom of the sidebar. */
export const COMMON_NAV: NavItem[] = [
  { label: 'Notifications', href: '/notifications', icon: Bell, badgeKey: 'unreadNotifications' },
  { label: 'Profile', href: '/profile', icon: UserCircle },
];

export const LOGOUT_ITEM: NavItem = { label: 'Log out', href: '#logout', icon: LogOut };

export const ROLE_LABEL: Record<ManagementRole, string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  AGENCY_OWNER: 'Agency Owner',
  RESELLER: 'Reseller',
};
