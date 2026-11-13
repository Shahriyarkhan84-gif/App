import { useLocalSearchParams } from 'expo-router';

import { LevelPage } from '@/components/LevelPage';

/** Level (Me → Level): Wealth Level and Host Level in one page, switched by the header tabs. */
export default function LevelIndex() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <LevelPage kind={tab === 'host' ? 'host' : 'wealth'} switchable />;
}
