// Native: React Native's Alert for questions; messages that only inform become notices (see notice.ts).
// Web has its own implementation in alert.web.ts.
import { Alert as RNAlert, type AlertButton, type AlertOptions } from 'react-native';

import { isInfoOnly, noticeInstead } from './notice';

export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    if (isInfoOnly(buttons)) return noticeInstead(title, message, buttons);
    RNAlert.alert(title, message, buttons, options);
  },
};

/** Asks before an action that's hard to undo; `run` only happens on the destructive button. */
export function confirmAction(title: string, message: string, label: string, run: () => void) {
  Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: label, style: 'destructive', onPress: run }]);
}
