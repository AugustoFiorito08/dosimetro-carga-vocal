// Minimal .xlsx reader/writer with Web APIs only (browser and Node): no DOMParser, no libraries.

const NOT_XLSX = 'not an xlsx file';
const utf8 = new TextDecoder();
const encoder = new TextEncoder();

// ---------- XML helpers ----------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s) => s.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|(amp|lt|gt|quot|apos));/g, (_, hex, dec, name) => (
  name ? ENTITIES[name] : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec))));
// eslint-disable-next-line no-control-regex
const escapeXml = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const attr = (tag, name) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*"([^"]*)"`).exec(tag);
  return m ? unescapeXml(m[1]) : undefined;
};
const textOf = (xml) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)]
  .map((m) => unescapeXml(m[1] ?? '')).join('');

// ---------- ZIP reading ----------

async function inflateRaw(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Central directory → Map(name → () => Promise<Uint8Array>). */
function readZip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new RangeError(NOT_XLSX);
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const entries = new Map();
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > bytes.length || v.getUint32(p, true) !== 0x02014b50) throw new RangeError(NOT_XLSX);
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    entries.set(name, async () => {
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + size);
      if (method === 0) return data;
      if (method === 8) return inflateRaw(data);
      throw new RangeError(`unsupported zip method ${method}`);
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// ---------- reading ----------

/** 2.0123456786E10 → 20123456786 (only when the result is an integer); anything else untouched. */
function plainNumber(text) {
  const m = /^(-?)(\d+)(?:\.(\d*))?[eE]\+?(\d+)$/.exec(text);
  if (!m) return text;
  const frac = m[3] ?? '';
  const shift = Number(m[4]) - frac.length;
  if (shift < 0) return text;
  return m[1] + (m[2] + frac + '0'.repeat(shift)).replace(/^0+(?=\d)/, '');
}

const columnIndex = (letters) => [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

function cellValue(type, body, shared) {
  const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body);
  const raw = v ? unescapeXml(v[1]) : '';
  if (type === 'inlineStr') return textOf(body);
  if (type === 's') return shared[Number(raw)] ?? '';
  if (type === 'b') return raw === '1' ? 'TRUE' : 'FALSE';
  if (type === 'str' || type === 'e' || type === 'd') return raw;
  return plainNumber(raw.trim());
}

function parseSheet(xml, shared) {
  const rows = [];
  let rowNo = 0;
  for (const rowMatch of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    rowNo = attr(rowMatch[1], 'r') ? Number(attr(rowMatch[1], 'r')) - 1 : rowNo;
    const row = rows[rowNo] ?? [];
    let col = 0;
    for (const c of (rowMatch[2] ?? '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /^([A-Za-z]+)\d+$/.exec(attr(c[1], 'r') ?? '');
      col = ref ? columnIndex(ref[1].toUpperCase()) : col;
      row[col] = cellValue(attr(c[1], 't'), c[2] ?? '', shared);
      col += 1;
    }
    rows[rowNo] = row;
    rowNo += 1;
  }
  const out = Array.from(rows, (r) => {
    const dense = Array.from(r ?? [], (x) => x ?? '');
    while (dense.length && dense[dense.length - 1] === '') dense.pop();
    return dense;
  });
  while (out.length && out[out.length - 1].length === 0) out.pop();
  return out;
}

async function firstSheetPath(entries, read) {
  const fallback = 'xl/worksheets/sheet1.xml';
  const wb = entries.has('xl/workbook.xml') ? await read('xl/workbook.xml') : '';
  const rels = entries.has('xl/_rels/workbook.xml.rels') ? await read('xl/_rels/workbook.xml.rels') : '';
  const sheet = /<sheet\b[^>]*>/.exec(wb);
  const id = sheet && attr(sheet[0], 'r:id');
  for (const rel of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    if (id && attr(rel[0], 'Id') === id) {
      const target = attr(rel[0], 'Target') ?? '';
      const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
      return entries.has(path) ? path : fallback;
    }
  }
  return fallback;
}

/** Rows of the first worksheet as strings; gaps are '' and trailing empties are trimmed. */
export async function readXlsx(data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const entries = readZip(bytes);
  const read = async (name) => utf8.decode(await entries.get(name)());
  const sheetPath = await firstSheetPath(entries, read);
  if (!entries.has(sheetPath)) throw new RangeError(NOT_XLSX);
  const shared = entries.has('xl/sharedStrings.xml')
    ? [...(await read('xl/sharedStrings.xml')).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => textOf(m[1] ?? ''))
    : [];
  return parseSheet(await read(sheetPath), shared);
}

// ---------- writing ----------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Stored (uncompressed) zip of [name, text] pairs. */
function zipStored(files) {
  const chunks = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of files) {
    const nameBytes = encoder.encode(name);
    const body = encoder.encode(text);
    const crc = crc32(body);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint16(6, 0x0800, true);
    head.setUint16(12, 0x21, true); head.setUint32(14, crc, true); head.setUint32(18, body.length, true);
    head.setUint32(22, body.length, true); head.setUint16(26, nameBytes.length, true);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true); cd.setUint16(14, 0x21, true); cd.setUint32(16, crc, true);
    cd.setUint32(20, body.length, true); cd.setUint32(24, body.length, true);
    cd.setUint16(28, nameBytes.length, true); cd.setUint32(42, offset, true);
    chunks.push(new Uint8Array(head.buffer), nameBytes, body);
    central.push(new Uint8Array(cd.buffer), nameBytes);
    offset += 30 + nameBytes.length + body.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const parts = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

function columnName(i) {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

// Style 0 = text (`@`, numFmtId 49) so Excel keeps CUIL/CUIT as typed; style 1 = text + bold header.
const STYLES = `${XML}<styleSheet ${NS}><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>`
  + '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="2"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>'
  + '<xf numFmtId="49" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>';

function sheetXml({ rows, widths = [] }, selected) {
  const cols = widths.length
    ? `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1" style="0"/>`).join('')}</cols>`
    : '';
  const data = rows.map((row, r) => {
    const cells = row.map((v, c) => (v === '' || v == null ? '' : `<c r="${columnName(c)}${r + 1}" s="${r === 0 ? 1 : 0}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(v)}</t></is></c>`)).join('');
    return `<row r="${r + 1}">${cells}</row>`;
  }).join('');
  return `${XML}<worksheet ${NS}><sheetViews><sheetView${selected ? ' tabSelected="1"' : ''} workbookViewId="0">`
    + '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft"/></sheetView></sheetViews>'
    + `<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${data}</sheetData></worksheet>`;
}

/** sheets: [{ name, rows: string[][], widths?: number[] }] → bytes of a minimal .xlsx. */
export function writeXlsx(sheets) {
  const n = sheets.length;
  const nums = sheets.map((_, i) => i + 1);
  const files = [
    ['[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
      + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
      + `${nums.map((i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + `<Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${XML}<workbook ${NS} xmlns:r="${REL_NS}"><sheets>${sheets.map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + `${nums.map((i) => `<Relationship Id="rId${i}" Type="${REL_NS}/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('')}`
      + `<Relationship Id="rId${n + 1}" Type="${REL_NS}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s, i === 0)]),
  ];
  return zipStored(files);
}

// ---------- bulk-account template ----------

export const ALTAS_TEMPLATE = Object.freeze({
  fileName: 'altas-dosimetro.xlsx',
  headers: Object.freeze(['correo', 'cuil', 'cuit', 'lugar_de_trabajo', 'rol']),
});

const INSTRUCTIONS = [
  ['Columna', 'Qué poner'],
  ['correo', 'Correo de la persona: le llega la invitación para entrar a la app.'],
  ['cuil', 'CUIL del trabajador, 11 dígitos, solo números (sin guiones, espacios ni barras). Obligatorio para rol trabajador; vacío para dirección. No se guarda: se convierte en un código seudónimo.'],
  ['cuit', 'CUIT del contrato, 11 dígitos, solo números (sin guiones, espacios ni barras).'],
  ['lugar_de_trabajo', 'Nombre del lugar de trabajo (opcional), hasta 120 caracteres.'],
  ['rol', 'trabajador o direccion.'],
  ['', 'Una persona por fila, a partir de la fila 2 de la hoja Altas. No cambies los nombres de las columnas.'],
];

/** The downloadable workbook: sheet «Altas» (headers only) and sheet «Instrucciones». */
export function altasTemplate() {
  return writeXlsx([
    { name: 'Altas', rows: [[...ALTAS_TEMPLATE.headers]], widths: [32, 16, 16, 32, 14] },
    { name: 'Instrucciones', rows: INSTRUCTIONS, widths: [20, 110] },
  ]);
}
