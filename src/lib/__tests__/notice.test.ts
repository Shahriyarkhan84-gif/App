import { Alert as RNAlert } from 'react-native';

import { Alert } from '../alert';
import { isInfoOnly, noticeInstead, onNotice, type Notice } from '../notice';
import { noticeDuration } from '../../components/NoticeHost';

describe('notices instead of pop-ups', () => {
  it('treats no buttons or one button as information only', () => {
    expect(isInfoOnly()).toBe(true);
    expect(isInfoOnly([])).toBe(true);
    expect(isInfoOnly([{ text: 'OK' }])).toBe(true);
    expect(isInfoOnly([{ text: 'Cancel', style: 'cancel' }, { text: 'End', style: 'destructive' }])).toBe(false);
  });

  it('shows a notice and runs the lone button at once', () => {
    const seen: Notice[] = [];
    const stop = onNotice((n) => seen.push(n));
    const ok = jest.fn();
    noticeInstead('Saved', 'Your profile is up to date', [{ text: 'OK', onPress: ok }]);
    stop();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ title: 'Saved', message: 'Your profile is up to date' });
    expect(ok).toHaveBeenCalledTimes(1);
  });

  it('keeps real questions as dialogs and turns messages into notices', () => {
    const spy = jest.spyOn(RNAlert, 'alert').mockImplementation(() => {});
    const seen: Notice[] = [];
    const stop = onNotice((n) => seen.push(n));
    Alert.alert('No one to match', 'Try again in a minute.');
    expect(spy).not.toHaveBeenCalled();
    expect(seen.map((n) => n.title)).toEqual(['No one to match']);
    Alert.alert('End your party?', 'Everyone leaves.', [{ text: 'Cancel', style: 'cancel' }, { text: 'End', style: 'destructive' }]);
    expect(spy).toHaveBeenCalledTimes(1);
    stop();
    spy.mockRestore();
  });

  it('keeps longer messages on screen longer, within limits', () => {
    expect(noticeDuration({ title: 'Saved' })).toBeGreaterThanOrEqual(2500);
    expect(noticeDuration({ title: 'x', message: 'y'.repeat(1000) })).toBe(8000);
  });
});
