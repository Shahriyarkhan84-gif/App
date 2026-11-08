import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';

import { FadeIn } from '@/components/Motion';
import { StateView } from '@/components/StateView';
import { Button, Card, Row, Screen, Text } from '@/components/ui';
import { rpc } from '@/lib/api';
import { brand } from '@/lib/brand';
import { friendlyError } from '@/lib/errors';
import { useAsync, useOffline } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';

type MyAgency = { agency_id: string; name: string } | null;

const WHY = [
  { icon: 'people-outline', text: 'An agency coaches you, helps you grow and promotes your lives.' },
  { icon: 'cash-outline', text: 'Your gift earnings stay yours: the agency is paid by the platform, not from your share.' },
  { icon: 'shield-checkmark-outline', text: 'You join with the 4-digit code your agency gives you. Never pay anyone for a code.' },
] as const;

/** Join an agency: hosts join with the agency's 4-digit code; everyone else starts with the host ID check. */
export default function JoinAgencyScreen() {
  const { c } = useTheme();
  const supabase = useSupabase();
  const offline = useOffline();
  const { profile, host, error, reload } = useProfile();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const mine = useAsync(async () => (host ? await rpc<MyAgency>(supabase, 'my_agency') : null), [host?.host_code, host?.agency_id]);
  // Shows who the code belongs to before joining (rate-limited on the server).
  const preview = useAsync(async () => (code.length === 4 ? await rpc<{ name: string; hosts: number }>(supabase, 'agency_preview', { p_code: code }) : null), [code]);

  if (!profile) {
    return <Screen edges={[]}><StateView state={offline ? { kind: 'offline', onRetry: reload } : error ? { kind: 'error', error, onRetry: reload } : { kind: 'loading' }} /></Screen>;
  }

  const join = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await rpc(supabase, 'join_agency', { p_code: code.trim() });
      setCode('');
      await reload();
      mine.reload();
    } catch (e) {
      setProblem(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const agency = mine.data ?? null;
  const staff = profile.role === 'AGENCY_ADMIN' || profile.role === 'AGENCY_MEMBER';

  return (
    <Screen edges={['bottom']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 32, maxWidth: 640, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
        <FadeIn style={{ borderRadius: 22, overflow: 'hidden' }}>
          <LinearGradient colors={c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 20, gap: 8 }}>
            <Row gap={8}>
              <Ionicons name="business" size={22} color={c.primaryText} />
              <Text variant="h1" color={c.primaryText}>Join an agency</Text>
            </Row>
            <Text color={c.primaryText}>
              {agency ? `You're in ${agency.name}.` : `Agencies on ${brand.name} work with hosts. Join yours with its 4-digit code.`}
            </Text>
          </LinearGradient>
        </FadeIn>

        {staff ? (
          <Card style={{ gap: 10 }}>
            <Text variant="h3">You run an agency</Text>
            <Text muted>Agency owners and staff manage their agency instead of joining one.</Text>
            <Button title="Open my agency" onPress={() => router.replace('/agency')} />
          </Card>
        ) : !host ? (
          // Not a host yet: the agency code is part of the host ID check.
          <Card style={{ gap: 10 }}>
            <Text variant="h3">Step 1 · Become a host</Text>
            <Text muted>{"To join an agency you first verify your ID as a host. You'll enter your agency's 4-digit code during the check, and you join that agency when you're approved."}</Text>
            <Button title="Start with my agency code" onPress={() => router.push('/hosting')} disabled={offline} />
          </Card>
        ) : mine.loading && !mine.data ? (
          <StateView state={{ kind: 'loading' }} />
        ) : agency ? (
          <Card style={{ gap: 10 }}>
            <Row gap={10}>
              <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: `${c.success}22` }}>
                <Ionicons name="checkmark-circle" size={26} color={c.success} />
              </View>
              <View style={{ flex: 1 }}>
                <Text variant="h3">{agency.name}</Text>
                <Text muted>Your agency</Text>
              </View>
            </Row>
            <Text variant="caption" muted>To move to a different agency, contact support.</Text>
            <Button title="Contact support" variant="secondary" onPress={() => router.push('/support')} icon={<Ionicons name="chatbubble-ellipses-outline" size={18} color={c.text} />} />
          </Card>
        ) : (
          <Card style={{ gap: 14 }}>
            <Row gap={12}>
              <LinearGradient colors={['#2563EB', '#338CFF', '#1AD1EB']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="people" size={22} color="#FFFFFF" />
              </LinearGradient>
              <View style={{ flex: 1 }}>
                <Text variant="h3">Enter your agency code</Text>
                <Text variant="bodySmall" muted>Ask your agency for its 4-digit code.</Text>
              </View>
            </Row>
            <CodeBoxes value={code} error={!!problem} onChange={(t) => { setCode(t); setProblem(null); }} />
            {preview.data && code.length === 4 && (
              <Row gap={12} style={{ padding: 12, borderRadius: 16, borderWidth: 1, borderColor: `${c.success}80`, backgroundColor: c.glassFill }}>
                <LinearGradient colors={['#0EA5E9', '#2DD4BF']} style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' }}>
                  <Text variant="label" color="#FFFFFF">{initials(preview.data.name)}</Text>
                </LinearGradient>
                <View style={{ flex: 1 }}>
                  <Text variant="label">{preview.data.name}</Text>
                  <Text variant="caption" muted>{preview.data.hosts} {preview.data.hosts === 1 ? 'host' : 'hosts'}</Text>
                </View>
                <Text variant="caption" color={c.success} style={{ fontWeight: '700' }}>Found</Text>
              </Row>
            )}
            {!!(problem ?? (code.length === 4 && preview.error ? friendlyError(preview.error) : null)) && (
              <Text variant="bodySmall" color={c.danger}>{problem ?? friendlyError(preview.error)}</Text>
            )}
            <Button title={preview.data && code.length === 4 ? `Join ${preview.data.name}` : 'Join agency'} onPress={() => void join()} loading={busy}
              disabled={offline || code.length !== 4 || !preview.data}
              icon={<Ionicons name="people-outline" size={18} color={c.primaryText} />} />
            {offline && <Text variant="caption" muted>You need a connection to join.</Text>}
          </Card>
        )}

        <Card style={{ gap: 12 }}>
          <Text variant="h3">Why join an agency</Text>
          {WHY.map((w) => (
            <Row key={w.text} gap={10} style={{ alignItems: 'flex-start' }}>
              <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c.goldSurface, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={w.icon} size={16} color={c.gold} />
              </View>
              <Text style={{ flex: 1, paddingTop: 6 }}>{w.text}</Text>
            </Row>
          ))}
        </Card>
      </ScrollView>
    </Screen>
  );
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
}

/** Four code boxes over one hidden number field (works with paste and the system keyboard). */
function CodeBoxes({ value, onChange, error }: { value: string; onChange: (v: string) => void; error: boolean }) {
  const { c } = useTheme();
  const [input, setInput] = useState<TextInput | null>(null);
  const [focused, setFocused] = useState(false);
  return (
    <Pressable onPress={() => input?.focus()} accessibilityRole="none" style={{ flexDirection: 'row', gap: 12, justifyContent: 'center' }}>
      {[0, 1, 2, 3].map((i) => {
        const active = focused && i === Math.min(value.length, 3);
        return (
          <View key={i} style={{
            width: 64, height: 72, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: c.glassFill,
            borderWidth: error || active ? 2 : 1, borderColor: error ? c.danger : active ? '#338CFF' : c.glassEdge,
          }}>
            <Text variant="display" style={{ fontSize: 28, lineHeight: 34 }}>{value[i] ?? (active ? '|' : '')}</Text>
          </View>
        );
      })}
      <TextInput
        ref={setInput}
        value={value}
        onChangeText={(t) => onChange(t.replace(/\D/g, '').slice(0, 4))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="number-pad"
        maxLength={4}
        autoFocus
        caretHidden
        accessibilityLabel="Agency code"
        style={{ position: 'absolute', width: '100%', height: '100%', opacity: 0.011 }}
      />
    </Pressable>
  );
}
