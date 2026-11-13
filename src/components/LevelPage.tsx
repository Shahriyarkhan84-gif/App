import { ScrollView } from 'react-native';

import { LevelDetail } from '@/components/LevelDetail';
import { resolveState, StateView } from '@/components/StateView';
import { Screen } from '@/components/ui';
import { useOffline } from '@/lib/hooks';
import { useMyLevels } from '@/lib/useMyLevels';

/** Full page for one level (Wealth or Host). */
export function LevelPage({ kind }: { kind: 'wealth' | 'host' }) {
  const offline = useOffline();
  const { data, error, loading, reload } = useMyLevels();
  return (
    <Screen edges={['bottom']}>
      <StateView state={resolveState({ offline, loading, error, data, onRetry: reload })}>
        {data && (
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            <LevelDetail kind={kind} level={data[kind]} />
          </ScrollView>
        )}
      </StateView>
    </Screen>
  );
}
