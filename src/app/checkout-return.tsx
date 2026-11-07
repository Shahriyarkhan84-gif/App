import { useLocalSearchParams } from 'expo-router';

import { ReturnBounce } from '@/components/ReturnBounce';

/** Stripe redirects here after coin checkout (back to the Wallet) or VIP (back to VIP). */
export default function CheckoutReturn() {
  const { status } = useLocalSearchParams<{ status?: string }>();
  return <ReturnBounce fallback={status === 'svip' ? '/svip' : '/wallet'} />;
}
