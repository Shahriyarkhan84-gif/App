import { useLocalSearchParams } from 'expo-router';

import { ReturnBounce } from '@/components/ReturnBounce';

/** Stripe redirects here after coin checkout (back to the Wallet) or SVIP (back to SVIP). */
export default function CheckoutReturn() {
  const { status } = useLocalSearchParams<{ status?: string }>();
  return <ReturnBounce fallback={status === 'svip' ? '/svip' : '/wallet'} />;
}
