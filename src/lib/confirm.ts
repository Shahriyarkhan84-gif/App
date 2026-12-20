import type { AlertButton } from 'react-native';

// Pub-sub for web's in-app confirm dialog, mirroring notice.ts. Shown by <ConfirmHost/> in the
// root layout, mounted once. Web only — native uses React Native's real Alert.alert (alert.ts).

export type ConfirmRequest = { id: number; title: string; message?: string; buttons: AlertButton[] };
type Listener = (request: ConfirmRequest) => void;

const listeners = new Set<Listener>();
let seq = 0;

export function requestConfirm(title: string, message: string | undefined, buttons: AlertButton[]) {
  const request = { id: ++seq, title, message, buttons };
  listeners.forEach((l) => l(request));
}

export function onConfirm(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
