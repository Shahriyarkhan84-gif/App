import type { AlertButton } from 'react-native';

import { requestConfirm, type ConfirmIcon } from './confirm';
import { isInfoOnly, noticeInstead } from './notice';

/**
 * Web stand-in for React Native's Alert, which does nothing in browsers (so confirmations such as
 * "End your stream?" never appeared and the action could not be taken). Shows an in-app styled
 * dialog via <ConfirmHost/> instead of the browser's own window.confirm() box (owner, 20 Dec 2026:
 * the bare OS dialog didn't match the app). Messages that only inform (no choice to make) become
 * notices instead of pop-ups (notice.ts).
 */
export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[]) {
    if (isInfoOnly(buttons)) return noticeInstead(title, message, buttons);
    requestConfirm(title, message, buttons!);
  },
};

/** Asks before an action that's hard to undo; `run` only happens on the destructive button. */
export function confirmAction(title: string, message: string, label: string, run: () => void, icon?: ConfirmIcon) {
  requestConfirm(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: label, style: 'destructive', onPress: run }], icon);
}
