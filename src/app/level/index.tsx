import { ScrollView } from 'react-native';

import { LevelSection } from '@/components/LevelSection';
import { resolveState, StateView } from '@/components/StateView';
import { Screen } from '@/components/ui';
import { useOffline } from '@/lib/hooks';
import { useMyLevels } from '@/lib/useMyLevels';

/** Level: two sections, Wealth level (diamonds spent) and Host level (diamonds received). */
export default function LevelScreen() {
  const offline = useOffline();
  const { data, error, loading, reload } = useMyLevels();
  return (
    <Screen edges={['bottom']}>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <ScrollView contentContainerStyle={{ padding: 16, gap: 28, paddingBottom: 40 }}>
            <LevelSection kind="wealth" level={data.wealth} />
            <LevelSection kind="host" level={data.host} />
          </ScrollView>
        )}
      </StateView>
    </Screen>
  );
}
