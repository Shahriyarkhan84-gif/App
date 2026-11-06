import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { Alert } from '@/lib/alert';

import { FadeIn } from '@/components/Motion';
import { resolveState, StateView } from '@/components/StateView';
import { Button, Card, Input, Row, Screen, Text } from '@/components/ui';
import { rpc } from '@/lib/api';
import { friendlyError } from '@/lib/errors';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';

type AgencyRequest = {
  id: string; name: string; whatsapp: string; city: string; status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  reason: string | null; created_at: string;
};

const AURORA = ['#6B52FF', '#338CFF', '#1AD1EB'] as const;
const STEPS = [
  { title: 'Tell us about it', body: 'Name, WhatsApp, city' },
  { title: 'We review', body: 'Usually within 24 hours' },
  { title: 'Get your code', body: 'Share it and recruit hosts' },
];

/** Create an agency (Figma "Agency · Agency owner"): verified adults apply; the owner approves in Admin. */
export default function CreateAgencyScreen() {
  const { c } = useTheme();
  const supabase = useSupabase();
  const offline = useOffline();
  const { profile, error: profileError, reload: reloadProfile } = useProfile();
  const [name, setName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [city, setCity] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const last = useFocusedAsync(async () => {
    const { data, error } = await supabase.from('agency_requests').select('id,name,whatsapp,city,status,reason,created_at')
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    return { request: (data ?? null) as AgencyRequest | null };
  }, [profile?.id]);

  if (!profile) {
    return <Screen edges={[]}><StateView state={offline ? { kind: 'offline', onRetry: reloadProfile } : profileError ? { kind: 'error', error: profileError, onRetry: reloadProfile } : { kind: 'loading' }} /></Screen>;
  }
  if (profile.age_check === 'minor') {
    return <Screen edges={[]}><StateView state={{ kind: 'disabled', title: 'Agencies are 18+', body: 'You need to be 18 or older to run an agency.' }} /></Screen>;
  }

  const staff = profile.role === 'AGENCY_ADMIN' || profile.role === 'AGENCY_MEMBER';
  const verified = !!profile.verified_at;
  const adult = profile.age_check === 'adult';
  const request = last.data?.request ?? null;
  const pending = request?.status === 'pending';
  const digits = whatsapp.replace(/\D/g, '');
  const ready = name.trim().length >= 2 && digits.length >= 10 && digits.length <= 15 && city.trim().length >= 2 && verified && adult;

  const send = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await rpc(supabase, 'request_agency', { p_name: name.trim(), p_whatsapp: whatsapp, p_city: city.trim() });
      last.reload();
    } catch (e) {
      setProblem(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => Alert.alert('Cancel request?', 'You can apply again later.', [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Cancel request', style: 'destructive', onPress: async () => {
      try { await rpc(supabase, 'cancel_agency_request'); last.reload(); } catch (e) { Alert.alert('Could not cancel', friendlyError(e)); }
    } },
  ]);

  return (
    <Screen edges={['bottom']}>
      <StateView state={resolveState({ offline, loading: last.loading, error: last.error, data: last.data, onRetry: last.reload })}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 32, maxWidth: 640, width: '100%', alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
          {staff ? (
            <Card style={{ gap: 10 }}>
              <Text variant="h3">You run an agency</Text>
              <Text muted>Manage your hosts, code and earnings in your agency.</Text>
              <Button title="Open my agency" icon={<Ionicons name="business-outline" size={18} color={c.primaryText} />} onPress={() => router.replace('/agency')} />
            </Card>
          ) : pending && request ? (
            <>
              <FadeIn>
                <Card style={{ alignItems: 'center', gap: 10, paddingVertical: 22 }}>
                  <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: `${c.gold}2E`, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="hourglass-outline" size={34} color={c.gold} />
                  </View>
                  <Text variant="h2">{request.name}</Text>
                  <View style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: `${c.gold}29` }}>
                    <Text variant="caption" color={c.gold} style={{ fontWeight: '700' }}>In review</Text>
                  </View>
                  <Text muted style={{ textAlign: 'center' }}>{"We're checking your request. You'll get a notification when it's approved."}</Text>
                </Card>
              </FadeIn>
              <Card style={{ gap: 12 }}>
                <Detail label="Sent" value={new Date(request.created_at).toLocaleDateString()} />
                <Detail label="WhatsApp" value={request.whatsapp} />
                <Detail label="City" value={request.city} />
              </Card>
              <Button title="Cancel request" variant="softDanger" onPress={cancel} disabled={offline}
                icon={<Ionicons name="close" size={18} color={c.danger} />} />
            </>
          ) : (
            <>
              <FadeIn style={{ gap: 4 }}>
                <Text variant="h1">Start your agency in 3 steps</Text>
                <Text muted>Free · reviewed in about 24 hours</Text>
              </FadeIn>

              {request?.status === 'rejected' && (
                <Card style={{ gap: 6, borderColor: `${c.danger}73`, borderWidth: 1 }}>
                  <Text variant="label" color={c.danger}>{request.name} was not approved</Text>
                  {!!request.reason && <Text variant="bodySmall" muted>{request.reason}</Text>}
                  <Text variant="caption" muted>You can fix it and apply again.</Text>
                </Card>
              )}

              <Card style={{ gap: 0 }}>
                {STEPS.map((s, i) => (
                  <Row key={s.title} gap={14} style={{ alignItems: 'flex-start' }}>
                    <View style={{ alignItems: 'center' }}>
                      {i === 0 ? (
                        <LinearGradient colors={AURORA} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' }}>
                          <Text variant="label" color="#FFFFFF">1</Text>
                        </LinearGradient>
                      ) : (
                        <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: c.glassFill, borderWidth: 1, borderColor: c.glassEdge }}>
                          <Text variant="label" muted>{i + 1}</Text>
                        </View>
                      )}
                      {i < STEPS.length - 1 && <View style={{ width: 2, height: 22, backgroundColor: i === 0 ? '#338CFF' : c.divider }} />}
                    </View>
                    <View style={{ flex: 1, paddingTop: 4, gap: 2 }}>
                      <Text variant="label" style={{ opacity: i === 0 ? 1 : 0.6 }}>{s.title}</Text>
                      <Text variant="caption" muted>{s.body}</Text>
                    </View>
                  </Row>
                ))}
              </Card>

              <Card style={{ gap: 12, borderColor: '#338CFF66', borderWidth: 1 }}>
                <Input label="Agency name" value={name} onChangeText={(t) => { setName(t); setProblem(null); }} placeholder="e.g. Star Agency" maxLength={80} />
                <Row gap={10} style={{ alignItems: 'flex-start' }}>
                  <View style={{ flex: 1 }}>
                    <Input label="WhatsApp" value={whatsapp} onChangeText={(t) => { setWhatsapp(t.replace(/[^\d+ ]/g, '').slice(0, 18)); setProblem(null); }}
                      keyboardType="phone-pad" placeholder="0300 1234567" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Input label="City" value={city} onChangeText={(t) => { setCity(t); setProblem(null); }} placeholder="Lahore" maxLength={60} />
                  </View>
                </Row>
                <Row gap={6} style={{ flexWrap: 'wrap' }}>
                  <Check ok={verified} label="Hosting verified" />
                  <Check ok={adult} label="18+" />
                </Row>
                {!!problem && <Text variant="bodySmall" color={c.danger}>{problem}</Text>}
              </Card>

              {!verified ? (
                <>
                  <Button title="Verify my ID first" onPress={() => router.push('/hosting')} disabled={offline}
                    icon={<Ionicons name="shield-checkmark-outline" size={18} color={c.primaryText} />} />
                  <Text variant="caption" muted style={{ textAlign: 'center' }}>Payouts go to the agency owner, so we check your ID with the host check first.</Text>
                </>
              ) : (
                <Button title="Send for review" onPress={() => void send()} loading={busy} disabled={offline || !ready}
                  icon={<Ionicons name="arrow-forward" size={18} color={c.primaryText} />} />
              )}
              {!adult && verified && <Text variant="caption" muted style={{ textAlign: 'center' }}>Add your birth date in your profile first. Agencies are 18+.</Text>}
            </>
          )}
        </ScrollView>
      </StateView>
    </Screen>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Text muted>{label}</Text>
      <Text variant="label">{value}</Text>
    </Row>
  );
}

function Check({ ok, label }: { ok: boolean; label: string }) {
  const { c } = useTheme();
  const color = ok ? c.success : c.textMuted;
  return (
    <Row gap={6} style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: `${color}29` }}>
      <Ionicons name={ok ? 'checkmark-circle' : 'ellipse-outline'} size={13} color={color} />
      <Text variant="caption" color={color} style={{ fontWeight: '700' }}>{label}</Text>
    </Row>
  );
}
