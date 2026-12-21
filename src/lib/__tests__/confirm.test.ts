/* eslint-disable import/no-duplicates -- alert.ts and alert.web.ts are genuinely two different
   platform files (native vs web); this file's import resolver isn't RN-platform-extension-aware
   and otherwise flags them as the same module. */
import { Alert, confirmAction } from '../alert.web';
import { confirmAction as nativeConfirmAction } from '../alert';
/* eslint-enable import/no-duplicates */
import { onConfirm, requestConfirm, type ConfirmRequest } from '../confirm';
import { onNotice, type Notice } from '../notice';

describe('web confirm dialog (replaces window.confirm)', () => {
  it('queues a request for every button set, not just a lone OK', () => {
    const seen: ConfirmRequest[] = [];
    const stop = onConfirm((r) => seen.push(r));
    requestConfirm('End your party?', 'Everyone leaves.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'End', style: 'destructive' },
    ]);
    stop();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ title: 'End your party?', message: 'Everyone leaves.' });
    expect(seen[0].buttons).toHaveLength(2);
  });

  it('turns an informational alert into a notice instead of a confirm request', () => {
    const notices: Notice[] = [];
    const confirms: ConfirmRequest[] = [];
    const stopNotice = onNotice((n) => notices.push(n));
    const stopConfirm = onConfirm((r) => confirms.push(r));
    Alert.alert('Saved', 'Your profile is up to date');
    stopNotice();
    stopConfirm();
    expect(notices).toHaveLength(1);
    expect(confirms).toHaveLength(0);
  });

  it('routes a real question (Cancel + an action) through requestConfirm, never window.confirm', () => {
    const confirms: ConfirmRequest[] = [];
    const stop = onConfirm((r) => confirms.push(r));
    const run = jest.fn();
    confirmAction('Sign out', 'You can sign back in any time.', 'Sign out', run);
    stop();
    expect(confirms).toHaveLength(1);
    expect(confirms[0].title).toBe('Sign out');
    expect(run).not.toHaveBeenCalled(); // only runs once the dialog's button is actually pressed
  });

  it('carries an optional icon through to the dialog (Bento Glow, owner pick 20 Dec 2026)', () => {
    const confirms: ConfirmRequest[] = [];
    const stop = onConfirm((r) => confirms.push(r));
    confirmAction('Sign out', 'You can sign back in any time.', 'Sign out', jest.fn(), { name: 'log-out-outline', tint: '#FF9868' });
    stop();
    expect(confirms[0].icon).toEqual({ name: 'log-out-outline', tint: '#FF9868' });
  });
});

describe('native confirm dialog (replaces RNAlert.alert for confirmAction)', () => {
  it('routes confirmAction through the same shared requestConfirm as web, with its icon', () => {
    const confirms: ConfirmRequest[] = [];
    const stop = onConfirm((r) => confirms.push(r));
    const run = jest.fn();
    nativeConfirmAction('Sign out', 'You can sign back in any time.', 'Sign out', run, { name: 'log-out-outline', tint: '#FF9868' });
    stop();
    expect(confirms).toHaveLength(1);
    expect(confirms[0].title).toBe('Sign out');
    expect(confirms[0].icon).toEqual({ name: 'log-out-outline', tint: '#FF9868' });
    expect(run).not.toHaveBeenCalled();
  });
});
