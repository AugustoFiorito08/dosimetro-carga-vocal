#!/usr/bin/env node
// One-file copy of an Edge Function, for the Supabase dashboard editor when the CLI is not
// installed (odd/tasks/altas-responsable.md): the function's index.ts with its ../_shared/*.js
// modules inlined once each, in dependency order, without their import/export keywords.
//   node scripts/edge-single-file.mjs seudonimo > seudonimo.ts
//   node scripts/edge-single-file.mjs altas > altas.ts
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const FUNCTIONS = new URL('../supabase/functions/', import.meta.url);
const IMPORT = /^import\s+\{[^}]*\}\s+from\s+'(\.{1,2}\/[^']+)';\s*$/gm;

/** The source of `file` (a URL) with its relative imports inlined before it, each module once. */
function inline(file, done) {
  const text = readFileSync(file, 'utf8');
  const parts = [];
  for (const [, spec] of text.matchAll(IMPORT)) {
    const dep = new URL(spec, file);
    if (done.has(dep.href)) continue;
    done.add(dep.href);
    parts.push(inline(dep, done));
  }
  const own = text.replace(IMPORT, '').replace(/^export\s+(?=(async\s+)?function|const|class|let)/gm, '');
  return [...parts, `// ---- ${file.pathname.split('/supabase/functions/')[1]} ----\n${own.trim()}\n`].join('\n');
}

export function singleFile(name) {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new RangeError(`not a function name: ${name}`);
  const entry = new URL(`${name}/index.ts`, FUNCTIONS);
  return `// Edge Function \`${name}\` in one file, built by scripts/edge-single-file.mjs from supabase/functions.\n// Paste it whole into the dashboard editor; edit the sources, not this copy.\n\n${inline(entry, new Set())}`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.stdout.write(singleFile(process.argv[2] ?? ''));
  } catch (err) {
    process.stderr.write(`${err.message}\nusage: node scripts/edge-single-file.mjs <function>\n`);
    process.exit(1);
  }
}
