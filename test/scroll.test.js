import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scrollKey, depth } from '../src/scroll.js';

test('one key per screen, whatever hash reached it', () => {
  for (const h of ['', '#', '#/', '#/home', '#/sessions']) assert.equal(scrollKey(h), 'home');
  assert.equal(scrollKey('#/me'), 'settings');
  assert.equal(scrollKey('#/library?q=airway'), 'library');
  assert.equal(scrollKey('#/paper/abc'), 'paper/abc');
});

test('depth: a page opened from a tab is deeper than the tab', () => {
  for (const k of ['home', 'calendar', 'calendar/2026-12', 'library', 'library/slides', 'lists', 'settings']) assert.equal(depth(k), 0, k);
  for (const k of ['paper/a', 'session/s', 'deck/d', 'list/l', 'plan', 'admin']) assert.equal(depth(k), 1, k);
  for (const k of ['read/a', 'view/sess_s', 'point/s', 'remove/a', 'deck/d/edit', 'plan/-/s']) assert.equal(depth(k), 2, k);
});
