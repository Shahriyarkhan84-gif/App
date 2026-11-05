import { router } from 'expo-router';
import { FlatList, Pressable, View } from 'react-native';

import { resolveState, StateView } from '@/components/StateView';
import { Avatar, Row, Screen, Text } from '@/components/ui';
import { rpc } from '@/lib/api';
import { useFocusedAsync, useOffline } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { useTheme } from '@/lib/theme';
import { visitDay } from '@/lib/visitors';
import { displayName } from '@/lib/types';

type Visitor = { viewer_id: string; display_name: string | null; username: string | null; avatar_url: string | null; user_number: number; last_visit: string; visits: number };

/** Me / your profile → Visitors: who opened your profile, newest first (only you can see this). */
export default function VisitorsScreen() {
  const supabase = useSupabase();
  const { c } = useTheme();
  const offline = useOffline();
  const { data, error, loading, reload } = useFocusedAsync(() => rpc<Visitor[]>(supabase, 'my_profile_visitors', { p_limit: 200 }), [], 'visitors');

  return (
    <Screen edges={['bottom']}>
      <StateView state={resolveState({
        offline, loading, error, data, onRetry: reload, isEmpty: (d) => d.length === 0,
        empty: { title: 'No visitors yet', body: 'When someone opens your profile, they show up here. Only you can see this list.' },
      })}>
        <FlatList
          data={data ?? []}
          keyExtractor={(v) => v.viewer_id}
          contentContainerStyle={{ padding: 16, paddingBottom: 24, maxWidth: 640, width: '100%', alignSelf: 'center' }}
          ListHeaderComponent={<Text variant="caption" muted style={{ marginBottom: 8 }}>Only you can see who visited your profile.</Text>}
          ItemSeparatorComponent={() => <View style={{ height: 1, backgroundColor: c.divider, marginLeft: 60 }} />}
          renderItem={({ item: v }) => (
            <Pressable onPress={() => router.push({ pathname: '/user/[id]', params: { id: v.viewer_id } })} accessibilityRole="button"
              accessibilityLabel={`${displayName(v)}, visited ${visitDay(v.last_visit)}`}>
              <Row gap={12} style={{ paddingVertical: 10 }}>
                <Avatar uri={v.avatar_url} name={displayName(v)} size={48} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontWeight: '600' }} numberOfLines={1}>{displayName(v)}</Text>
                  <Text variant="caption" muted>ID {v.user_number}{v.visits > 1 ? ` · ${v.visits} visits` : ''}</Text>
                </View>
                <Text variant="caption" muted>{visitDay(v.last_visit)}</Text>
              </Row>
            </Pressable>
          )}
        />
      </StateView>
    </Screen>
  );
}
