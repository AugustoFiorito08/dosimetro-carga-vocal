import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCuit, isValidCuit, validateCuit } from '../src/identity/cuit.js';

test('a CUIL or CUIT has 11 digits; dashes and spaces are dropped', () => {
  assert.equal(normalizeCuit('20-12345678-6'), '20123456786');
  assert.equal(normalizeCuit(' 33 69345023 9 '), '33693450239');
  assert.equal(normalizeCuit(''), '');
});

test('the check digit must match (modulo 11)', () => {
  assert.equal(isValidCuit('33-69345023-9'), true); // AFIP's own CUIT
  assert.equal(isValidCuit('20123456786'), true);
  assert.equal(isValidCuit('27-11111111-7'), true);
  assert.equal(isValidCuit('20123456787'), false, 'wrong check digit');
  assert.equal(isValidCuit('2012345678'), false, '10 digits');
  assert.equal(isValidCuit('201234567861'), false, '12 digits');
  assert.equal(isValidCuit('20-1234567a-6'), false, 'a letter');
  assert.equal(isValidCuit('Roberto'), false, 'a name');
});

test('validateCuit returns the 11 digits or throws with the reason', () => {
  assert.equal(validateCuit('20-12345678-6', 'CUIL'), '20123456786');
  assert.throws(() => validateCuit('2012345678', 'CUIL'), /CUIL.*11 dígitos/);
  assert.throws(() => validateCuit('20123456787', 'CUIT'), /CUIT.*dígito verificador/);
});

test('the server copy of the check agrees with the app on every check digit', async () => {
  const { cuilDigits } = await import('../supabase/functions/_shared/pseudonym.js');
  for (const base of ['2012345678', '2711111111', '3369345023', '2300000000', '2099999999', '2400000001']) {
    for (let d = 0; d <= 9; d += 1) {
      const n = base + d;
      let server = true;
      try { cuilDigits(n); } catch { server = false; }
      assert.equal(server, isValidCuit(n), n);
    }
  }
});
