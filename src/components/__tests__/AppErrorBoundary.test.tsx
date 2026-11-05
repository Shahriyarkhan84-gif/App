import { act, render, screen } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { AppErrorBoundary } from '../AppErrorBoundary';

const mockReload = jest.fn(() => true);
jest.mock('@/lib/staleChunk', () => ({ ...jest.requireActual('@/lib/staleChunk'), reloadForNewVersion: () => mockReload() }));
jest.mock('expo-router', () => ({ ErrorBoundary: ({ error }: { error: Error }) => { const { Text: T } = jest.requireActual('react-native'); return <T>Router error: {error.message}</T>; } }));


describe('AppErrorBoundary', () => {
  const retry = async () => {};
  beforeEach(() => { mockReload.mockClear(); jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  it('reloads onto the new version when a route file is gone (web)', async () => {
    Platform.OS = 'web';
    await render(<AppErrorBoundary retry={retry} error={new Error('Loading module https://zynalive.com/_expo/static/js/web/settings-249f.js failed.')} />);
    await act(async () => { jest.runAllTimers(); });
    expect(mockReload).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Router error/)).toBeNull();
  });

  it('offers a Reload button (never the raw error) if it already reloaded a moment ago', async () => {
    Platform.OS = 'web';
    mockReload.mockReturnValueOnce(false);
    await render(<AppErrorBoundary retry={retry} error={new Error('Loading module https://x/live-1.js failed.')} />);
    await act(async () => { jest.runAllTimers(); });
    expect(screen.getByText('A new version of Zynalive is ready')).toBeTruthy();
    expect(screen.getByText('Reload')).toBeTruthy();
    expect(screen.queryByText(/Router error/)).toBeNull();
  });

  it('shows the usual error screen for other errors', async () => {
    Platform.OS = 'web';
    await render(<AppErrorBoundary retry={retry} error={new Error('boom')} />);
    await act(async () => { jest.runAllTimers(); });
    expect(mockReload).not.toHaveBeenCalled();
    expect(screen.getByText('Router error: boom')).toBeTruthy();
  });
});
