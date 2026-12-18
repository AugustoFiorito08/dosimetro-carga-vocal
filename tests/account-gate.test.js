// Account screens of the design (odd/tasks/cuenta-email.md, T3b, S3, S7): what each form checks
// before it calls the server, and how a failure reads to the person.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { checkNewPassword, checkSignUp, gateError } from '../src/ui/account-gate.js';

describe('account screens: checks before the server', () => {
  const ok = { name: 'Ana Pérez', email: 'ana@correo.com', password: 'una clave larga', accepted: true };

  it('«Creá tu cuenta» asks a name, an email, 8 characters and the privacy acceptance', () => {
    assert.equal(checkSignUp(ok), null);
    assert.deepEqual(checkSignUp({ ...ok, name: '  ' }), { field: 'name', message: 'Escribí tu nombre.' });
    assert.deepEqual(checkSignUp({ ...ok, email: 'ana' }), { field: 'email', message: 'Escribí un correo válido.' });
    assert.deepEqual(checkSignUp({ ...ok, password: 'corta' }), { field: 'password', message: 'La contraseña tiene que tener al menos 8 caracteres.' });
    assert.deepEqual(checkSignUp({ ...ok, accepted: false }), { field: 'accepted', message: 'Para crear la cuenta, aceptá la política de privacidad.' });
  });

  it('«Elegí una contraseña nueva» asks the 6-digit code and the same password twice', () => {
    assert.equal(checkNewPassword({ code: '482 916', password: 'una clave larga', repeat: 'una clave larga' }), null);
    assert.deepEqual(checkNewPassword({ code: '4829', password: 'una clave larga', repeat: 'una clave larga' }), { field: 'code', message: 'Escribí el código de 6 dígitos que te llegó por correo.' });
    assert.deepEqual(checkNewPassword({ code: '482916', password: 'corta', repeat: 'corta' }), { field: 'password', message: 'La contraseña tiene que tener al menos 8 caracteres.' });
    assert.deepEqual(checkNewPassword({ code: '482916', password: 'una clave larga', repeat: 'otra clave' }), { field: 'repeat', message: 'Las dos contraseñas no coinciden.' });
  });

  it('says in plain words why the server refused', () => {
    assert.equal(gateError('invalid_credentials'), 'El correo o la contraseña no coinciden.');
    assert.equal(gateError('email_not_confirmed'), 'Todavía no confirmaste tu correo: abrí el enlace que te mandamos.');
    assert.equal(gateError('exists'), 'Ya hay una cuenta con ese correo. Ingresá o recuperá tu contraseña.');
    assert.equal(gateError('invalid_code'), 'El código no es correcto o venció. Revisalo o pedí otro.');
    assert.equal(gateError('network'), 'Sin conexión. Probá de nuevo cuando haya internet.');
    // The server answered with an error (for example, the email could not be sent): it did respond.
    assert.equal(gateError('server'), 'Hubo un problema en el servidor. Probá de nuevo en unos minutos.');
    assert.equal(gateError('algo raro'), 'No se pudo completar. Probá de nuevo en unos minutos.');
  });
});

describe('account screens: the design copy (design/exports/*-0*.png)', () => {
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const gate = html.slice(html.indexOf('id="account-gate"'), html.indexOf('<!-- /account-gate -->'));

  it('has the four screens with their titles, fields and actions', () => {
    for (const text of [
      'Ingresá', 'Entrá con tu cuenta para empezar a medir.', '¿Olvidaste tu contraseña?', '>Ingresar<', '¿No tenés cuenta?', 'Creá una',
      'Creá tu cuenta', 'Te lleva menos de un minuto.', 'Nombre', 'Mínimo 8 caracteres.',
      'Acepto la política de privacidad y el uso de mis datos con fines de investigación.', '>Crear cuenta<', '¿Ya tenés cuenta?',
      'Recuperá tu contraseña', 'Te mandamos un código a tu correo para cambiarla.', 'Te llega un código de 6 dígitos.', 'Vence en 15 minutos.',
      '>Enviar código<', 'Si no te llega en unos minutos, revisá el spam.',
      'Elegí una contraseña nueva', 'Usá el código que te mandamos por correo.', 'Código de 6 dígitos', 'Reenviar', 'Contraseña nueva',
      'Repetí la contraseña', '>Guardar contraseña<', 'Después vas a ingresar con la contraseña nueva.',
      'Medí tu carga vocal mientras hablás.', 'Tus mediciones se procesan en este equipo.',
    ]) assert.ok(gate.includes(text), text);
  });

  it('labels every field, lets the passwords be shown and announces errors', () => {
    const inputs = gate.match(/<input[^>]*>/g);
    for (const input of inputs) assert.match(input, /\bid="/, input);
    for (const id of inputs.map((i) => i.match(/\bid="([^"]+)"/)[1])) assert.ok(gate.includes(`for="${id}"`), `label for ${id}`);
    assert.equal(gate.match(/type="password"/g).length, 4);
    assert.equal(gate.match(/data-show-password/g).length, 4);
    assert.ok(gate.match(/role="alert"/g).length >= 4);
    assert.match(gate, /autocomplete="current-password"/);
    assert.equal(gate.match(/autocomplete="new-password"/g).length, 3);
  });
});
