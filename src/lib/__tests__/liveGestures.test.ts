import { classifyGesture, pickNextRoom } from '../liveGestures';

it('tells taps from upward swipes', () => {
  expect(classifyGesture(2, 3, 150)).toBe('tap');
  expect(classifyGesture(10, -160, 250)).toBe('swipe_up');
  expect(classifyGesture(120, -100, 250)).toBe('none'); // mostly sideways
  expect(classifyGesture(0, 120, 250)).toBe('none'); // down
  expect(classifyGesture(3, 3, 900)).toBe('none'); // long press
});

it('picks the next unseen live, else any other', () => {
  const rooms = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  expect(pickNextRoom(rooms, 'a', [])).toBe('b');
  expect(pickNextRoom(rooms, 'a', ['b'])).toBe('c');
  expect(pickNextRoom(rooms, 'a', ['b', 'c'])).toBe('b');
  expect(pickNextRoom([{ id: 'a' }], 'a', [])).toBeNull();
});
