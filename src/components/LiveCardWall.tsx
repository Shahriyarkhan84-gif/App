import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import { Text } from './ui';

// Made-up people (AI pictures from our Figma file, 5 Nov 2026), small JPEGs bundled with the app so the
// loading and sign-in pages never wait on the network. Not real users.
const CARDS = [
  { photo: require('../../assets/launch/singer.jpg'), title: 'Singing night', name: 'Ayesha', viewers: '12.4K' },
  { photo: require('../../assets/launch/talk.jpg'), title: 'Chai & chat', name: 'Zara', viewers: '8.1K' },
  { photo: require('../../assets/launch/guitar.jpg'), title: 'Guitar live', name: 'Hamza', viewers: '5.6K' },
  { photo: require('../../assets/launch/cooking.jpg'), title: 'Cooking live', name: 'Sana', viewers: '3.2K' },
  { photo: require('../../assets/launch/gamer.jpg'), title: 'Gaming', name: 'Ali', viewers: '2.1K' },
  { photo: require('../../assets/launch/friends.jpg'), title: 'Friends', name: 'Mehak', viewers: '1.4K' },
  { photo: require('../../assets/launch/painting.jpg'), title: 'Painting', name: 'Hira', viewers: '980' },
  { photo: require('../../assets/launch/chai.jpg'), title: 'Late chai', name: 'Usman', viewers: '640' },
];

export const WALL_BG = '#020617';

/**
 * Two staggered columns of live-room cards (photo, LIVE, viewers, title, host) behind the loading and
 * sign-in pages, under a dark veil so the logo and the form stay readable (owner's pick D4, 20 Nov 2026,
 * Figma "Loading + login + sign up — 3 options" → D4).
 */
export function LiveCardWall({ veil = 'form' }: { veil?: 'form' | 'loading' }) {
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: WALL_BG, overflow: 'hidden' }]} pointerEvents="none" accessible={false}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 14, paddingTop: 48, justifyContent: 'center' }}>
        {[0, 1].map((col) => (
          <View key={col} style={{ flex: 1, maxWidth: 220, gap: 12, marginTop: col ? 40 : 0 }}>
            {CARDS.filter((_, i) => i % 2 === col).map((card) => <LiveCard key={card.title} {...card} />)}
          </View>
        ))}
      </View>
      <LinearGradient
        colors={veil === 'loading'
          ? ['rgba(2,6,23,0.8)', 'rgba(2,6,23,0.93)', 'rgba(2,6,23,0.8)']
          : ['rgba(2,6,23,0.75)', 'rgba(2,6,23,0.88)', 'rgba(2,6,23,0.85)', 'rgba(2,6,23,0.7)']}
        locations={veil === 'loading' ? [0, 0.5, 1] : [0, 0.18, 0.5, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

function LiveCard({ photo, title, name, viewers }: (typeof CARDS)[number]) {
  return (
    <View style={{ aspectRatio: 0.75, borderRadius: 18, overflow: 'hidden', backgroundColor: '#111827' }}>
      <Image source={photo} style={StyleSheet.absoluteFill} contentFit="cover" />
      <LinearGradient colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.75)']} locations={[0.45, 1]} style={StyleSheet.absoluteFill} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: '#EF4444' }}>
          <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: '#fff' }} />
          <Text color="#fff" style={{ fontSize: 10, lineHeight: 14, fontWeight: '700' }}>LIVE</Text>
        </View>
        <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.45)' }}>
          <Text color="#fff" style={{ fontSize: 10, lineHeight: 14, fontWeight: '700' }}>{viewers}</Text>
        </View>
      </View>
      <View style={{ position: 'absolute', left: 10, right: 10, bottom: 10 }}>
        <Text color="#fff" numberOfLines={1} style={{ fontSize: 14, fontWeight: '700' }}>{title}</Text>
        <Text color="#E2E8F0" numberOfLines={1} style={{ fontSize: 12 }}>{name}</Text>
      </View>
    </View>
  );
}
