import { isConnectionTab, splitConnections } from '../connections';

it('friends are people you follow who follow you back', () => {
  const r = splitConnections(['a', 'b', 'c'], ['c', 'd', 'a']);
  expect(r.friends).toEqual(['c', 'a']);
  expect(r.followers).toEqual(['a', 'b', 'c']);
  expect(r.following).toEqual(['c', 'd', 'a']);
});

it('no follows, no friends', () => {
  expect(splitConnections([], ['x']).friends).toEqual([]);
});

it('only the three tabs are accepted from the address', () => {
  expect(isConnectionTab('followers')).toBe(true);
  expect(isConnectionTab('admins')).toBe(false);
  expect(isConnectionTab(undefined)).toBe(false);
});
