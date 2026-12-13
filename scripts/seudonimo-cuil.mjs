#!/usr/bin/env node
// Pseudonyms of CUILs for the key custodian (odd/tasks/cuil-seudonimo-ciuo.md, S3), with the same
// key and code as the Edge Function `seudonimo`. Two uses:
//   - a new account: the code to put in public.participants / public.members
//       PSEUDONYM_KEY=… node scripts/seudonimo-cuil.mjs 20-12345678-6
//   - linking the periodic medical exams (EMP): a CSV whose column `cuil` becomes `participant_id`
//       PSEUDONYM_KEY=… node scripts/seudonimo-cuil.mjs --csv emp.csv > emp-seudonimo.csv
// The key is read only from the environment (never an argument, so it stays out of the shell
// history). The output has no CUIL; keep the input file where only the custodian can read it.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { pseudonymOf } from '../supabase/functions/_shared/pseudonym.js';

/** Splits CSV text (RFC 4180: quotes, doubled quotes, commas and line breaks inside quotes). */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c !== ''));
}

const cellOut = (v) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);

/** The same CSV with the CUIL column replaced by `participant_id`; throws naming the bad line. */
export async function pseudonymizeCsv(text, key, column = 'cuil') {
  const [header, ...rows] = parseCsv(text);
  const at = header?.findIndex((h) => h.trim().toLowerCase() === column);
  if (at === undefined || at < 0) throw new RangeError(`the CSV has no column «${column}»`);
  const out = [header.map((h, i) => (i === at ? 'participant_id' : h))];
  for (const [n, row] of rows.entries()) {
    try {
      out.push(await Promise.all(row.map((c, i) => (i === at ? pseudonymOf(key, c) : c))));
    } catch (err) {
      throw new RangeError(`line ${n + 2}: ${err.message}`);
    }
  }
  return `${out.map((r) => r.map(cellOut).join(',')).join('\n')}\n`;
}

async function main(argv, env) {
  const key = env.PSEUDONYM_KEY ?? '';
  if (argv[0] === '--csv' && argv[1]) {
    process.stdout.write(await pseudonymizeCsv(await readFile(argv[1], 'utf8'), key, argv[2] ?? 'cuil'));
  } else if (argv.length === 1) {
    process.stdout.write(`${await pseudonymOf(key, argv[0])}\n`);
  } else {
    throw new RangeError('usage: PSEUDONYM_KEY=… node scripts/seudonimo-cuil.mjs <CUIL> | --csv <file> [column]');
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2), process.env).catch((err) => {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  });
}
