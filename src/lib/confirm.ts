import type { ComponentProps } from 'react';
import type Ionicons from '@expo/vector-icons/Ionicons';
import type { AlertButton } from 'react-native';

// Pub-sub for the in-app confirm dialog (<ConfirmHost/>, mounted once in the root layout), used
// by both alert.ts (native) and alert.web.ts (web) so "Sign out" etc. look the same everywhere
// instead of the OS's bare native alert box (owner, 20 Dec 2026).

export type ConfirmIcon = { name: ComponentProps<typeof Ionicons>['name']; tint: string };
export type ConfirmRequest = { id: number; title: string; message?: string; buttons: AlertButton[]; icon?: ConfirmIcon };
type Listener = (request: ConfirmRequest) => void;

const listeners = new Set<Listener>();
let seq = 0;

export function requestConfirm(title: string, message: string | undefined, buttons: AlertButton[], icon?: ConfirmIcon) {
  const request = { id: ++seq, title, message, buttons, icon };
  listeners.forEach((l) => l(request));
}

export function onConfirm(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
