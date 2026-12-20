// Native: React Native's Alert for general questions; messages that only inform become notices
// (see notice.ts). confirmAction uses the shared in-app dialog (<ConfirmHost/>, same as web) so
// "Sign out" etc. look the same as web instead of the OS's bare native alert box (owner, 20 Dec
// 2026) — Alert.alert itself is left on RNAlert.alert for other multi-button/arbitrary call sites.
import { Alert as RNAlert, type AlertButton, type AlertOptions } from 'react-native';

import { requestConfirm, type ConfirmIcon } from './confirm';
import { isInfoOnly, noticeInstead } from './notice';

export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    if (isInfoOnly(buttons)) return noticeInstead(title, message, buttons);
    RNAlert.alert(title, message, buttons, options);
  },
};

/** Asks before an action that's hard to undo; `run` only happens on the destructive button. */
export function confirmAction(title: string, message: string, label: string, run: () => void, icon?: ConfirmIcon) {
  requestConfirm(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: label, style: 'destructive', onPress: run }], icon);
}
