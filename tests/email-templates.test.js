// Account emails (odd/tasks/cuenta-email.md, T4, S5, S7): pasted in Supabase > Authentication >
// Email Templates. The confirmation has one big button; the recovery email carries the 6-digit code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (name) => readFileSync(new URL(`../supabase/email-templates/${name}`, import.meta.url), 'utf8');

test('the confirmation email has one clear button to the confirmation link, and the link as text', () => {
  const html = read('confirm-signup.html');
  const button = html.match(/<a href="\{\{ \.ConfirmationURL \}\}"[^>]*>([^<]+)<\/a>/);
  assert.ok(button, 'a link to {{ .ConfirmationURL }}');
  assert.match(button[1], /Confirmar mi cuenta/);
  assert.match(html, /bgcolor="#0f6e6a"/, 'the button keeps its colour where styles are stripped');
  assert.match(html, />\{\{ \.ConfirmationURL \}\}<\/a>/, 'the link is also written out');
  assert.match(html, /\{\{ if \.Data\.name \}\}/, 'greets her by the name of the account when there is one');
});

test('the recovery email carries the 6-digit code and says when it expires', () => {
  const html = read('reset-password.html');
  assert.match(html, /\{\{ \.Token \}\}/);
  assert.ok(!html.includes('ConfirmationURL'), 'a code, not a link: the app asks for it');
  assert.ok(html.includes('Vence en 15 minutos.'));
});

test('no script, external stylesheet or web font link (mail apps drop them)', () => {
  for (const name of ['confirm-signup.html', 'reset-password.html']) {
    const html = read(name);
    assert.ok(!/<script|<link /i.test(html), name);
  }
});
