import { render, screen } from '@testing-library/react-native';
import type { RefreshControl } from 'react-native';

import { StateView } from '../StateView';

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
