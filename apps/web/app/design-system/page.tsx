'use client';

import { useState } from 'react';

import { AppShell } from '@/components/layout/app-shell';
import { Badge, CountBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { BarChart } from '@/components/ui/chart';
import { Dialog } from '@/components/ui/dialog';
import { Input, SearchInput, Select } from '@/components/ui/input';
import { StatCard } from '@/components/ui/stat-card';
import { StateView } from '@/components/ui/state-view';
import { DataTable, ListRow } from '@/components/ui/table';
import { Tabs } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { ROLE_LABEL, type ManagementRole } from '@/lib/nav-config';

const ROLES: ManagementRole[] = ['OWNER', 'ADMIN', 'AGENCY_OWNER', 'RESELLER'];

const BADGE_COUNTS_BY_ROLE: Record<ManagementRole, Record<string, number>> = {
  OWNER: { pendingReports: 5, pendingPayouts: 3, unreadNotifications: 12 },
  ADMIN: { pendingReports: 5, unreadNotifications: 4 },
  AGENCY_OWNER: { pendingApplications: 2, unreadNotifications: 1 },
  RESELLER: { unreadNotifications: 0 },
};

type DemoRow = { id: number; name: string; status: 'success' | 'warning' | 'danger' };

const DEMO_ROWS: DemoRow[] = [
  { id: 1, name: 'ShaanLive', status: 'success' },
  { id: 2, name: 'Ayesha_', status: 'warning' },
  { id: 3, name: 'Fake_Account_02', status: 'danger' },
];

export default function DesignSystemPage() {
  const [role, setRole] = useState<ManagementRole>('OWNER');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [tab, setTab] = useState('pending');
  const [tableState, setTableState] = useState<'loading' | 'success' | 'empty' | 'error'>('success');
  const toast = useToast();

  return (
    <AppShell
      role={role}
      title="Design System Preview"
      userLabel={`${ROLE_LABEL[role]} (preview)`}
      badgeCounts={BADGE_COUNTS_BY_ROLE[role]}
      onLogout={() => toast.show('Logged out (preview only)', 'info')}
    >
      <div className="mx-auto flex max-w-4xl flex-col gap-10 pb-24">
        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Role (sidebar changes with this)</h2>
          <div className="mt-2 flex flex-wrap gap-2">
            {ROLES.map((r) => (
              <Button key={r} variant={role === r ? 'primary' : 'secondary'} size="sm" onClick={() => setRole(r)}>
                {ROLE_LABEL[r]}
              </Button>
            ))}
          </div>
        </section>

        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Buttons</h2>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button variant="primary">Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="danger">Danger</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="primary" loading>
              Loading
            </Button>
            <Button variant="primary" disabled>
              Disabled
            </Button>
            <Button variant="primary" size="sm">
              Small
            </Button>
          </div>
        </section>

        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Badges</h2>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Badge tone="success">Approved</Badge>
            <Badge tone="warning">Pending</Badge>
            <Badge tone="danger">Banned</Badge>
            <Badge tone="neutral">Neutral</Badge>
            <Badge tone="primary">VIP</Badge>
            <CountBadge count={7} />
          </div>
        </section>

        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Inputs</h2>
          <div className="mt-2 grid max-w-sm gap-3">
            <Input placeholder="Default input" />
            <Input placeholder="Disabled input" disabled />
            <Input placeholder="Input with error" error="This field is required" />
            <SearchInput placeholder="Search users" />
            <Select defaultValue="all">
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="banned">Banned</option>
            </Select>
          </div>
        </section>

        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Stat cards &amp; chart</h2>
          <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard label="Online users" value="12,480" />
            <StatCard label="Live rooms" value="342" delta={{ value: '12.4%', positive: true }} />
            <StatCard label="Reports" value="5" delta={{ value: '3', positive: false }} />
            <StatCard label="Diamond sales" value="2.4M" delta={{ value: '8.2%', positive: true }} />
          </div>
          <div className="mt-3 rounded-lg border border-border bg-surface p-4">
            <BarChart data={[28, 40, 34, 52, 46, 60, 64]} />
          </div>
        </section>

        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Tabs</h2>
          <div className="mt-2 max-w-sm">
            <Tabs
              value={tab}
              onChange={setTab}
              tabs={[
                { value: 'pending', label: 'Pending', badge: 3 },
                { value: 'paid', label: 'Paid' },
              ]}
            />
          </div>
        </section>

        <section>
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Table / list rows + states</h2>
            <Select value={tableState} onChange={(e) => setTableState(e.target.value as typeof tableState)} className="h-9 text-xs">
              <option value="success">success</option>
              <option value="loading">loading</option>
              <option value="empty">empty</option>
              <option value="error">error</option>
            </Select>
          </div>
          <div className="mt-2">
            <StateView state={tableState} onRetry={() => toast.show('Retried (preview only)', 'info')}>
              <DataTable
                columns={[
                  { key: 'name', header: 'Name', render: (r: DemoRow) => r.name },
                  {
                    key: 'status',
                    header: 'Status',
                    render: (r: DemoRow) => (
                      <Badge tone={r.status}>{r.status === 'success' ? 'Active' : r.status === 'warning' ? 'Pending' : 'Banned'}</Badge>
                    ),
                  },
                ]}
                rows={tableState === 'empty' ? [] : DEMO_ROWS}
                mobileRow={(r: DemoRow) => (
                  <ListRow
                    title={r.name}
                    trailing={<Badge tone={r.status}>{r.status === 'success' ? 'Active' : r.status === 'warning' ? 'Pending' : 'Banned'}</Badge>}
                  />
                )}
              />
            </StateView>
          </div>
        </section>

        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Dialog (confirmation for risky actions)</h2>
          <div className="mt-2">
            <Button variant="danger" onClick={() => setDialogOpen(true)}>
              Ban host…
            </Button>
          </div>
          <Dialog
            open={dialogOpen}
            onClose={() => setDialogOpen(false)}
            title="Ban this host?"
            description="They will be removed from all live rooms and cannot stream again until unbanned. This action is logged."
            danger
            confirmLabel="Ban host"
            onConfirm={() => {
              setDialogOpen(false);
              toast.show('Host banned (preview only)', 'success');
            }}
          />
        </section>

        <section>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Toasts</h2>
          <div className="mt-2 flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => toast.show('Payout approved', 'success')}>
              Success toast
            </Button>
            <Button variant="secondary" size="sm" onClick={() => toast.show('Could not reach the server', 'error')}>
              Error toast
            </Button>
            <Button variant="secondary" size="sm" onClick={() => toast.show('5 diamonds sent to @ayesha_', 'info')}>
              Info toast
            </Button>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
