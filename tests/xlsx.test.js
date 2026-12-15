import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { readXlsx, writeXlsx, altasTemplate, ALTAS_TEMPLATE } from '../src/import/xlsx.js';

const enc = new TextEncoder();
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** Minimal zip with deflate entries, the way Excel stores them. */
function zipDeflate(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text);
    const packed = deflateRawSync(raw);
    const nameBytes = enc.encode(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(raw), 14); local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBytes.length, 26);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(crc32(raw), 16); cd.writeUInt32LE(packed.length, 20); cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(nameBytes.length, 28); cd.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([cd, nameBytes]));
    parts.push(local, nameBytes, packed);
    offset += 30 + nameBytes.length + packed.length;
  }
  const cdBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length, 8); end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(cdBuf.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, cdBuf, end]));
}

test('round trip keeps accents, XML characters, gaps and numbers-as-text', async () => {
  const rows = [
    ['correo', 'cuil', 'nota'],
    ['ñandú@x.com', '20-12345678-6', 'A & B <c> "q" \'s\''],
    ['', '20123456786', ''],
    ['a', '', 'z'],
  ];
  const out = await readXlsx(writeXlsx([{ name: 'Altas', rows, widths: [20, 16, 16] }]));
  // trailing empty cells are trimmed, middle gaps are kept
  assert.deepEqual(out, [rows[0], rows[1], ['', '20123456786'], rows[3]]);
});

test('two sheets: readXlsx returns the first', async () => {
  const out = await readXlsx(writeXlsx([
    { name: 'Uno', rows: [['a', 'b']] },
    { name: 'Dos', rows: [['x']] },
  ]));
  assert.deepEqual(out, [['a', 'b']]);
});

test('reads an Excel-shaped workbook with deflate entries', async () => {
  const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const zip = zipDeflate({
    'xl/workbook.xml': `<workbook ${ns} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Altas" sheetId="1" r:id="rId7"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId7" Type="x/worksheet" Target="worksheets/data.xml"/></Relationships>',
    'xl/sharedStrings.xml': `<sst ${ns}><si><t>correo</t></si><si><r><t xml:space="preserve">ri</t></r><r><rPr><b/></rPr><t>ch &amp; &#233;&#xE9;</t></r></si></sst>`,
    'xl/worksheets/data.xml': `<worksheet ${ns}><sheetData>
      <row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>
      <row r="2"><c r="A2"><v>20123456786</v></c><c r="B2" s="3"><v>2.0123456786E10</v></c><c r="C2" t="inlineStr"><is><t>in&lt;line</t></is></c></row>
      <row r="3"><c r="B3"/></row>
    </sheetData></worksheet>`,
  });
  assert.deepEqual(await readXlsx(zip), [
    ['correo', '', 'rich & éé'],
    ['20123456786', '20123456786', 'in<line'],
  ]);
});

test('template reads back with the exact headers and Instrucciones second', async () => {
  const bytes = altasTemplate();
  assert.deepEqual(await readXlsx(bytes), [ALTAS_TEMPLATE.headers]);
  assert.deepEqual(ALTAS_TEMPLATE.headers, ['correo', 'cuil', 'cuit', 'lugar_de_trabajo', 'rol']);
  assert.equal(ALTAS_TEMPLATE.fileName, 'altas-dosimetro.xlsx');
  assert.ok(Object.isFrozen(ALTAS_TEMPLATE));
  const text = new TextDecoder().decode(bytes); // stored entries: plain text inside the zip
  assert.ok(text.indexOf('name="Altas"') >= 0 && text.indexOf('name="Altas"') < text.indexOf('name="Instrucciones"'));
  assert.match(text, /No cambies los nombres de las columnas\./);
  assert.match(text, /numFmtId="49"/);
  assert.match(text, /state="frozen"/);
});

test('non-zip input throws RangeError', async () => {
  await assert.rejects(readXlsx(enc.encode('correo,cuil\n')), RangeError);
  await assert.rejects(readXlsx(new ArrayBuffer(0)), { message: 'not an xlsx file' });
});
