import { lazy, Suspense, type ComponentProps } from 'react';
import { View } from 'react-native';

import { useReduceMotion } from './Motion';

type LottieViewType = typeof import('lottie-react-native').default;
// Loaded on demand: lottie-react-native only downloads the first time a live room actually shows
// an animated gift, not when the app starts (same pattern as LiveLazy for LiveKit).
const Lazy = lazy(async () => ({ default: (await import('lottie-react-native')).default }));

/**
 * One gift's animated clip (owner, 19 Dec 2026). Freezes on its first frame under Reduce Motion
 * instead of looping, same as the rest of the app's motion.
 */
export function GiftLottie({ source, size }: { source: ComponentProps<LottieViewType>['source']; size: number }) {
  const reduce = useReduceMotion();
  return (
    <Suspense fallback={<View style={{ width: size, height: size }} />}>
      <Lazy source={source} autoPlay={!reduce} loop={!reduce} style={{ width: size, height: size }} />
    </Suspense>
  );
}
