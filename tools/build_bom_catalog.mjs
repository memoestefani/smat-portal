// tools/build_bom_catalog.mjs — Generador Determinista SSOT BOM-First (SLICE-BOM-A05 / D01-D04)
// Compila Excel BOM reales + Inventario de Cajas + Tornilleria + Catalogo de Equipos + Indice CSV OEM ->
//   1) data/bom_catalog.json (SSOT único con átomos indivisibles Serie × Posición × Material único)
//   2) data/oem_lookup_index.json (Índice compacto de referencia bajo pedido, 0 precios, 0 marcas OEM)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');
const BOM_DIR = path.resolve(SITE_ROOT, '..', '..', '2_smat', 'BOM_bombas');
const CSV_PATH = path.resolve(SITE_ROOT, '..', '..', '2_smat', 'ideas', 'catalogo', 'Warman_Parts_2000_completo.csv');
const ATOMIC_PARTS_PATH = path.join(SITE_ROOT, 'data', 'atomic_parts.json');
const QUICK_CATALOG_PATH = path.join(SITE_ROOT, 'data', 'quick_checkout_Catalog.json');
const OUT_BOM_PATH = path.join(SITE_ROOT, 'data', 'bom_catalog.json');
const OUT_OEM_INDEX_PATH = path.join(SITE_ROOT, 'data', 'oem_lookup_index.json');

const SERIES_FILE = path.join(BOM_DIR, 'BOM_Warman_AH_3x2_a_8x6_con_baleros.xlsx');
const PARTS_FILE = path.join(BOM_DIR, 'warman_ah_partes (2).xlsx');

const OEM_SANITIZE_MAP = [
  [/\bwarman\b/gi, 'Serie AH'],
  [/\bweir\b/gi, 'Estándar AH'],
  [/\balphaflo\b/gi, 'Estándar AH'],
  [/\bmetso\b/gi, 'Línea Minera'],
  [/\boutotec\b/gi, 'Línea Flotación'],
  [/\bdenver\b/gi, 'SP'],
  [/\btyler\b/gi, 'ASTM E11'],
  [/\bro[\s_-]?tap\b|\brotap\b/gi, 'Tamizador Mecánico ASTM'],
  [/\bestemon\b|\bshibo\b|\bxkj\b|\ballpumpscn\b|\bpinnxun\b|\badvantech\b/gi, 'SMAT'],
  [/\brodete\b/gi, 'impulsor'],
  [/\bgarganta\b/gi, 'cuello de succión'],
  [/\btaller\b/gi, 'almacén industrial'],
  [/\bworkshop\b/gi, 'industrial facility'],
  [/\$\s*[0-9]+(?:[.,][0-9]+)?/g, '']
];

const OEM_SANITIZE_MAP_EN = [
  [/\bwarman\b/gi, 'AH Series'],
  [/\bweir\b/gi, 'AH Standard'],
  [/\balphaflo\b/gi, 'AH Standard'],
  [/\bmetso\b/gi, 'Mining Line'],
  [/\boutotec\b/gi, 'Flotation Line'],
  [/\bdenver\b/gi, 'SP'],
  [/\btyler\b/gi, 'ASTM E11'],
  [/\bro[\s_-]?tap\b|\brotap\b/gi, 'ASTM Sieve Shaker'],
  [/\bestemon\b|\bshibo\b|\bxkj\b|\ballpumpscn\b|\bpinnxun\b|\badvantech\b/gi, 'SMAT'],
  [/\brodete\b/gi, 'impeller'],
  [/\bgarganta\b/gi, 'throatbush'],
  [/\btaller\b/gi, 'industrial facility'],
  [/\bworkshop\b/gi, 'industrial facility'],
  [/\$\s*[0-9]+(?:[.,][0-9]+)?/g, '']
];

function sanitizeBomText(value, lang = 'es') {
  let out = String(value ?? '').replace(/\s+/g, ' ').trim();
  const map = lang === 'en' ? OEM_SANITIZE_MAP_EN : OEM_SANITIZE_MAP;
  for (const [re, rep] of map) {
    out = out.replace(re, rep);
  }
  return out.replace(/\s+/g, ' ').trim();
}

function decodeXmlEntities(text) {
  return String(text || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

/**
 * Lector ZIP minimalista usando `node:zlib` sin dependencias externas.
 */
function readZipEntries(filePath) {
  const buf = fs.readFileSync(filePath);
  const entries = new Map();
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65558); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error(`ZIP EOCD no encontrado en ${filePath}`);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  const cdCount = buf.readUInt16LE(eocdOffset + 10);
  let pos = cdOffset;
  for (let idx = 0; idx < cdCount; idx += 1) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const lfhOffset = buf.readUInt32LE(pos + 42);
    const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;

    if (buf.readUInt32LE(lfhOffset) !== 0x04034b50) continue;
    const lfhNameLen = buf.readUInt16LE(lfhOffset + 26);
    const lfhExtraLen = buf.readUInt16LE(lfhOffset + 28);
    const dataStart = lfhOffset + 30 + lfhNameLen + lfhExtraLen;
    const rawSlice = buf.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? rawSlice : method === 8 ? zlib.inflateRawSync(rawSlice) : null;
    if (data) entries.set(name, data.toString('utf8'));
  }
  return entries;
}

function parseSharedStrings(xmlText) {
  if (!xmlText) return [];
  const out = [];
  const siRe = /<si[^>]*>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siRe.exec(xmlText)) !== null) {
    const inner = m[1];
    let txt = '';
    const tRe = /<t[^>]*>([\s\S]*?)<\/t>/g;
    let tm;
    while ((tm = tRe.exec(inner)) !== null) {
      txt += decodeXmlEntities(tm[1]);
    }
    out.push(txt);
  }
  return out;
}

function colRefToIndex(ref) {
  const letters = String(ref || '').replace(/[^A-Z]/gi, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i += 1) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

function parseWorksheetRows(sheetXml, sharedStrings) {
  const rows = [];
  const rowRe = /<row[^>]*>([\s\S]*?)<\/row>/g;
  let rm;
  while ((rm = rowRe.exec(sheetXml)) !== null) {
    const rowArr = [];
    const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cm;
    while ((cm = cellRe.exec(rm[1])) !== null) {
      const attrs = cm[1];
      const body = cm[2];
      const rMatch = /\br="([A-Z]+\d+)"/i.exec(attrs);
      const tMatch = /\bt="([^"]+)"/i.exec(attrs);
      const colIdx = rMatch ? colRefToIndex(rMatch[1]) : rowArr.length;
      const cType = tMatch ? tMatch[1] : '';
      let val = '';
      const vMatch = /<v>([\s\S]*?)<\/v>/.exec(body);
      if (vMatch) {
        val = cType === 's' ? (sharedStrings[Number(vMatch[1])] ?? '') : decodeXmlEntities(vMatch[1]);
      } else {
        const isMatch = /<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>[\s\S]*?<\/is>/.exec(body);
        if (isMatch) val = decodeXmlEntities(isMatch[1]);
      }
      while (rowArr.length <= colIdx) rowArr.push('');
      rowArr[colIdx] = String(val ?? '').trim();
    }
    if (rowArr.some((v) => v !== '')) rows.push(rowArr);
  }
  return rows;
}

function readXlsxWorkbook(filePath) {
  const entries = readZipEntries(filePath);
  const shared = parseSharedStrings(entries.get('xl/sharedStrings.xml'));
  const wbXml = entries.get('xl/workbook.xml') || '';
  const relsXml = entries.get('xl/_rels/workbook.xml.rels') || '';

  const relMap = new Map();
  const relRe = /<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g;
  let rm;
  while ((rm = relRe.exec(relsXml)) !== null) {
    relMap.set(rm[1], rm[2].replace(/^\/?/, 'xl/').replace(/^xl\/xl\//, 'xl/'));
  }

  const sheets = {};
  const sheetRe = /<sheet\b[^>]*name="([^"]+)"[^>]*r:id="([^"]+)"/g;
  let sm;
  while ((sm = sheetRe.exec(wbXml)) !== null) {
    const name = decodeXmlEntities(sm[1]);
    const target = relMap.get(sm[2]);
    if (target && entries.has(target)) {
      sheets[name] = parseWorksheetRows(entries.get(target), shared);
    }
  }
  return sheets;
}

function normalizeSearchToken(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeZone(rawZone, rawPiece = '') {
  const z = normalizeSearchToken(rawZone);
  const p = normalizeSearchToken(rawPiece);
  if (p.includes('tornill') || p.includes('bolt') || p.includes('screw') || p.includes('stud') || z.includes('tornill')) {
    return 'Tornillería';
  }
  if (z.includes('frame') || p.includes('bearing') || p.includes('balero') || p.includes('shaft') || p.includes('base') || p.includes('housing')) {
    return 'Frame / Baleros';
  }
  if (z.includes('sello') || p.includes('expeller') || p.includes('gland') || p.includes('sleeve') || p.includes('lantern') || p.includes('camisa')) {
    return 'Sello';
  }
  if (z.includes('carcasa') || p.includes('cover plate') || p.includes('frame plate') || p.includes('tapa')) {
    if (p.includes('liner')) return 'Desgaste';
    return 'Carcasa';
  }
  return 'Desgaste';
}

function resolveClosedMaterialClass(partCode, rawMaterial, partName) {
  const code = String(partCode || '').toUpperCase();
  const mat = String(rawMaterial || '').toUpperCase();
  const piece = String(partName || '').toLowerCase();

  // Regla D03 inviolable: Expeller / Expeller Ring / Gland / Lantern Ring NUNCA son elastómeros.
  if (piece.includes('expeller') || piece.includes('expulsor') || code.includes('028') || code.includes('029')) {
    return { material_code: mat.includes('A49') ? 'A49' : 'A05', material_class: 'EXPELLER_DRY_SEAL', family: 'METAL' };
  }
  if (piece.includes('sleeve') || piece.includes('camisa') || code.includes('075')) {
    return {
      material_code: code.includes('C21') || mat.includes('C21') ? 'C21' : '420',
      material_class: 'CERAMIC_OR_STAINLESS_SLEEVE',
      family: 'METAL'
    };
  }
  if (piece.includes('lantern') || piece.includes('gland') || code.includes('063') || code.includes('044')) {
    return { material_code: mat.includes('C21') ? 'C21' : 'D21', material_class: 'SAE4140_DUCTILE_IRON', family: 'METAL' };
  }
  if (code.includes('E62') || mat.includes('E62')) {
    return { material_code: 'E62', material_class: 'FASTENER_E62_STEEL', family: 'FASTENER' };
  }
  if (piece.includes('bearing') || piece.includes('balero') || code.includes('005') || code.includes('009') || code.includes('008')) {
    return { material_code: mat.includes('C21') ? 'C21' : 'SAE4140', material_class: 'SAE4140_DUCTILE_IRON', family: 'BEARING_FRAME' };
  }
  if (code.includes('R55') || mat.includes('R55') || mat.includes('HULE') || mat.includes('RUBBER') || piece.includes('cover plate liner') || piece.includes('frame plate liner') || code.includes('017') || code.includes('018') || code.includes('036')) {
    return { material_code: 'R55', material_class: 'R55_ELASTOMER', family: 'ELASTOMER' };
  }
  if (code.includes('U01') || mat.includes('U01') || mat.includes('PU') || mat.includes('POLIURETANO')) {
    return { material_code: 'PU', material_class: 'PU_URETHANE', family: 'ELASTOMER' };
  }
  if (mat.includes('A49') || code.includes('A49')) {
    return { material_code: 'A49', material_class: 'A49_ALLOY', family: 'METAL' };
  }
  if (mat.includes('D21') || code.includes('D21') || mat.includes('G01') || code.includes('G01') || piece.includes('cover plate') || piece.includes('frame plate') || piece === 'base') {
    return { material_code: code.includes('D21') || mat.includes('D21') ? 'D21' : 'G01', material_class: 'SAE4140_DUCTILE_IRON', family: 'METAL' };
  }
  return { material_code: 'A05', material_class: 'A05_METAL', family: 'METAL' };
}

const BILINGUAL_PART_ALIASES = [
  [/impeller|impulsor/i, 'Impulsor Cerrado', 'Closed Slurry Impeller', ['impeller', 'impulsor', 'slurry pump impeller', '5 alabes']],
  [/throat\s*bush|cuello/i, 'Cuello de Succión (Throat Bush)', 'Throat Bush / Suction Liner', ['throat bush', 'throatbush', 'throat bushing', 'cuello de succion', 'cuello succion']],
  [/cover plate liner|forro de tapa/i, 'Forro Tapa de Succión (Cover Plate Liner)', 'Cover Plate Liner (CPL)', ['cover plate liner', 'cover liner', 'enlainado', 'cpl', 'forro tapa succion']],
  [/frame plate liner insert/i, 'Inserto Plato Posterior (Frame Plate Liner Insert)', 'Frame Plate Liner Insert (FPLI)', ['frame plate liner insert', 'fpli', 'inserto plato posterior', 'plato posterior']],
  [/frame plate liner/i, 'Forro Plato Posterior (Frame Plate Liner)', 'Frame Plate Liner (FPL)', ['frame plate liner', 'fpl', 'enlainado', 'forro plato posterior']],
  [/volute/i, 'Voluta / Carcasa Interior (Volute Liner)', 'Volute Liner / Casing', ['volute', 'voluta', 'volute liner', 'carcasa interior']],
  [/cover plate/i, 'Tapa de Succión (Cover Plate)', 'Cover Plate', ['cover plate', 'tapa de succion', 'tapa succion']],
  [/frame plate/i, 'Plato de Armazón (Frame Plate)', 'Frame Plate', ['frame plate', 'plato armazon', 'plato posterior carcasa']],
  [/expeller ring|anillo expulsor/i, 'Anillo Expulsor Metálico (Expeller Ring)', 'Metallic Expeller Ring', ['expeller ring', 'anillo expulsor', 'sello seco']],
  [/expeller/i, 'Expulsor Centrífugo Metálico (Expeller)', 'Metallic Centrifugal Expeller', ['expeller', 'expulsor', 'sello centrifugo']],
  [/shaft sleeve|camisa/i, 'Camisa Protectora de Flecha (Shaft Sleeve)', 'Shaft Sleeve', ['shaft sleeve', 'camisa de flecha', 'casquillo flecha']],
  [/bearing assembly|cartucho/i, 'Conjunto de Rodamientos (Bearing Assembly)', 'Bearing Assembly Cartridge', ['bearing assembly', 'cartucho rodamientos', 'caja baleros']],
  [/balero|bearing(?!.*housing|.*sleeve|.*assembly)/i, 'Balero / Rodamiento (Bearing)', 'Tapered Roller Bearing', ['balero', 'baleros', 'bearing', 'rodamiento']],
  [/screw|bolt|stud|tornill|esparrago/i, 'Tornillería Métrica Grado E62', 'E62 Metric Fastener Hardware', ['tornilleria', 'tornillo', 'bolt', 'stud', 'adjusting screw', 'e62']]
];

function buildBilingualLabelsAndAliases(partCode, rawName, seriesLabel, materialCode) {
  const cleanRaw = sanitizeBomText(rawName);
  let esLabel = cleanRaw;
  let enLabel = cleanRaw;
  const aliases = new Set([
    normalizeSearchToken(partCode),
    normalizeSearchToken(cleanRaw),
    normalizeSearchToken(seriesLabel),
    normalizeSearchToken(materialCode),
    'slurry pump',
    'bomba de lodos',
    'refacciones bombas para lodos'
  ]);
  for (const [re, esName, enName, extraAliases] of BILINGUAL_PART_ALIASES) {
    if (re.test(cleanRaw)) {
      esLabel = `${esName} ${seriesLabel}`.trim();
      enLabel = `${enName} ${seriesLabel}`.trim();
      for (const a of extraAliases) aliases.add(a);
      break;
    }
  }
  return { es_label: esLabel, en_label: enLabel, search_aliases: [...aliases].filter(Boolean) };
}

function buildCompactOemIndex() {
  if (!fs.existsSync(CSV_PATH)) {
    return { schema_version: 'oem-lookup-v1', total_entries: 0, entries: [] };
  }
  const content = fs.readFileSync(CSV_PATH, 'utf8');
  const lines = content.split(/\r?\n/);
  const map = new Map();
  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    // CSV rápido sin precios (las columnas finales son peso y 2 precios; nunca los leemos).
    const cols = line.split(',');
    if (cols.length < 13) continue;
    const partNo = sanitizeBomText(cols[12] || '').toUpperCase();
    if (!partNo || map.has(partNo)) continue;
    const series = sanitizeBomText(cols[5] || 'AH');
    const section = sanitizeBomText(cols[10] || 'GENERAL');
    const desc = sanitizeBomText(cols[11] || '');
    const model = sanitizeBomText(cols[2] || '').replace(/\b(A05|A49|R55|S01)\b/g, '$1').slice(0, 48);
    map.set(partNo, {
      c: partNo,
      s: series,
      z: section,
      d: desc,
      m: model
    });
  }
  const entries = [...map.values()].sort((a, b) => a.c.localeCompare(b.c));
  return {
    schema_version: 'oem-lookup-v1',
    note: 'Índice compacto de referencia bajo pedido Durango. Cero precios y cero marcas OEM.',
    total_entries: entries.length,
    entries
  };
}

export function buildBomCatalogArtifacts() {
  const atomicExisting = JSON.parse(fs.readFileSync(ATOMIC_PARTS_PATH, 'utf8'));
  const quickExisting = JSON.parse(fs.readFileSync(QUICK_CATALOG_PATH, 'utf8'));

  const existingByCode = new Map(
    atomicExisting.map((item) => [String(item.part_number || item.code).toUpperCase(), item])
  );

  const seriesWb = readXlsxWorkbook(SERIES_FILE);
  const partsWb = readXlsxWorkbook(PARTS_FILE);

  // 1. Inventario por caja (C1..C11)
  const inventoryMap = new Map();
  for (const row of (partsWb.Inventario || []).slice(3)) {
    const [box, rawCode, , , stockRaw, , pieze, appliesTo, matRaw, zoneRaw] = row;
    const code = sanitizeBomText(rawCode).toUpperCase();
    if (!code) continue;
    const stock = Number(stockRaw) || 0;
    inventoryMap.set(code, {
      box: sanitizeBomText(box),
      stock,
      applies_to: sanitizeBomText(appliesTo),
      material: sanitizeBomText(matRaw),
      zone: sanitizeBomText(zoneRaw),
      piece: sanitizeBomText(pieze)
    });
  }

  // 2. Tornillería E62 exacta (diámetro + largo mm)
  const fastenerMap = new Map();
  for (const row of (partsWb.Tornilleria || []).slice(2)) {
    const [rawCode, diam, lenMm, piece, includes, pump, qty] = row;
    const code = sanitizeBomText(rawCode).toUpperCase();
    if (!code) continue;
    fastenerMap.set(code, {
      diameter: sanitizeBomText(diam),
      length_mm: lenMm ? Number(lenMm) : null,
      includes: sanitizeBomText(includes),
      pump: sanitizeBomText(pump),
      qty_typical: Number(qty) || 1
    });
  }

  // 3. Construcción de átomos indivisibles (Serie × Posición × Material Único)
  const atomMap = new Map();
  const seriesNodes = [];
  const targetSeriesSheets = ['3-2 C-AH', '4-3 C-AH', '4-3 D-AH', '6-4 D-AH', '6-4 E-AH', '8-6 E-AH', '8-6 F-AH'];

  for (const sName of targetSeriesSheets) {
    const rows = seriesWb[sName] || [];
    const zoneRefs = [];
    for (const row of rows.slice(3)) {
      const [rawCode, qtyRaw, rawPiece, rawMat, rawZone, rawNotes] = row;
      const code = sanitizeBomText(rawCode).replace(/\s+/g, '').toUpperCase();
      if (!code || !qtyRaw) continue;
      const pieceClean = sanitizeBomText(rawPiece);
      const { material_code, material_class, family } = resolveClosedMaterialClass(code, rawMat, pieceClean);
      const zone = normalizeZone(rawZone, pieceClean);
      const isFastener = family === 'FASTENER';
      const inv = inventoryMap.get(code) || null;
      const fast = fastenerMap.get(code) || null;
      const ex = existingByCode.get(code) || null;
      const atomKey = `${code}__${material_code}`;

      const { es_label, en_label, search_aliases } = buildBilingualLabelsAndAliases(code, pieceClean, sName, material_code);
      if (!atomMap.has(atomKey)) {
        atomMap.set(atomKey, {
          atom_id: atomKey,
          code: code.toLowerCase(),
          part_number: code,
          series_list: [sName],
          zone,
          material_code,
          material_class,
          material_family: family,
          is_fastener: isFastener,
          diameter: fast?.diameter || '',
          length_mm: fast?.length_mm ?? null,
          includes_hardware: fast?.includes || '',
          es_label,
          en_label,
          notes_es: sanitizeBomText(rawNotes),
          qty_per_pump: Number(qtyRaw) || 1,
          availability_box: inv?.box || (ex ? 'Durango Stock' : 'Bajo Pedido'),
          stock_units_durango: inv ? inv.stock : (ex?.physical_stock_durango_units ?? 0),
          availability_regime: inv || ex ? 'stock_durango' : 'bajo_pedido',
          weight_kg: ex?.weight_kg ?? null,
          photo_webp: ex?.photo_webp || `/images/partes/${code.toLowerCase()}.webp`,
          has_dedicated_pdp: Boolean(ex),
          search_aliases
        });
      } else {
        const existingAtom = atomMap.get(atomKey);
        if (!existingAtom.series_list.includes(sName)) {
          existingAtom.series_list.push(sName);
        }
      }
      zoneRefs.push({ atom_id: atomKey, part_number: code, zone, material_code, qty: Number(qtyRaw) || 1 });
    }
    seriesNodes.push({
      series_id: sName,
      frame: sName.split(' ')[1] || sName,
      total_bom_lines: zoneRefs.length,
      zones: [...new Set(zoneRefs.map((z) => z.zone))],
      items: zoneRefs
    });
  }

  // 4. Incorporar filas adicionales de Inventario por Caja (C1..C11) y Serie Vertical 65QV-SP/SPR (D02/D03)
  for (const row of (partsWb.Inventario || []).slice(3)) {
    const [box, rawCode, , , stockRaw, , pieze, appliesTo, matRaw, zoneRaw] = row;
    const code = sanitizeBomText(rawCode).replace(/\s+/g, '').toUpperCase();
    if (!code) continue;
    const pieceClean = sanitizeBomText(pieze || code);
    const { material_code, material_class, family } = resolveClosedMaterialClass(code, matRaw, pieceClean);
    const atomKey = `${code}__${material_code}`;
    const seriesTag = sanitizeBomText(appliesTo) || (code.includes('65QV') ? '65QV-SP/SPR' : 'Serie AH');
    if (!atomMap.has(atomKey)) {
      const zone = code.includes('65QV') ? 'Carcasa' : normalizeZone(zoneRaw, pieceClean);
      const fast = fastenerMap.get(code) || null;
      const ex = existingByCode.get(code) || null;
      const { es_label, en_label, search_aliases } = buildBilingualLabelsAndAliases(code, pieceClean, seriesTag, material_code);
      atomMap.set(atomKey, {
        atom_id: atomKey,
        code: code.toLowerCase(),
        part_number: code,
        series_list: [seriesTag],
        zone,
        material_code,
        material_class,
        material_family: family,
        is_fastener: family === 'FASTENER',
        diameter: fast?.diameter || '',
        length_mm: fast?.length_mm ?? null,
        includes_hardware: fast?.includes || '',
        es_label,
        en_label,
        notes_es: `Caja ${sanitizeBomText(box)} · ${seriesTag}`,
        qty_per_pump: 1,
        availability_box: sanitizeBomText(box) || 'Durango Stock',
        stock_units_durango: Number(stockRaw) || 0,
        availability_regime: 'stock_durango',
        weight_kg: ex?.weight_kg ?? null,
        photo_webp: ex?.photo_webp || `/images/partes/${code.toLowerCase()}.webp`,
        has_dedicated_pdp: Boolean(ex),
        search_aliases
      });
    }
  }

  // Asegurar presencia de todos los átomos existentes de atomic_parts.json (con material único limpio)
  for (const ex of atomicExisting) {
    const code = String(ex.part_number || ex.code).toUpperCase();
    const hasAlready = [...atomMap.values()].some((a) => a.part_number === code);
    if (!hasAlready) {
      const { material_code, material_class, family } = resolveClosedMaterialClass(code, ex.metallurgy, ex.type_es || ex.name_es);
      const atomKey = `${code}__${material_code}`;
      const { es_label, en_label, search_aliases } = buildBilingualLabelsAndAliases(code, ex.name_es, ex.frame, material_code);
      atomMap.set(atomKey, {
        atom_id: atomKey,
        code: String(ex.code).toLowerCase(),
        part_number: code,
        series_list: [ex.frame],
        zone: normalizeZone(ex.type_es, ex.name_es),
        material_code,
        material_class,
        material_family: family,
        is_fastener: false,
        diameter: '',
        length_mm: null,
        includes_hardware: '',
        es_label: sanitizeBomText(ex.name_es || es_label, 'es'),
        en_label: sanitizeBomText(ex.name_en || en_label, 'en'),
        notes_es: sanitizeBomText(ex.summary_es || '', 'es'),
        qty_per_pump: 1,
        availability_box: 'Durango Stock',
        stock_units_durango: ex.physical_stock_durango_units ?? 0,
        availability_regime: ex.availability_regime || 'stock_durango',
        weight_kg: ex.weight_kg ?? null,
        photo_webp: ex.photo_webp,
        has_dedicated_pdp: true,
        search_aliases: [...new Set([...search_aliases, normalizeSearchToken(ex.name_es), normalizeSearchToken(ex.name_en)])]
      });
    }
  }

  // 5. Kits 5:5:4 separados estrictamente por material (D01 + D03)
  const compositeKits = [
    {
      kit_id: 'SMAT-PUMP-WETKIT-554-A05',
      parent_sku_id: 'SMAT-PUMP-WETKIT-554',
      material_code: 'A05',
      material_class: 'A05_METAL',
      title_es: 'Lote Extremo Húmedo 5:5:4 en Alto Cromo 27% (A05) — Gruesos / Abrasión Severa',
      title_en: '5:5:4 High-Chrome 27% (A05) Wet-End Lot — Coarse / Severe Abrasion',
      child_atom_codes: ['E4147', 'E4083', 'D3110', 'D075C21', 'EAM028']
    },
    {
      kit_id: 'SMAT-PUMP-WETKIT-554-R55',
      parent_sku_id: 'SMAT-PUMP-WETKIT-554',
      material_code: 'R55',
      material_class: 'R55_ELASTOMER',
      title_es: 'Lote Extremo Húmedo 5:5:4 Enlainado en Hule Natural R55 — Finos / Flotación',
      title_en: '5:5:4 R55 Natural Rubber Lined Wet-End Lot — Fines / Flotation Duty',
      child_atom_codes: ['C2017MR55', 'C2036MR55', 'F6018R55', 'F6036R55', 'D4018', 'E4132']
    }
  ];

  // 6. Equipos de Proceso (sanitizados sin mezclas ni OEM)
  const processEquipment = quickExisting.map((sku) => ({
    ...sku,
    title_es: sanitizeBomText(sku.title_es, 'es'),
    title_en: sanitizeBomText(sku.title_en, 'en'),
    summary_es: sanitizeBomText(sku.summary_es, 'es'),
    summary_en: sanitizeBomText(sku.summary_en, 'en'),
    compat_short_es: sanitizeBomText(sku.compat_short_es || sku.oem_cross_ref || '', 'es'),
    compat_short_en: sanitizeBomText(sku.compat_short_en || sku.oem_cross_ref || '', 'en'),
    oem_cross_ref: sanitizeBomText(sku.oem_cross_ref || '', 'es'),
    hardness_spec: sanitizeBomText(sku.hardness_spec || '', 'es')
  }));

  const atoms = [...atomMap.values()].sort((a, b) => a.part_number.localeCompare(b.part_number));
  const bomCatalog = {
    schema_version: 'bom-ssot-v1',
    generated_at_iso: new Date().toISOString().slice(0, 10),
    counts: {
      pump_series_count: seriesNodes.length,
      atoms_count: atoms.length,
      warehouse_stock_atoms_count: atoms.filter((a) => a.availability_regime === 'stock_durango').length,
      fasteners_count: atoms.filter((a) => a.is_fastener).length,
      composite_kits_count: compositeKits.length,
      process_skus_count: processEquipment.length
    },
    series: seriesNodes,
    atoms,
    composite_kits: compositeKits,
    process_equipment: processEquipment
  };

  const oemIndex = buildCompactOemIndex();
  return { bomCatalog, oemIndex };
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const { bomCatalog, oemIndex } = buildBomCatalogArtifacts();
  fs.writeFileSync(OUT_BOM_PATH, `${JSON.stringify(bomCatalog, null, 2)}\n`, 'utf8');
  fs.writeFileSync(OUT_OEM_INDEX_PATH, `${JSON.stringify(oemIndex)}\n`, 'utf8');
  console.log(
    `OK [SLICE-BOM-A05] Series=${bomCatalog.counts.pump_series_count}, Atomos=${bomCatalog.counts.atoms_count}, StockCajas=${bomCatalog.counts.warehouse_stock_atoms_count}, Tornilleria=${bomCatalog.counts.fasteners_count}, OemIndex=${oemIndex.total_entries}`
  );
}
