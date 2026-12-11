import type { AlertButton } from 'react-native';

// Small notes that slide in at the top and fade away by themselves (owner, 11 Dec 2026: no pop-up
// boxes for messages that only inform). Shown by <NoticeHost /> in the root layout.

export type Notice = { id: number; title: string; message?: string };
type Listener = (notice: Notice) => void;

const listeners = new Set<Listener>();
let seq = 0;

export function showNotice(title: string, message?: string) {
  const notice = { id: ++seq, title, message };
  listeners.forEach((l) => l(notice));
}

export function onNotice(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * A pop-up with no choice to make (no buttons, or a single OK-style button) only informs: it becomes a
 * notice. Pop-ups that ask (Cancel + an action, or several actions) stay as dialogs.
 */
export function isInfoOnly(buttons?: AlertButton[]) {
  return !buttons || buttons.length <= 1;
}

/** Shows the notice and runs the lone button's action at once (it no longer waits for an OK tap). */
export function noticeInstead(title: string, message?: string, buttons?: AlertButton[]) {
  showNotice(title, message);
  buttons?.[0]?.onPress?.();
}
