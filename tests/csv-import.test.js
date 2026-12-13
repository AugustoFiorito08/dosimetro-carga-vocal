import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv } from '../src/import/csv.js';

test('parses quotes, doubled quotes and newlines inside quotes', () => {
  assert.deepEqual(parseCsv('a,b\n"x,1","he said ""hi"""\n"l1\nl2",z\n'), [
    ['a', 'b'], ['x,1', 'he said "hi"'], ['l1\nl2', 'z'],
  ]);
});

test('handles CRLF and drops empty rows', () => {
  assert.deepEqual(parseCsv('a,b\r\n\r\n1,2\r\n'), [['a', 'b'], ['1', '2']]);
});

test('strips a leading BOM', () => {
  assert.deepEqual(parseCsv('﻿correo,cuil\nx@y.z,1'), [['correo', 'cuil'], ['x@y.z', '1']]);
});

test('detects a semicolon-separated header', () => {
  assert.deepEqual(parseCsv('correo;cuil\nx@y.z;"2;0"\n'), [['correo', 'cuil'], ['x@y.z', '2;0']]);
});

test('keeps commas as separator when the header has both', () => {
  assert.deepEqual(parseCsv('a,b;c\n1,2;3'), [['a', 'b;c'], ['1', '2;3']]);
});
