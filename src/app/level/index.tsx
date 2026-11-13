import { Redirect, useLocalSearchParams } from 'expo-router';

/** /level opens the Wealth level page (or the Host level page with ?tab=host). */
export default function LevelIndex() {
  const { tab } = useLocalSearchParams<{ tab?: string }>();
  return <Redirect href={tab === 'host' ? '/level/host' : '/level/wealth'} />;
}
