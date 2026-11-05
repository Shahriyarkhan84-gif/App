import { VisitorsList } from '@/components/VisitorsList';
import { Screen } from '@/components/ui';

/** Me → Visitors: who visited your profile (only you can see it). The list itself is shared with the profile's Visitors sheet. */
export default function VisitorsScreen() {
  return (
    <Screen edges={['bottom']}>
      <VisitorsList />
    </Screen>
  );
}
