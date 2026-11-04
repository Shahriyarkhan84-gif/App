import { useMemo, useState } from 'react';
import { FlatList, View } from 'react-native';

import { Input, Screen, Text } from '@/components/ui';
import { brand } from '@/lib/brand';
import licences from '@/lib/licences.json';
import { useTheme } from '@/lib/theme';

type Licence = { name: string; version: string; licence: string };
const ALL = licences as Licence[];

/** Settings → About → Open-source licences: every package the app ships (scripts/licences.mjs). */
export default function LicencesScreen() {
  const { c } = useTheme();
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? ALL.filter((l) => l.name.toLowerCase().includes(s) || l.licence.toLowerCase().includes(s)) : ALL;
  }, [q]);

  return (
    <Screen edges={['bottom']}>
      <FlatList
        data={shown}
        keyExtractor={(l) => `${l.name}@${l.version}`}
        initialNumToRender={30}
        contentContainerStyle={{ padding: 16, paddingBottom: 32, maxWidth: 720, width: '100%', alignSelf: 'center' }}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 8 }}>
            <Text muted>
              {brand.name} is built with {ALL.length} open-source packages. Thank you to everyone who makes them. Each keeps its own licence and copyright, shown below.
            </Text>
            <Input value={q} onChangeText={setQ} placeholder="Search packages or licences" accessibilityLabel="Search packages" autoCapitalize="none" />
          </View>
        }
        ListEmptyComponent={<Text muted style={{ textAlign: 'center', marginTop: 24 }}>No package matches “{q}”.</Text>}
        renderItem={({ item }) => (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: c.divider }}>
            <View style={{ flex: 1 }}>
              <Text variant="label" numberOfLines={1}>{item.name}</Text>
              <Text variant="caption" muted>{item.version}</Text>
            </View>
            <Text variant="caption" muted style={{ maxWidth: '45%', textAlign: 'right' }}>{item.licence}</Text>
          </View>
        )}
      />
    </Screen>
  );
}
