// CIUO search (odd/tasks/codes-input-rules.md, S3): a few letters or digits find the code by its
// number or its description, accents and capitals aside; the select keeps the choice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { matchCiuo } from '../src/ui/ciuo-search.js';
import { CIUO88 } from '../src/store/ciuo88.js';

test('empty search: every code', () => {
  assert.equal(matchCiuo('').length, CIUO88.length);
});

test('by number: codes that start with the digits', () => {
  assert.deepEqual(matchCiuo('2221'), ['2221']);
  assert.ok(matchCiuo('22').every((c) => c.startsWith('22')));
  assert.ok(matchCiuo('22').length > 1);
});

test('by text: words of the description, without accents or capitals, in any order', () => {
  assert.ok(matchCiuo('medicos').includes('2221'));
  assert.ok(matchCiuo('MÉDIC').includes('2221'));
  assert.ok(matchCiuo('profesionales medicos').includes('2229'));
  assert.deepEqual(matchCiuo('zzzz'), []);
});
