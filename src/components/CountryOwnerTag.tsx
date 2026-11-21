import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Text, View } from 'react-native';

import { countryName } from '@/lib/country';
import { useAsync } from '@/lib/hooks';
import { useSupabase } from '@/lib/supabase';
import { fonts } from '@/lib/theme';

/**
 * Country owner tag (owner's pick C2 "Navy crown" in colour M9 "each country its own colour",
 * 21 Nov 2026): a round flag, a gold crown and "PK Owner" on the country's colour with a gold edge.
 * The country is the agency's, set by the platform owner (agencies.country), never by the agency owner.
 */
const FLAGS: Record<string, number> = {
  PK: require('../../assets/flags/pk.png'),
  IN: require('../../assets/flags/in.png'),
  BD: require('../../assets/flags/bd.png'),
  NG: require('../../assets/flags/ng.png'),
};
const COLOURS: Record<string, readonly [string, string]> = {
  PK: ['#064E3B', '#047857'],
  IN: ['#C2410C', '#F59E0B'],
  BD: ['#7F1D1D', '#B91C1C'],
  NG: ['#0F766E', '#14B8A6'],
};
const CROWN = require('../../assets/flags/crown.png');
const NAVY = ['#0B1E4A', '#1E3A8A'] as const;
const GOLD = '#FBBF24';

export function CountryOwnerBadge({ country, small }: { country: string; small?: boolean }) {
  const cc = country.toUpperCase();
  const flag = FLAGS[cc];
  const size = small ? 14 : 16;
  return (
    <LinearGradient colors={COLOURS[cc] ?? NAVY} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
      accessible accessibilityLabel={`${countryName(cc) || cc} agency owner`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingLeft: 2, paddingRight: small ? 6 : 8, paddingVertical: 1.5, borderRadius: 11, borderWidth: 1, borderColor: GOLD }}>
      {flag ? (
        <Image source={flag} style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 1, borderColor: '#FFFFFF' }} contentFit="cover" accessible={false} />
      ) : (
        <Ionicons name="globe-outline" size={size} color="#FFFFFF" />
      )}
      <Image source={CROWN} style={{ width: small ? 10 : 12, height: small ? 10 : 12 }} accessible={false} />
      <Text style={{ fontFamily: fonts.bold, fontSize: small ? 10 : 11, color: '#FFFFFF' }}>{cc} Owner</Text>
    </LinearGradient>
  );
}

/** The owner tag for any user: the country tag when their agency has a country, otherwise `fallback`. */
export function CountryOwnerTag({ userId, small, fallback }: { userId: string; small?: boolean; fallback: ReactNode }) {
  const supabase = useSupabase();
  const { data } = useAsync(async () => {
    const { data, error } = await supabase.rpc('agency_owner_country', { p_user: userId });
    if (error) return null; // an older server without the function shows the plain tag
    return (data as string | null) ?? null;
  }, [userId], `owner-country:${userId}`);
  if (!data) return fallback ? <View>{fallback}</View> : null;
  return <CountryOwnerBadge country={data} small={small} />;
}
