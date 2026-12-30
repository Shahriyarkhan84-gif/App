import Ionicons from '@expo/vector-icons/Ionicons';
import type { ComponentProps, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { errorDetail, friendlyError } from '@/lib/errors';
import { useI18n } from '@/lib/i18n';
import { agoParts } from '@/lib/time';
import { useTheme } from '@/lib/theme';

import { Shimmer } from './Motion';
import { Button, Text } from './ui';

/**
 * Generic content skeleton (owner's pick, 23 Dec 2026, Figma "Login + loading options A-C" →
 * Option 2 "Golden Hour"): an avatar + two header lines, then two full-width body lines, all
 * shimmering. Colours come from the active theme (`c.surfaceRaised`/`c.violetSurface`), so this
 * automatically renders in Golden Hour on the auth flow and in whatever palette is active
 * elsewhere — same as every other themed component, never hardcoded to one look.
 */
function SkeletonCard() {
  const { c, radius } = useTheme();
  const bar = { backgroundColor: c.violetSurface } as const;
  return (
    <View style={{ width: '100%', maxWidth: 320, borderRadius: radius[24], backgroundColor: c.surfaceRaised, padding: 20, gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Shimmer style={[bar, { width: 44, height: 44, borderRadius: radius[24] }]} />
        <View style={{ flex: 1, gap: 8 }}>
          <Shimmer style={[bar, { height: 12, borderRadius: 6 }]} />
          <Shimmer style={[bar, { height: 10, width: '60%', borderRadius: 5 }]} />
        </View>
      </View>
      <Shimmer style={[bar, { height: 14, borderRadius: 7 }]} />
      <Shimmer style={[bar, { height: 14, width: '80%', borderRadius: 7 }]} />
    </View>
  );
}

/**
 * The seven screen states (architecture §09): loading · success · error ·
 * empty · offline · permission · disabled. "success" renders children.
 */
export type ViewState =
  | { kind: 'loading' }
  // `stale`: this screen's background refresh failed or the device is offline, so it fell back
  // to showing the last-known-good `data` instead of blanking — `loadedAt` is when that data
  // last loaded successfully, shown as the "Updated Xm ago" caption (owner's pick, Figma
  // "Stale data" Option A).
  | { kind: 'success'; stale?: boolean; loadedAt?: number }
  | { kind: 'error'; error: unknown; onRetry?: () => void }
  | { kind: 'empty'; title: string; body?: string; action?: { title: string; onPress: () => void }; footer?: ReactNode }
  | { kind: 'offline'; onRetry?: () => void }
  | { kind: 'permission'; title: string; body: string; onGrant: () => void; grantTitle?: string }
  | { kind: 'disabled'; title: string; body?: string };

type IconName = ComponentProps<typeof Ionicons>['name'];

/**
 * Error/empty/offline/permission/disabled message. It scrolls (long text, small phones, large
 * fonts never get cut off) and, when the state can be retried, pull-to-refresh retries it.
 */
function Message({ icon, title, body, children, onRefresh }: { icon: IconName; title: string; body?: string; children?: ReactNode; onRefresh?: () => void }) {
  const { c } = useTheme();
  return (
    <ScrollView
      testID="state-view-scroll"
      style={{ flex: 1 }}
      contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 }}
      refreshControl={onRefresh ? <RefreshControl refreshing={false} onRefresh={onRefresh} tintColor={c.textMuted} /> : undefined}
    >
      <Ionicons name={icon} size={40} color={c.textMuted} />
      <Text variant="h3" style={{ textAlign: 'center' }}>{title}</Text>
      {body && <Text muted style={{ textAlign: 'center' }}>{body}</Text>}
      {children}
    </ScrollView>
  );
}

/**
 * "Updated Xm ago" caption (owner's pick, Figma "Stale data" Option A): muted caption shown only
 * when a background refresh failed/the device went offline and the screen fell back to the last
 * successfully loaded data instead of blanking. Ticks roughly once a minute so it doesn't freeze
 * at "just now" while the screen stays open and offline.
 */
export function StaleBadge({ loadedAt }: { loadedAt: number }) {
  const { t } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const parts = agoParts(loadedAt, new Date(now));
  const text =
    parts.kind === 'now' ? t('state.stale.now')
    : parts.kind === 'ago' ? t('state.stale.ago', { time: parts.time })
    : parts.kind === 'yesterday' ? t('state.stale.yesterday')
    : t('state.stale.date', { date: parts.date });
  return (
    <Text variant="caption" muted style={{ paddingHorizontal: 16, paddingBottom: 4 }} accessibilityLiveRegion="polite">
      {text}
    </Text>
  );
}

export function StateView({ state, children }: { state: ViewState; children?: ReactNode }) {
  const { t } = useI18n();
  switch (state.kind) {
    case 'success':
      return (
        <>
          {state.stale && state.loadedAt && <StaleBadge loadedAt={state.loadedAt} />}
          {children}
        </>
      );
    case 'loading':
      return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }} accessibilityLabel={t('state.loading')}>
          <SkeletonCard />
          <Text variant="caption" muted>{t('state.loading')}</Text>
        </View>
      );
    case 'error':
      return (
        <Message icon="alert-circle-outline" title={t('state.error.title')} body={friendlyError(state.error)} onRefresh={state.onRetry}>
          {state.onRetry && <Button title={t('state.retry')} variant="secondary" onPress={state.onRetry} />}
          {errorDetail(state.error) && (
            <Text variant="caption" muted selectable style={{ textAlign: 'center', opacity: 0.7 }}>{errorDetail(state.error)}</Text>
          )}
        </Message>
      );
    case 'empty':
      return (
        <Message icon="sparkles-outline" title={state.title} body={state.body}>
          {state.action && <Button title={state.action.title} onPress={state.action.onPress} />}
          {state.footer}
        </Message>
      );
    case 'offline':
      return (
        <Message icon="cloud-offline-outline" title={t('state.offline.title')} body={t('state.offline.body')} onRefresh={state.onRetry}>
          {state.onRetry && <Button title={t('state.offline.retry')} variant="secondary" onPress={state.onRetry} />}
        </Message>
      );
    case 'permission':
      return (
        <Message icon="lock-closed-outline" title={state.title} body={state.body}>
          <Button title={state.grantTitle ?? t('state.permission.allow')} onPress={state.onGrant} />
        </Message>
      );
    case 'disabled':
      return <Message icon="pause-circle-outline" title={state.title} body={state.body} />;
  }
}

/** Picks the right state for a data-backed screen. */
export function resolveState<T>(opts: {
  offline: boolean;
  loading: boolean;
  error: Error | null;
  data: T | undefined;
  isEmpty?: (data: T) => boolean;
  empty?: Omit<Extract<ViewState, { kind: 'empty' }>, 'kind'>;
  onRetry: () => void;
  /** From the data hook (e.g. `useAsync`/`useFocusedAsync`'s `loadedAt`): when `data` last loaded
   * successfully. Pass it to show "Updated Xm ago" if this render's background refresh failed or
   * the device is offline while `data` (the last-known-good result) is still shown. */
  loadedAt?: number;
}): ViewState {
  if (opts.data === undefined) {
    if (opts.offline) return { kind: 'offline', onRetry: opts.onRetry };
    if (opts.error) return { kind: 'error', error: opts.error, onRetry: opts.onRetry };
    return { kind: 'loading' };
  }
  if (opts.isEmpty?.(opts.data) && opts.empty) return { kind: 'empty', ...opts.empty };
  if (opts.loadedAt && (opts.offline || opts.error)) return { kind: 'success', stale: true, loadedAt: opts.loadedAt };
  return { kind: 'success' };
}
