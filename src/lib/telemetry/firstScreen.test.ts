// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { firstScreen } from './firstScreen.ts';

it('is the one the page shows, and no field at all where none was picked', () => {
  const root = document.createElement('html');
  expect(firstScreen(root)).toEqual({});
  root.setAttribute('data-first-screen', 'letter');
  expect(firstScreen(root)).toEqual({ first_screen: 'letter' });
});
