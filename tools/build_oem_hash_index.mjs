// @ts-check
/**
 * build_oem_hash_index.mjs
 * ---------------------------------------------------------------------------
 * Compilador build-time de tabla hash unidireccional FNV-1a (`public/data/oem_hash_lookup.json`):
 * - Lee `data/oem_lookup_index.json` (6,340 registros).
 * - Filtra filas CSV sucias (comillas escapadas, `& NUT"`, longitud util < 2).
 * - Emite digests hex8 con sal (`smat_dropin_v3:`) y 0 codigos OEM / 0 marcas ajenas en texto plano (`INV-SMAT-SCI-34`).
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const ALLOY_SUFFIX_REGEX = /(A05|A12|A49|A51|R55|R24|R26|R33|C21|C26|U01|S01|SIC|PU|CR27|HVOF|Q)$/i;

function fnv1a32DropInHash(normalizedRoot) {
  const input = `smat_dropin_v3:${String(normalizedRoot || '').toUpperCase().trim()}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function normalizePartTokenTwoStage(rawInput) {
  const cleaned = String(rawInput || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned) {
    const emptyHash = fnv1a32DropInHash('');
    return { cleaned: '', baseRoot: '', alloySuffix: null, directHash: emptyHash, baseHash: emptyHash };
  }
  const directHash = fnv1a32DropInHash(cleaned);
  const suffixMatch = cleaned.match(ALLOY_SUFFIX_REGEX);
  if (suffixMatch && cleaned.length > suffixMatch[1].length + 2) {
    const alloySuffix = suffixMatch[1].toUpperCase();
    const baseRoot = cleaned.slice(0, cleaned.length - alloySuffix.length);
    return { cleaned, baseRoot, alloySuffix, directHash, baseHash: fnv1a32DropInHash(baseRoot) };
  }
  return { cleaned, baseRoot: cleaned, alloySuffix: null, directHash, baseHash: directHash };
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SITE_ROOT = path.resolve(__dirname, '..');
const SOURCE_PATH = path.join(SITE_ROOT, 'data', 'oem_lookup_index.json');
const OUTPUT_DIR = path.join(SITE_ROOT, 'public', 'data');
const OUTPUT_PATH = path.join(OUTPUT_DIR, 'oem_hash_lookup.json');

const SKUS = Object.freeze([
  'SMAT-PUMP-IMP-AH',       // 0
  'SMAT-PUMP-LINERS-AH',    // 1
  'SMAT-PUMP-EXPELLER-KIT', // 2
  'SMAT-PUMP-BRG-005M',     // 3
  'SMAT-PUMP-VERT-SP',      // 4
  'SMAT-PUMP-WETKIT-554',   // 5
]);

const MATERIALS = Object.freeze(['A05', 'A49', 'R55', 'C21', 'U01', 'SIC']);
const SIZES = Object.freeze(['', '1.5x1', '3x2', '4x3', '6x4', '8x6', '10x8', '12x10', '14x12']);
const BANNED_OEM_BRANDS = ['warman', 'metso', 'denver', 'outotec'];

function resolveSkuIndex(zoneRaw, seriesRaw) {
  const z = String(zoneRaw || '').trim().toUpperCase();
  const s = String(seriesRaw || '').trim().toUpperCase();
  if (z === 'COLUMN ASSEMBLY' || /^(SP|SV)/.test(s)) return 4;
  if (z === 'IMPELLER') return 0;
  if (z === 'LINERS') return 1;
  if (z === 'SEALS & PACKING') return 2;
  if (z === 'BEARING ASSEMBLY' || z === 'BEARING COMPONENTS' || z === 'DRIVE END ASSEMBLY') return 3;
  return 5;
}

function resolveMaterialIndex(suffixRaw, descRaw, modelRaw) {
  const combined = `${suffixRaw || ''} ${descRaw || ''} ${modelRaw || ''}`.toUpperCase();
  if (/\bA49\b/.test(combined)) return 1;
  if (/\bR55\b|\bR24\b|\bR26\b|\bR33\b|RUBBER|ELAST/.test(combined)) return 2;
  if (/\bC21\b|\bC26\b|CERAM/.test(combined)) return 3;
  if (/\bU01\b|\bPU\b|POLYURETH/.test(combined)) return 4;
  if (/\bSIC\b/.test(combined)) return 5;
  return 0;
}

function resolveSizeIndex(seriesRaw, modelRaw) {
  const s = String(seriesRaw || '').trim().toUpperCase();
  const m = String(modelRaw || '').trim().toUpperCase();
  const src = `${s} ${m}`;
  if (/1\.5\/1|1\.5X1|^BA/.test(src)) return 1;
  if (/3\/2|3X2|^CA/.test(src)) return 2;
  if (/4\/3|4X3|^DA/.test(src)) return 3;
  if (/6\/4|6X4|^EA/.test(src)) return 4;
  if (/8\/6|8X6|^FA/.test(src)) return 5;
  if (/10\/8|10X8|^GA/.test(src)) return 6;
  if (/12\/10|12X10|^HA/.test(src)) return 7;
  if (/14\/12|14X12/.test(src)) return 8;
  return 0;
}

function main() {
  if (!fs.existsSync(SOURCE_PATH)) {
    throw new Error(`No existe fuente OEM en ${SOURCE_PATH}`);
  }
  const rawJson = JSON.parse(fs.readFileSync(SOURCE_PATH, 'utf8'));
  const rawEntries = Array.isArray(rawJson.entries) ? rawJson.entries : [];

  /** @type {Record<string, [number, number, number]>} */
  const entriesMap = {};
  let cleanRecords = 0;
  let droppedDirty = 0;

  for (const row of rawEntries) {
    const rawCode = String(row?.c || '').trim();
    const cleanedAlnum = rawCode.replace(/[^A-Za-z0-9]/g, '');
    if (!rawCode || /^["&]/.test(rawCode) || rawCode.includes('"') || cleanedAlnum.length < 3) {
      droppedDirty += 1;
      continue;
    }
    cleanRecords += 1;
    const stage = normalizePartTokenTwoStage(rawCode);
    const skuIdx = resolveSkuIndex(row.z, row.s);
    const matIdx = resolveMaterialIndex(stage.alloySuffix, row.d, row.m);
    const sizeIdx = resolveSizeIndex(row.s, row.m);

    if (stage.directHash && !entriesMap[stage.directHash]) {
      entriesMap[stage.directHash] = [skuIdx, matIdx, sizeIdx];
    }
    if (stage.baseRoot && stage.baseRoot.length >= 3 && !entriesMap[stage.baseHash]) {
      entriesMap[stage.baseHash] = [skuIdx, 0, sizeIdx];
    }
  }

  const outPayload = {
    schema: 'oem-hash-v1',
    salt_id: 'smat_dropin_v3',
    source_records_clean: cleanRecords,
    source_records_dropped: droppedDirty,
    count: Object.keys(entriesMap).length,
    skus: SKUS,
    materials: MATERIALS,
    sizes: SIZES,
    entries: entriesMap,
  };

  const serialized = JSON.stringify(outPayload);
  const lowerCheck = serialized.toLowerCase();
  for (const banned of BANNED_OEM_BRANDS) {
    if (lowerCheck.includes(banned)) {
      throw new Error(`INV-SMAT-SCI-34 violado: token prohibido '${banned}' en ${OUTPUT_PATH}`);
    }
  }
  if (serialized.includes('E4147') || serialized.includes('GREASE CUP')) {
    throw new Error(`INV-SMAT-SCI-34 violado: texto OEM crudo detectado en ${OUTPUT_PATH}`);
  }

  // Sanity digest check for E4147
  const sampleDigest = fnv1a32DropInHash('E4147');
  if (!entriesMap[sampleDigest]) {
    throw new Error(`Sanity check E4147 (${sampleDigest}) ausente en indice compilado`);
  }

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, serialized, 'utf8');
  console.log(`[build_oem_hash_index] OK clean=${cleanRecords} dropped=${droppedDirty} hashes=${outPayload.count} bytes=${Buffer.byteLength(serialized)} -> public/data/oem_hash_lookup.json`);

  // Stamp deterministic build hash into public/sw.js (H09: zero stale static cache)
  const swPath = path.join(SITE_ROOT, 'public', 'sw.js');
  if (fs.existsSync(swPath)) {
    const catalogRaw = fs.existsSync(path.join(SITE_ROOT, 'data', 'quick_checkout_Catalog.json'))
      ? fs.readFileSync(path.join(SITE_ROOT, 'data', 'quick_checkout_Catalog.json'), 'utf8')
      : '';
    const buildHash = crypto.createHash('sha256').update(serialized).update(catalogRaw).digest('hex').slice(0, 8);
    const swSrc = fs.readFileSync(swPath, 'utf8');
    const stamped = swSrc.replace(/const CACHE_NAME = 'smat-pwa-[^']+';/, `const CACHE_NAME = 'smat-pwa-${buildHash}';`);
    if (stamped !== swSrc) {
      fs.writeFileSync(swPath, stamped, 'utf8');
      console.log(`[build_oem_hash_index] Stamped SW CACHE_NAME = smat-pwa-${buildHash}`);
    }
  }
}

main();
