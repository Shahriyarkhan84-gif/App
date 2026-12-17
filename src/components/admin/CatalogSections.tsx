import { useState, type ReactNode } from 'react';
import { ScrollView, Switch, View } from 'react-native';

import { Filters, SearchBox, StatusPill, Table } from '@/components/admin/ConsoleSections';
import { AdminCard, listStyle, useAct } from '@/components/admin/shared';
import { resolveState, StateView } from '@/components/StateView';
import { GiftIcon } from '@/components/GiftIcon';
import { Button, Input, Row, Text } from '@/components/ui';
import { U } from '@/lib/brand';
import { rpc } from '@/lib/api';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { formatMoney } from '@/lib/types';

// Admin console batch 2 (Figma "Admin console · admin.zynalive.com · batch 2"): diamond packages,
// gift catalogue, frames, word filters, audit log. Data from 20261105030000_admin_catalog.sql.

const fmt = (n: number | null | undefined) => (n ?? 0).toLocaleString();
const digits = (v: string) => v.replace(/[^\d]/g, '');

function Field({ label, value, onChange, numeric, placeholder }: { label: string; value: string; onChange: (v: string) => void; numeric?: boolean; placeholder?: string }) {
  return (
    <View style={{ flexGrow: 1, flexBasis: 180 }}>
      <Input label={label} value={value} onChangeText={onChange} keyboardType={numeric ? 'decimal-pad' : 'default'} placeholder={placeholder} autoCapitalize="none" />
    </View>
  );
}

function OnSwitch({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  const { c } = useTheme();
  return (
    <Row gap={8}>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: c.primary, false: c.divider }} thumbColor="#FFFFFF" accessibilityLabel={label} />
      <Text variant="bodySmall">{label}</Text>
    </Row>
  );
}

function Editor({ title, children, onSave, onCancel, saving, canSave }: { title: string; children: ReactNode; onSave: () => void; onCancel: () => void; saving: boolean; canSave: boolean }) {
  const { c } = useTheme();
  return (
    <AdminCard style={{ gap: 12, borderWidth: 1, borderColor: c.primary }}>
      <Text variant="h3">{title}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>{children}</View>
      <Row gap={8}>
        <Button title="Save" size="sm" onPress={onSave} loading={saving} disabled={!canSave} />
        <Button title="Cancel" size="sm" variant="secondary" onPress={onCancel} />
      </Row>
    </AdminCard>
  );
}

// ---------------------------------------------------------------------------------- Packages

type Pack = { id: number; name: string; coins: number; price_minor: number; currency: string; region: string; active: boolean; sort: number; store_product_id: string | null };
type Region = { code: string; name: string; currency?: string };
type PackDraft = { id: number | null; name: string; coins: string; price: string; currency: string; region: string; active: boolean; sort: string; store: string };

export function PackagesSection() {
  const supabase = useSupabase();
  const offline = useOffline();
  const act = useAct();
  const [region, setRegion] = useState<string | null>(null);
  const [draft, setDraft] = useState<PackDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const [packs, regions] = await Promise.all([
      rpc<Pack[]>(supabase, 'admin_coin_packages'),
      supabase.from('regions').select('code,name,currency').order('sort'),
    ]);
    return { packs, regions: (regions.data ?? []) as Region[] };
  }, []);
  const regions: Region[] = data?.regions.length ? data.regions : [...new Set((data?.packs ?? []).map((p) => p.region))].map((code) => ({ code, name: code }));
  const current = region ?? regions[0]?.code ?? 'PK';
  const shown = (data?.packs ?? []).filter((p) => p.region === current);
  const edit = (p: Pack | null) => setDraft(p
    ? { id: p.id, name: p.name, coins: String(p.coins), price: (p.price_minor / 100).toFixed(2), currency: p.currency, region: p.region, active: p.active, sort: String(p.sort), store: p.store_product_id ?? '' }
    : { id: null, name: '', coins: '', price: '', currency: regions.find((r) => r.code === current)?.currency ?? 'pkr', region: current, active: true, sort: String(shown.length + 1), store: '' });
  const price = draft ? Math.round(Number(draft.price) * 100) : 0;
  const canSave = !!draft && draft.name.trim().length >= 2 && Number(draft.coins) > 0 && price > 0 && /^[a-z]{3}$/i.test(draft.currency);
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    await act('admin_upsert_coin_package', {
      p_id: draft.id, p_name: draft.name, p_coins: Number(draft.coins), p_price_minor: price, p_currency: draft.currency, p_region: draft.region,
      p_active: draft.active, p_sort: Number(draft.sort) || 0, p_store_product_id: draft.store || null,
    }, () => { setDraft(null); reload(); });
    setSaving(false);
  };
  return (
    <ScrollView contentContainerStyle={listStyle} keyboardShouldPersistTaps="handled">
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <Text muted style={{ flexShrink: 1 }}>Prices per region. A change applies to the next purchase and is logged.</Text>
        <Button title="Add package" size="sm" onPress={() => edit(null)} disabled={offline} />
      </Row>
      <Filters options={regions.map((r) => r.code)} value={current} onChange={setRegion} />
      {draft && (
        <Editor title={draft.id ? `Edit · ${draft.name}` : 'New package'} onSave={() => void save()} onCancel={() => setDraft(null)} saving={saving} canSave={canSave}>
          <Field label="Name" value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} placeholder="Popular" />
          <Field label={U.Spend} value={draft.coins} onChange={(v) => setDraft({ ...draft, coins: digits(v) })} numeric placeholder="520" />
          <Field label={`Price (${draft.currency.toUpperCase()})`} value={draft.price} onChange={(v) => setDraft({ ...draft, price: v.replace(/[^\d.]/g, '') })} numeric placeholder="399.00" />
          <Field label="Store product id" value={draft.store} onChange={(v) => setDraft({ ...draft, store: v.toLowerCase() })} placeholder="zynalive_diamonds_520" />
          <Field label="Order" value={draft.sort} onChange={(v) => setDraft({ ...draft, sort: digits(v) })} numeric />
          <View style={{ flexBasis: '100%' }}><OnSwitch value={draft.active} onChange={(v) => setDraft({ ...draft, active: v })} label="On sale" /></View>
        </Editor>
      )}
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: () => shown.length === 0, empty: { title: 'No packages in this region', body: 'Add one to put diamonds on sale here.' } })}>
        <Table
          head={[{ label: 'Package', flex: 2 }, { label: U.Spend, flex: 1.2 }, { label: 'Price', flex: 1.3 }, { label: 'Per 100', flex: 1.1 }, { label: 'Store product', flex: 2.4 }, { label: 'Status', flex: 1.2 }, { label: '', flex: 1 }]}
          rows={shown.map((p) => ({
            key: String(p.id),
            cells: [
              <Text key="n" variant="label">{p.name}</Text>,
              <Text key="c" style={{ fontVariant: ['tabular-nums'] }}>{fmt(p.coins)}</Text>,
              <Text key="p" style={{ fontVariant: ['tabular-nums'] }}>{formatMoney(p.price_minor, p.currency)}</Text>,
              <Text key="u" muted style={{ fontVariant: ['tabular-nums'] }}>{formatMoney(Math.round((p.price_minor * 100) / p.coins), p.currency)}</Text>,
              <Text key="s" muted selectable numberOfLines={1}>{p.store_product_id ?? '—'}</Text>,
              <StatusPill key="a" label={p.active ? 'On sale' : 'Off'} tone={p.active ? 'good' : 'muted'} />,
              <Button key="e" title="Edit" size="sm" variant="secondary" onPress={() => edit(p)} />,
            ],
          }))}
        />
      </StateView>
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------------- Gifts

type Gift = { id: number; name: string; icon: string; image?: string | null; coin_price: number; active: boolean; sort: number; regions: string[] | null; sent_30d: number };
type GiftDraft = { id: number | null; name: string; icon: string; price: string; active: boolean; sort: string; regions: string };

export function GiftsSection() {
  const supabase = useSupabase();
  const { c } = useTheme();
  const offline = useOffline();
  const act = useAct();
  const [draft, setDraft] = useState<GiftDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    // Pictures (gift_catalog.image) come from the public catalog; admin_gifts doesn't return them.
    const [gifts, pics] = await Promise.all([rpc<Gift[]>(supabase, 'admin_gifts'), supabase.from('gift_catalog').select('id,image')]);
    const img = new Map((pics.data ?? []).map((p) => [p.id as number, p.image as string | null]));
    return gifts.map((g) => ({ ...g, image: img.get(g.id) ?? null }));
  }, []);
  const edit = (g: Gift | null) => setDraft(g
    ? { id: g.id, name: g.name, icon: g.icon, price: String(g.coin_price), active: g.active, sort: String(g.sort), regions: (g.regions ?? []).join(', ') }
    : { id: null, name: '', icon: '', price: '', active: true, sort: String((data?.length ?? 0) + 1), regions: '' });
  const canSave = !!draft && draft.name.trim().length >= 2 && draft.icon.trim().length >= 1 && Number(draft.price) > 0;
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    const regions = draft.regions.split(',').map((r) => r.trim().toUpperCase()).filter(Boolean);
    await act('admin_upsert_gift', { p_id: draft.id, p_name: draft.name, p_icon: draft.icon, p_coin_price: Number(draft.price), p_active: draft.active, p_sort: Number(draft.sort) || 0, p_regions: regions.length ? regions : null },
      () => { setDraft(null); reload(); });
    setSaving(false);
  };
  return (
    <ScrollView contentContainerStyle={listStyle} keyboardShouldPersistTaps="handled">
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <Text muted style={{ flexShrink: 1 }}>What viewers can send. Turning a gift off hides it; past gifts stay in history.</Text>
        <Button title="Add gift" size="sm" onPress={() => edit(null)} disabled={offline} />
      </Row>
      {draft && (
        <Editor title={draft.id ? `Edit · ${draft.name}` : 'New gift'} onSave={() => void save()} onCancel={() => setDraft(null)} saving={saving} canSave={canSave}>
          <Field label="Name" value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} placeholder="Crown" />
          <Field label="Short code" value={draft.icon} onChange={(v) => setDraft({ ...draft, icon: v })} placeholder="crown" />
          <Field label={`Price (${U.spend})`} value={draft.price} onChange={(v) => setDraft({ ...draft, price: digits(v) })} numeric placeholder="99" />
          <Field label="Order" value={draft.sort} onChange={(v) => setDraft({ ...draft, sort: digits(v) })} numeric />
          <Field label="Only in regions (empty = everywhere)" value={draft.regions} onChange={(v) => setDraft({ ...draft, regions: v })} placeholder="PK, BD" />
          <View style={{ flexBasis: '100%' }}><OnSwitch value={draft.active} onChange={(v) => setDraft({ ...draft, active: v })} label="Available to send" /></View>
        </Editor>
      )}
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: (d) => d.length === 0, empty: { title: 'No gifts yet', body: 'Add the first gift.' } })}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          {(data ?? []).map((g) => (
            <AdminCard key={g.id} style={{ flexGrow: 1, flexBasis: 200, maxWidth: 280, gap: 8, opacity: g.active ? 1 : 0.7 }}>
              <Row gap={10}>
                <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: c.surfaceRaised, alignItems: 'center', justifyContent: 'center' }}>
                  <GiftIcon image={g.image} size={34} />
                </View>
                <View style={{ flexShrink: 1 }}>
                  <Text variant="label">{g.name}</Text>
                  <Text variant="caption" color={c.gold}>{fmt(g.coin_price)} {U.spend}</Text>
                </View>
              </Row>
              <Text variant="caption" muted>Sent {fmt(g.sent_30d)} in 30 days{g.regions?.length ? ` · ${g.regions.join(', ')} only` : ''}</Text>
              <Row gap={8}>
                <StatusPill label={g.active ? 'On' : 'Off'} tone={g.active ? 'good' : 'muted'} />
                <Button title="Edit" size="sm" variant="secondary" onPress={() => edit(g)} />
              </Row>
            </AdminCard>
          ))}
        </View>
      </StateView>
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------------- Frames

type Frame = { id: string; name: string; style: { colors?: string[]; glow?: string; icon?: string | null }; coin_price: number; duration_days: number | null; active: boolean; sort: number; owners: number };
type FrameDraft = { isNew: boolean; id: string; name: string; colors: string; price: string; days: string; active: boolean; sort: string; style: Frame['style'] };

export function FramesSection() {
  const supabase = useSupabase();
  const offline = useOffline();
  const act = useAct();
  const [draft, setDraft] = useState<FrameDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const { data, error, loading, reload } = useFocusedAsync(() => rpc<Frame[]>(supabase, 'admin_frames'), []);
  const edit = (f: Frame | null) => setDraft(f
    ? { isNew: false, id: f.id, name: f.name, colors: (f.style.colors ?? []).join(', '), price: String(f.coin_price), days: f.duration_days ? String(f.duration_days) : '', active: f.active, sort: String(f.sort), style: f.style }
    : { isNew: true, id: '', name: '', colors: '', price: '', days: '30', active: true, sort: String((data?.length ?? 0) + 1), style: {} });
  const colors = draft ? draft.colors.split(',').map((x) => x.trim()).filter(Boolean) : [];
  const canSave = !!draft && /^[a-z0-9_]{2,40}$/.test(draft.id) && draft.name.trim().length >= 1 && Number(draft.price) > 0 && colors.length > 0 && colors.every((x) => /^#[0-9a-fA-F]{6}$/.test(x));
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    await act('admin_upsert_frame', {
      p_id: draft.id, p_name: draft.name, p_style: { ...draft.style, colors }, p_coin_price: Number(draft.price),
      p_duration_days: draft.days ? Number(draft.days) : null, p_active: draft.active, p_sort: Number(draft.sort) || 0,
    }, () => { setDraft(null); reload(); });
    setSaving(false);
  };
  return (
    <ScrollView contentContainerStyle={listStyle} keyboardShouldPersistTaps="handled">
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <Text muted style={{ flexShrink: 1 }}>Profile frames people buy with {U.spend}. Leave “Lasts” empty for a permanent frame.</Text>
        <Button title="Add frame" size="sm" onPress={() => edit(null)} disabled={offline} />
      </Row>
      {draft && (
        <Editor title={draft.isNew ? 'New frame' : `Edit · ${draft.name}`} onSave={() => void save()} onCancel={() => setDraft(null)} saving={saving} canSave={canSave}>
          {draft.isNew && <Field label="Id (a-z, 0-9, _)" value={draft.id} onChange={(v) => setDraft({ ...draft, id: v.toLowerCase().replace(/[^a-z0-9_]/g, '') })} placeholder="gold_crown" />}
          <Field label="Name" value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} placeholder="Gold crown" />
          <Field label="Colours (hex, comma-separated)" value={draft.colors} onChange={(v) => setDraft({ ...draft, colors: v })} placeholder="#FFC24B, #F5A524" />
          <Field label={`Price (${U.spend})`} value={draft.price} onChange={(v) => setDraft({ ...draft, price: digits(v) })} numeric />
          <Field label="Lasts (days)" value={draft.days} onChange={(v) => setDraft({ ...draft, days: digits(v) })} numeric placeholder="30" />
          <View style={{ flexBasis: '100%' }}><OnSwitch value={draft.active} onChange={(v) => setDraft({ ...draft, active: v })} label="On sale" /></View>
        </Editor>
      )}
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: (d) => d.length === 0, empty: { title: 'No frames yet', body: 'Add the first frame.' } })}>
        <Table
          head={[{ label: 'Frame', flex: 2 }, { label: 'Colours', flex: 2 }, { label: 'Price', flex: 1 }, { label: 'Lasts', flex: 1 }, { label: 'Owners', flex: 1 }, { label: 'Status', flex: 1.1 }, { label: '', flex: 1 }]}
          rows={(data ?? []).map((f) => ({
            key: f.id,
            cells: [
              <Text key="n" variant="label">{f.name}</Text>,
              <Row key="c" gap={4}>{(f.style.colors ?? []).map((col) => <View key={col} style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: col }} />)}</Row>,
              <Text key="p" style={{ fontVariant: ['tabular-nums'] }}>{fmt(f.coin_price)}</Text>,
              <Text key="d">{f.duration_days ? `${f.duration_days} days` : 'Forever'}</Text>,
              <Text key="o" style={{ fontVariant: ['tabular-nums'] }}>{fmt(f.owners)}</Text>,
              <StatusPill key="a" label={f.active ? 'On sale' : 'Off'} tone={f.active ? 'good' : 'muted'} />,
              <Button key="e" title="Edit" size="sm" variant="secondary" onPress={() => edit(f)} />,
            ],
          }))}
        />
      </StateView>
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------------- Word filters

type WordFilter = { term: string; action: 'mask' | 'block' };
const WORD_FILTERS = ['All', 'Block', 'Mask'] as const;

export function WordFiltersSection() {
  const supabase = useSupabase();
  const offline = useOffline();
  const act = useAct();
  const [term, setTerm] = useState('');
  const [filter, setFilter] = useState<(typeof WORD_FILTERS)[number]>('All');
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    const { data, error } = await supabase.from('word_filters').select('term,action').order('term');
    if (error) throw error;
    return (data ?? []) as WordFilter[];
  }, []);
  const shown = (data ?? []).filter((w) => filter === 'All' || w.action === filter.toLowerCase());
  const add = (action: 'mask' | 'block') => void act('admin_set_word_filter', { p_term: term, p_action: action }, () => { setTerm(''); reload(); });
  const ok = term.trim().length >= 2;
  return (
    <ScrollView contentContainerStyle={listStyle} keyboardShouldPersistTaps="handled">
      <Text muted>Mask replaces the word with ***; Block stops the message. Matching ignores capitals.</Text>
      <AdminCard style={{ gap: 10 }}>
        <Input value={term} onChangeText={setTerm} placeholder="Type a word or phrase…" autoCapitalize="none" maxLength={60} accessibilityLabel="Word or phrase" />
        <Row gap={8}>
          <Button title="Mask" size="sm" variant="secondary" disabled={!ok || offline} onPress={() => add('mask')} />
          <Button title="Block" size="sm" variant="softDanger" disabled={!ok || offline} onPress={() => add('block')} />
        </Row>
      </AdminCard>
      <Filters options={WORD_FILTERS} value={filter} onChange={setFilter} />
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: () => shown.length === 0, empty: { title: 'No words here', body: 'Add a word above.' } })}>
        <Table
          head={[{ label: 'Word', flex: 4 }, { label: 'Action', flex: 1.5 }, { label: '', flex: 1.5 }]}
          rows={shown.map((w) => ({
            key: w.term,
            cells: [
              <Text key="t" variant="label" selectable>{w.term}</Text>,
              <StatusPill key="a" label={w.action === 'block' ? 'Block' : 'Mask'} tone={w.action === 'block' ? 'bad' : 'warn'} />,
              <Button key="r" title="Remove" size="sm" variant="secondary" disabled={offline} onPress={() => void act('admin_remove_word_filter', { p_term: w.term }, reload)} />,
            ],
          }))}
        />
      </StateView>
    </ScrollView>
  );
}

// ---------------------------------------------------------------------------------- Audit log

type Audit = { id: number; action: string; actor_kind: 'user' | 'ai' | 'system'; actor_id: string | null; actor_name: string | null; target_type: string | null; target_id: string | null; details: Record<string, unknown>; created_at: string };
const AUDIT_FILTERS = ['All', 'People', 'AI', 'System'] as const;

const auditTone = (a: string) =>
  /ban|ended|suspend|reject|denied|removed|deleted/.test(a) ? 'bad' as const
    : /warning|restriction|dispute|refund/.test(a) ? 'warn' as const
      : /approved|paid|lifted|active/.test(a) ? 'good' as const : 'muted' as const;

export function AuditLogSection() {
  const supabase = useSupabase();
  const offline = useOffline();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<(typeof AUDIT_FILTERS)[number]>('All');
  const [pages, setPages] = useState<Audit[][]>([]);
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    setPages([]);
    return rpc<Audit[]>(supabase, 'admin_audit_log', { p_q: q.trim() || null, p_limit: 100 });
  }, [q]);
  const all = [...(data ?? []), ...pages.flat()];
  const shown = all.filter((a) => filter === 'All' || (filter === 'People' ? a.actor_kind === 'user' : filter === 'AI' ? a.actor_kind === 'ai' : a.actor_kind === 'system'));
  const more = async () => {
    const last = all[all.length - 1];
    if (!last) return;
    const next = await rpc<Audit[]>(supabase, 'admin_audit_log', { p_q: q.trim() || null, p_before: last.id, p_limit: 100 });
    setPages((p) => [...p, next]);
  };
  const summary = (d: Record<string, unknown>) => {
    const r = d.reason ?? d.name ?? d.status ?? d.action;
    return typeof r === 'string' ? r : Object.keys(d).length ? JSON.stringify(d).slice(0, 80) : '';
  };
  return (
    <ScrollView contentContainerStyle={listStyle} keyboardShouldPersistTaps="handled">
      <SearchBox value={q} onChange={setQ} placeholder="Search action (e.g. ban, refund), user id or item id" />
      <Filters options={AUDIT_FILTERS} value={filter} onChange={setFilter} />
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload, isEmpty: () => shown.length === 0, empty: { title: 'Nothing logged', body: 'Admin, AI and system actions appear here.' } })}>
        <Table
          head={[{ label: 'When', flex: 1.4 }, { label: 'Who', flex: 1.6 }, { label: 'Action', flex: 2 }, { label: 'Item', flex: 1.8 }, { label: 'Details', flex: 2.6 }]}
          rows={shown.map((a) => ({
            key: String(a.id),
            cells: [
              <Text key="w" muted>{new Date(a.created_at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text>,
              <Text key="u" numberOfLines={1}>{a.actor_kind === 'ai' ? 'AI' : a.actor_kind === 'system' ? 'System' : a.actor_name ?? a.actor_id ?? '—'}</Text>,
              <StatusPill key="a" label={a.action.replace(/_/g, ' ')} tone={auditTone(a.action)} />,
              <Text key="t" muted selectable numberOfLines={1}>{[a.target_type, a.target_id].filter(Boolean).join(' · ') || '—'}</Text>,
              <Text key="d" variant="caption" muted numberOfLines={2}>{summary(a.details)}</Text>,
            ],
          }))}
        />
        {all.length >= 100 && <Button title="Load older" size="sm" variant="secondary" onPress={() => void more()} />}
      </StateView>
    </ScrollView>
  );
}
