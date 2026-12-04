// @ts-check
/**
 * bomPasteParser.js
 * ---------------------------------------------------------------------------
 * Parser tolerante (BOM UTF-8, TSV Excel/SAP, CSV y texto libre) para el carril
 * Fast-Lane de Reorden B2B SKU / Drop-In en /cotizar/ (D5-V55 / ERG-SMAT-008/009).
 * Patron inspirado en `sandeshbagmare/columncheck`.
 */

import { searchBilingualCatalogMatches } from './catalogOmniboxSearch.js';
import { lookupOemHashSync, verifyDropInEquivalence } from './dropInEquivalenceGuard.js';
import { getQuickProductBySlugOrAlias } from './quickProductsCatalog.js';
import { parseUrlContextParams } from './urlContextAndPartCodeParser.js';

function parseLineTokens(line) {
  const sep = line.includes('\t') ? /\t+/ : (line.includes(';') ? /;+/ : (line.includes(',') ? /,+|\s+/ : /\s+/));
  const cols = line.split(sep).map((c) => c.trim()).filter(Boolean);
  if (cols.length === 0) return null;

  // Ignora cabeceras comunes de Excel/SAP
  const joinedLower = cols.join(' ').toLowerCase();
  if (/^(sku|codigo|código|material|part|qty|cantidad)\b/.test(joinedLower) && cols.length <= 3) {
    return null;
  }

  let codeToken = cols[0];
  let qty = 1;
  let variantHint = '';

  // Soporta "4x E4147 A05", "4x SMAT-...", "SMAT-... x 4", "E4147 A05 x 4" y tablas TSV/CSV
  const xPrefix = line.match(/^\s*(\d+)\s*[xX*]\s*([A-Za-z0-9._\-/]+)(?:\s+([A-Za-z0-9._\-/]+))?(?:\s+([A-Za-z0-9._\-/]+))?\s*$/);
  const xSuffix = line.match(/^\s*([A-Za-z0-9._\-/]+)(?:\s+([A-Za-z0-9._\-/]+))?\s*[xX*]\s*(\d+)\s*$/);
  if (xPrefix) {
    qty = Number(xPrefix[1]);
    codeToken = xPrefix[2];
    variantHint = [xPrefix[3], xPrefix[4]].filter(Boolean).join(' ').trim();
  } else if (xSuffix) {
    codeToken = xSuffix[1];
    variantHint = xSuffix[2] ? String(xSuffix[2]).trim() : '';
    qty = Number(xSuffix[3]);
  } else if (cols.length >= 2) {
    const maybeLastQty = Number(String(cols[cols.length - 1]).replace(/[^\d]/g, ''));
    const maybeFirstQty = Number(String(cols[0]).replace(/[^\d]/g, ''));
    if (Number.isFinite(maybeLastQty) && maybeLastQty > 0 && /^\d+$/.test(cols[cols.length - 1])) {
      qty = maybeLastQty;
      codeToken = cols[0];
      variantHint = cols.slice(1, -1).join(' ').trim();
    } else if (/^\d+$/.test(cols[0]) && Number.isFinite(maybeFirstQty) && maybeFirstQty > 0) {
      qty = maybeFirstQty;
      codeToken = cols[1];
      variantHint = cols.slice(2).join(' ').trim();
    }
  }

  return {
    rawLine: line,
    codeToken: String(codeToken || '').trim(),
    variantHint,
    qty: Math.max(1, Math.min(999, Math.round(qty || 1))),
  };
}

/**
 * Parsea texto pegado desde Excel, SAP o WhatsApp hacia partidas listas para Bandeja.
 * @param {string} rawText
 */
export function parseBomPasteInput(rawText = '') {
  const cleaned = String(rawText || '').replace(/^\uFEFF/, '');
  const rawLines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const matched = [];
  const unmatched = [];

  for (const line of rawLines) {
    const parsed = parseLineTokens(line);
    if (!parsed || !parsed.codeToken) continue;

    const directSku = /** @type {Record<string, any> | null} */ (getQuickProductBySlugOrAlias(parsed.codeToken));
    if (directSku) {
      matched.push({
        skuId: directSku.id,
        qty: parsed.qty,
        source: 'SKU_CANONICAL',
        nameEs: directSku.name_es || directSku.title_es || directSku.id,
        nameEn: directSku.name_en || directSku.title_en || directSku.id,
        unitWeightKg: Number.isFinite(Number(directSku.mass_kg ?? directSku.weight_kg)) && Number(directSku.mass_kg ?? directSku.weight_kg) > 0
          ? Number(directSku.mass_kg ?? directSku.weight_kg)
          : null,
        circuit: directSku.circuit || directSku.vertical || 'bombeo',
      });
      continue;
    }

    const combinedToken = parsed.variantHint ? `${parsed.codeToken}${parsed.variantHint}` : parsed.codeToken;
    const dropIn = verifyDropInEquivalence(combinedToken) || verifyDropInEquivalence(parsed.codeToken);
    const dropInSkuId = dropIn?.canonicalSkuId || dropIn?.smatSkuId || '';
    if (dropIn?.matched && dropInSkuId) {
      const linked = /** @type {Record<string, any> | null} */ (getQuickProductBySlugOrAlias(dropInSkuId));
      matched.push({
        skuId: linked?.id || dropInSkuId,
        atomicCode: dropIn.atomicCode || parsed.codeToken.toUpperCase(),
        material: dropIn.alloyCode || parsed.variantHint || linked?.default_material || 'A05',
        qty: parsed.qty,
        source: 'DROP_IN_EQUIVALENCE',
        nameEs: linked?.name_es || linked?.title_es || dropIn.titleEs || dropInSkuId,
        nameEn: linked?.name_en || linked?.title_en || dropIn.titleEn || dropInSkuId,
        unitWeightKg: Number.isFinite(Number(linked?.mass_kg ?? linked?.weight_kg)) && Number(linked?.mass_kg ?? linked?.weight_kg) > 0
          ? Number(linked?.mass_kg ?? linked?.weight_kg)
          : null,
        circuit: linked?.vertical || 'bombeo',
      });
      continue;
    }

    const oemHashed = lookupOemHashSync(combinedToken) || lookupOemHashSync(parsed.codeToken);
    if (oemHashed && oemHashed.matched && oemHashed.skuId) {
      const linkedOem = /** @type {Record<string, any> | null} */ (getQuickProductBySlugOrAlias(oemHashed.skuId));
      matched.push({
        skuId: linkedOem?.id || oemHashed.skuId,
        atomicCode: parsed.codeToken.toUpperCase(),
        material: oemHashed.material || parsed.variantHint || linkedOem?.default_material || 'A05',
        size: oemHashed.size || '',
        qty: parsed.qty,
        source: 'OEM_HASH_INDEX',
        nameEs: linkedOem?.name_es || linkedOem?.title_es || oemHashed.skuId,
        nameEn: linkedOem?.name_en || linkedOem?.title_en || oemHashed.skuId,
        unitWeightKg: null,
        circuit: linkedOem?.vertical || 'bombeo',
      });
      continue;
    }

    const smatDecoded = parseUrlContextParams(`?codigo=${encodeURIComponent(parsed.codeToken)}`);
    if (smatDecoded?.decodedPart) {
      matched.push({
        skuId: smatDecoded.decodedPart.recommendedSkuId || 'SMAT-PUMP-6X4-WETKIT',
        atomicCode: smatDecoded.decodedPart.atomicCode || parsed.codeToken.toUpperCase(),
        qty: parsed.qty,
        source: 'SMAT_PART_CODE',
        nameEs: smatDecoded.decodedPart.roleEs || parsed.codeToken,
        nameEn: smatDecoded.decodedPart.roleEn || parsed.codeToken,
        unitWeightKg: null,
        circuit: smatDecoded.circuit || 'bombeo',
      });
      continue;
    }

    // 4. Búsqueda bilingüe ES/EN por código BOM de cajas, tornillería E62 o nombre OC en inglés/español
    const cleanedDesc = line.replace(/\b\d+\s*(?:pzas?|pcs?|ea|units?)?\s*$/i, '').trim();
    const { items: bilingHits } = searchBilingualCatalogMatches(parsed.codeToken.length >= 3 ? parsed.codeToken : cleanedDesc, 'es');
    const bomExact = bilingHits.find(
      (h) => h.code === parsed.codeToken.toUpperCase() || (cleanedDesc.length >= 4 && !/unknown|invalid/i.test(cleanedDesc))
    );
    if (bomExact) {
      matched.push({
        skuId: bomExact.kind === 'sku' ? bomExact.code : 'SMAT-PUMP-WETKIT-554',
        atomicCode: bomExact.kind === 'atomic' ? bomExact.code : undefined,
        qty: parsed.qty,
        source: 'BOM_BILINGUAL_MATCH',
        nameEs: bomExact.titleEs || bomExact.title,
        nameEn: bomExact.titleEn || bomExact.title,
        unitWeightKg: Number.isFinite(Number(bomExact.weightKg)) && Number(bomExact.weightKg) > 0
          ? Number(bomExact.weightKg)
          : null,
        circuit: bomExact.circuit || 'bombeo',
      });
      continue;
    }

    unmatched.push(parsed.rawLine);
  }

  const totalUnits = matched.reduce((acc, row) => acc + row.qty, 0);
  return { matched, unmatched, totalUnits, lineCount: rawLines.length };
}
