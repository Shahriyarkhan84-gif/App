import { EarningsFlow } from '@/components/EarningsFlow';
import { Screen } from '@/components/ui';

/** /earnings on its own (links from notifications, the host dashboard and the agency center). */
export default function EarningsScreen() {
  return <Screen edges={[]}><EarningsFlow /></Screen>;
}
