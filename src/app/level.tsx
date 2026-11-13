import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { LevelDetail } from '@/components/LevelDetail';
import { resolveState, StateView } from '@/components/StateView';
import { Screen, Segmented } from '@/components/ui';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import type { MyLevels } from '@/lib/levels';
import { useProfile } from '@/lib/profile';
import { useSupabase } from '@/lib/supabase';

type Kind = 'wealth' | 'host';

/** Level: your Wealth level (diamonds spent on gifts) and Host level (beans received), one tab each. */
export default function LevelScreen() {
  const supabase = useSupabase();
  const { profile } = useProfile();
  const offline = useOffline();
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Kind>(params.tab === 'host' ? 'host' : 'wealth');
  const { data, error, loading, reload } = useFocusedAsync(async () => {
    if (!profile) return null;
    const r = await supabase.rpc('my_levels');
    if (r.error) throw r.error;
    return r.data as MyLevels;
  }, [profile?.id], profile ? `me-levels:${profile.id}` : undefined);

  return (
    <Screen edges={['bottom']}>
      <View style={{ padding: 16, paddingBottom: 8 }}>
        <Segmented
          options={[
            { id: 'wealth' as const, label: `Lv.${data?.wealth.level ?? 1} Wealth` },
            { id: 'host' as const, label: `Lv.${data?.host.level ?? 1} Host` },
          ]}
          value={tab}
          onChange={setTab}
        />
      </View>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            <LevelDetail kind={tab} level={data[tab]} />
          </ScrollView>
        )}
      </StateView>
    </Screen>
  );
}
