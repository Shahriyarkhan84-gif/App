import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import type { RefreshControl } from 'react-native';

import { resolveState, StateView } from '../StateView';

it('loading shows the skeleton card and caption', async () => {
  await render(<StateView state={{ kind: 'loading' }} />);
  expect(screen.getByText('Loading')).toBeTruthy();
});

it('error screens scroll and pull-to-refresh retries', async () => {
  const onRetry = jest.fn();
  await render(<StateView state={{ kind: 'error', error: new Error('connection_lost'), onRetry }} />);
  expect(screen.getByText('The connection to the stream was lost.')).toBeTruthy();
  const scroll = screen.getByTestId('state-view-scroll');
  const refresh = scroll.props.refreshControl as React.ReactElement<React.ComponentProps<typeof RefreshControl>>;
  expect(refresh).toBeTruthy();
  refresh.props.onRefresh?.();
  expect(onRetry).toHaveBeenCalledTimes(1);
});

it('empty screens scroll but have nothing to refresh', async () => {
  await render(<StateView state={{ kind: 'empty', title: 'Nothing here' }} />);
  expect(screen.getByText('Nothing here')).toBeTruthy();
  expect(screen.getByTestId('state-view-scroll').props.refreshControl).toBeUndefined();
});

it('unknown errors show the technical reason under the generic message; known ones do not', async () => {
  await render(<StateView state={{ kind: 'error', error: new TypeError('Load failed') }} />);
  expect(screen.getByText('Something went wrong. Please try again.')).toBeTruthy();
  expect(screen.getByText('TypeError: Load failed')).toBeTruthy();
  await render(<StateView state={{ kind: 'error', error: new Error('connection_lost') }} />);
  expect(screen.queryByText('Error: connection_lost')).toBeNull();
  expect(screen.queryByText('connection_lost')).toBeNull();
});

it('server-function errors show their HTTP status and code', async () => {
  await render(<StateView state={{ kind: 'error', error: Object.assign(new Error('internal'), { status: 500 }) }} />);
  expect(screen.getByText('HTTP 500: internal')).toBeTruthy();
});

describe('resolveState staleness', () => {
  const onRetry = jest.fn();
  const base = { loading: false, data: { id: 1 }, onRetry };

  it('carries stale + loadedAt when data is present but this refresh errored', () => {
    expect(resolveState({ ...base, offline: false, error: new Error('nope'), loadedAt: 1000 }))
      .toEqual({ kind: 'success', stale: true, loadedAt: 1000 });
  });

  it('carries stale + loadedAt when data is present but the device is offline', () => {
    expect(resolveState({ ...base, offline: true, error: null, loadedAt: 1000 }))
      .toEqual({ kind: 'success', stale: true, loadedAt: 1000 });
  });

  it('is plain success when the refresh succeeded', () => {
    expect(resolveState({ ...base, offline: false, error: null, loadedAt: 1000 })).toEqual({ kind: 'success' });
  });

  it('is plain success when loadedAt is not passed, even if offline/error', () => {
    expect(resolveState({ ...base, offline: true, error: null })).toEqual({ kind: 'success' });
  });

  it('still reports offline/error (not stale) when there is no data yet', () => {
    expect(resolveState({ loading: false, data: undefined, offline: true, error: null, onRetry, loadedAt: 1000 }))
      .toEqual({ kind: 'offline', onRetry });
  });
});

it('shows the "Updated … ago" caption only when the success state is stale', async () => {
  const fresh = await render(
    <StateView state={{ kind: 'success' }}><Text>content</Text></StateView>,
  );
  expect(fresh.queryByText(/Updated/)).toBeNull();
  await render(
    <StateView state={{ kind: 'success', stale: true, loadedAt: Date.now() - 5 * 60_000 }}><Text>content</Text></StateView>,
  );
  expect(screen.getByText('Updated 5m ago')).toBeTruthy();
  expect(screen.getByText('content')).toBeTruthy();
});
