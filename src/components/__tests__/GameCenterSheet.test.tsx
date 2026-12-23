import { fireEvent, render, screen } from '@testing-library/react-native';

import { GameCenterSheet } from '../GameCenterSheet';

jest.mock('@/lib/supabase', () => ({ useSupabase: () => ({}) }));
jest.mock('@/lib/api', () => ({
  rpc: jest.fn(async () => ({ phase: 'pick', now: '2026-11-05T12:00:00Z', picks_close_at: '2026-11-05T12:00:18Z', points: 50000 })),
}));


it('lists X · Y · Z with your points (native app) and opens it on Play', async () => {
  const onPlay = jest.fn();
  await render(<GameCenterSheet visible onClose={() => {}} onPlayXyz={onPlay} />);
  expect(await screen.findByText('50,000 points')).toBeTruthy();
  expect(screen.getByText('● Picks close in 18 s')).toBeTruthy();
  expect(screen.getByText('More games')).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Play X Y Z'));
  expect(onPlay).toHaveBeenCalledTimes(1);
});
