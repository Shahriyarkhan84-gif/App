import { duration, periodRange, streamSeconds } from '../liveHistory';

describe('liveHistory', () => {
  it('measures a finished and a running live', () => {
    expect(streamSeconds({ started_at: '2026-11-07T10:00:00Z', ended_at: '2026-11-07T11:42:00Z' })).toBe(6120);
    expect(streamSeconds({ started_at: '2026-11-07T10:00:00Z', ended_at: null }, Date.parse('2026-11-07T10:30:00Z'))).toBe(1800);
    expect(streamSeconds({ started_at: '2026-11-07T10:00:00Z', ended_at: '2026-11-07T09:00:00Z' })).toBe(0);
  });

  it('formats durations', () => {
    expect(duration(6120)).toBe('1h 42m');
    expect(duration(3480)).toBe('58m');
    expect(duration(7170)).toBe('2h 0m');
    expect(duration(0)).toBe('0m');
  });

  it('works out this week, last week and this month (weeks start Monday)', () => {
    const sat = new Date(2026, 10, 7, 15, 0); // Saturday 7 Nov 2026
    expect(periodRange('week', sat)).toEqual({ from: new Date(2026, 10, 2), to: new Date(2026, 10, 9) });
    expect(periodRange('lastWeek', sat)).toEqual({ from: new Date(2026, 9, 26), to: new Date(2026, 10, 2) });
    expect(periodRange('month', sat)).toEqual({ from: new Date(2026, 10, 1), to: new Date(2026, 11, 1) });
    const sun = new Date(2026, 10, 8, 23, 0);
    expect(periodRange('week', sun).from).toEqual(new Date(2026, 10, 2));
  });
});

describe('paused time is not live time', () => {
  it('leaves paused seconds out of a live', () => {
    expect(streamSeconds({ started_at: '2026-11-19T10:00:00Z', ended_at: '2026-11-19T10:10:00Z', paused_seconds: 180 })).toBe(420);
  });
  it('never goes below zero', () => {
    expect(streamSeconds({ started_at: '2026-11-19T10:00:00Z', ended_at: '2026-11-19T10:01:00Z', paused_seconds: 600 })).toBe(0);
  });
});
