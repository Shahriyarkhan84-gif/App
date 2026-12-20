import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import type { AlertButton } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { Text } from '@/components/ui';
import { onConfirm, type ConfirmRequest } from '@/lib/confirm';
import { useTheme } from '@/lib/theme';

/**
 * Cross-platform in-app replacement for the bare OS confirm box (owner, 20 Dec 2026: "Sign out /
 * Cancel / OK" didn't match the app on either web or native). Mounted once in the root layout,
 * next to <NoticeHost/>. Requests queue one at a time; alert.ts and alert.web.ts both call
 * requestConfirm for confirmAction(), so iOS/Android/web all render this same dialog.
 */
export function ConfirmHost() {
  const [queue, setQueue] = useState<ConfirmRequest[]>([]);
  useEffect(() => onConfirm((request) => setQueue((q) => [...q, request])), []);
  const current = queue[0];
  const close = () => setQueue((q) => q.slice(1));

  if (!current) return null;
  return <ConfirmDialog key={current.id} request={current} onClose={close} />;
}

function ConfirmDialog({ request, onClose }: { request: ConfirmRequest; onClose: () => void }) {
  const { c } = useTheme();
  const settled = useRef(false);
  const press = (button: AlertButton) => {
    if (settled.current) return;
    settled.current = true;
    onClose();
    button.onPress?.();
  };
  const cancel = request.buttons.find((b) => b.style === 'cancel');
  const actions = request.buttons.filter((b) => b.style !== 'cancel');
  const stacked = actions.length > 1;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => (cancel ? press(cancel) : onClose())}>
      <Pressable
        style={{ flex: 1, backgroundColor: 'rgba(2,6,23,0.45)', alignItems: 'center', justifyContent: 'center', padding: 20 }}
        onPress={() => (cancel ? press(cancel) : onClose())}
        accessibilityLabel="Close"
      >
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={{ backgroundColor: c.surfaceRaised, borderRadius: 20, borderWidth: 1, borderColor: c.glassEdge, padding: 20, gap: 14, width: '100%', maxWidth: 400,
            shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 12 }}
        >
          {request.icon && <IconTile icon={request.icon} />}

          <View style={{ gap: 4, alignItems: request.icon ? 'center' : undefined }}>
            <Text variant="h3" color={c.text} style={request.icon ? { textAlign: 'center' } : undefined}>{request.title}</Text>
            {!!request.message && <Text variant="bodySmall" color={c.textMuted} style={request.icon ? { textAlign: 'center' } : undefined}>{request.message}</Text>}
          </View>

          {stacked ? (
            <View style={{ gap: 8 }}>
              {actions.map((b, i) => (
                <ActionButton key={i} button={b} onPress={() => press(b)} fill />
              ))}
              {cancel && <ActionButton button={cancel} onPress={() => press(cancel)} />}
            </View>
          ) : (
            <View style={{ flexDirection: 'row', gap: 10, justifyContent: request.icon ? 'center' : 'flex-end' }}>
              {cancel && <ActionButton button={cancel} onPress={() => press(cancel)} grow={!!request.icon} />}
              {actions.map((b, i) => (
                <ActionButton key={i} button={b} onPress={() => press(b)} fill grow={!!request.icon} />
              ))}
            </View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function ActionButton({ button, onPress, fill, grow }: { button: AlertButton; onPress: () => void; fill?: boolean; grow?: boolean }) {
  const { c } = useTheme();
  const isDestructive = button.style === 'destructive';
  const isCancel = button.style === 'cancel';
  const background = fill ? (isDestructive ? c.danger : c.primary) : grow ? c.border : 'transparent';
  const textColor = fill ? '#fff' : isCancel ? c.textMuted : c.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({
        flex: grow ? 1 : undefined,
        paddingVertical: 14,
        paddingHorizontal: 18,
        borderRadius: 16,
        alignItems: 'center',
        backgroundColor: background,
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <Text variant="label" color={textColor} style={{ fontWeight: fill ? '700' : '600' }}>{button.text}</Text>
    </Pressable>
  );
}

/** Bento-style icon tile with a soft colored glow behind it (Option 3 "Bento Glow", owner's pick
 * from the 3-option review round, 20 Dec 2026). Glow is faked with two layered translucent
 * circles since React Native has no CSS blur filter. */
function IconTile({ icon }: { icon: NonNullable<ConfirmRequest['icon']> }) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', height: 96 }}>
      <View style={{ position: 'absolute', width: 100, height: 100, borderRadius: 50, backgroundColor: icon.tint, opacity: 0.12 }} />
      <View style={{ position: 'absolute', width: 72, height: 72, borderRadius: 36, backgroundColor: icon.tint, opacity: 0.18 }} />
      <View style={{ width: 56, height: 56, borderRadius: 16, backgroundColor: c.surfaceRaised, alignItems: 'center', justifyContent: 'center',
        borderWidth: 1, borderColor: c.glassEdge }}>
        <Ionicons name={icon.name} size={24} color={icon.tint} />
      </View>
    </View>
  );
}
