import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import type { AlertButton } from 'react-native';

import { Text } from '@/components/ui';
import { onConfirm, type ConfirmRequest } from '@/lib/confirm';
import { useTheme } from '@/lib/theme';

/**
 * Web's in-app replacement for window.confirm() (owner, 20 Dec 2026: the bare OS "Sign out /
 * Cancel / OK" box didn't match the app). Mounted once in the root layout, next to <NoticeHost/>.
 * Requests queue one at a time; only alert.web.ts calls requestConfirm.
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
          <View style={{ gap: 4 }}>
            <Text variant="h3" color={c.text}>{request.title}</Text>
            {!!request.message && <Text variant="bodySmall" color={c.textMuted}>{request.message}</Text>}
          </View>

          {stacked ? (
            <View style={{ gap: 8 }}>
              {actions.map((b, i) => (
                <ActionButton key={i} button={b} onPress={() => press(b)} fill />
              ))}
              {cancel && <ActionButton button={cancel} onPress={() => press(cancel)} />}
            </View>
          ) : (
            <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'flex-end' }}>
              {cancel && <ActionButton button={cancel} onPress={() => press(cancel)} />}
              {actions.map((b, i) => (
                <ActionButton key={i} button={b} onPress={() => press(b)} fill />
              ))}
            </View>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function ActionButton({ button, onPress, fill }: { button: AlertButton; onPress: () => void; fill?: boolean }) {
  const { c } = useTheme();
  const isDestructive = button.style === 'destructive';
  const isCancel = button.style === 'cancel';
  const background = fill ? (isDestructive ? c.danger : c.primary) : 'transparent';
  const textColor = fill ? '#fff' : isCancel ? c.textMuted : c.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({
        paddingVertical: 12,
        paddingHorizontal: 18,
        borderRadius: 12,
        alignItems: 'center',
        backgroundColor: background,
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <Text variant="label" color={textColor} style={{ fontWeight: fill ? '700' : '500' }}>{button.text}</Text>
    </Pressable>
  );
}
