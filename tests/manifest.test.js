// The app is installable (Chrome «Instalar», odd/tasks/diseno-claro.md, S15): a linked web app
// manifest with a name, a start page, standalone display and PNG icons of 192 and 512 px.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const manifest = JSON.parse(readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8'));
const served = (url) => join(root, url.replace(/^\//, '')); // Vercel serves the repository root
/** Width and height of a PNG, from its IHDR chunk. */
function pngSize(file) {
  const bytes = readFileSync(file);
  assert.equal(bytes.toString('ascii', 1, 4), 'PNG', `${file} is not a PNG`);
  return `${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`;
}

describe('installable app (manifest)', () => {
  it('index.html links the manifest and the theme colour', () => {
    const html = readFileSync(join(root, 'public/index.html'), 'utf8');
    assert.match(html, /<link rel="manifest" href="\.\/manifest\.webmanifest" \/>/);
    assert.match(html, new RegExp(`<meta name="theme-color" content="${manifest.theme_color}" />`));
  });

  it('opens standalone, without the browser bars, at the app page', () => {
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.name, 'Dosímetro de carga vocal');
    assert.ok(manifest.short_name.length <= 12, 'short name fits under the home screen icon');
    assert.ok(existsSync(served(manifest.start_url)), `${manifest.start_url} exists`);
    assert.ok(manifest.start_url.startsWith(manifest.scope));
  });

  it('has PNG icons of 192 and 512 px, and a maskable one, that exist with those sizes', () => {
    for (const icon of manifest.icons) {
      assert.equal(icon.type, 'image/png');
      assert.equal(pngSize(served(icon.src)), icon.sizes, icon.src);
    }
    const sizes = manifest.icons.map((i) => i.sizes);
    assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
    assert.ok(manifest.icons.some((i) => i.purpose === 'maskable'));
  });
});
