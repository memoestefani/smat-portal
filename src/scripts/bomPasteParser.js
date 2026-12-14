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
import { buildLineKey, resolveCatalogMassKg } from './cartLineResolver.js';
import { mergeCartLineItemsMonotonic } from './requisitionCartCore.js';

function resolveVariantPolicyForSku(skuObj, rawHint = '', explicitSize = '', explicitMat = '') {
  const hintTokens = String(rawHint || '').trim().split(/[\s,;]+/).filter(Boolean);
  const matrixSizes = Array.isArray(skuObj?.variant_matrix?.sizes) ? skuObj.variant_matrix.sizes : [];
  const materials = Array.isArray(skuObj?.available_materials) ? skuObj.available_materials : [];

  let resolvedSize = String(explicitSize || '').trim();
  if (!resolvedSize && matrixSizes.length > 0) {
    for (const tok of hintTokens) {
      const hit = matrixSizes.find((sz) => String(sz).toLowerCase() === tok.toLowerCase());
      if (hit) {
        resolvedSize = String(hit);
        break;
      }
    }
  }

  let resolvedMaterial = String(explicitMat || '').trim().toUpperCase();
  if (!resolvedMaterial && materials.length > 0) {
    for (const tok of hintTokens) {
      const hitMat = materials.find((m) => String(m).toUpperCase() === tok.toUpperCase());
      if (hitMat) {
        resolvedMaterial = String(hitMat).toUpperCase();
        break;
      }
    }
  }
  if (!resolvedMaterial) {
    resolvedMaterial = String(skuObj?.default_material || 'STD').trim().toUpperCase() || 'STD';
  }

  const isFixed = skuObj?.purchase_mode === 'fixed_unit' || matrixSizes.length <= 1;
  if (!resolvedSize && isFixed && matrixSizes.length > 0) {
    resolvedSize = String(skuObj.variant_matrix?.default_size || matrixSizes[0] || '').trim();
  }

  const sizeConfirmationRequired = Boolean(skuObj) && !isFixed && !resolvedSize;
  const unitWeightKg = sizeConfirmationRequired
    ? null
    : resolveCatalogMassKg(null, skuObj, resolvedSize);

  return {
    size: resolvedSize,
    material: resolvedMaterial,
    sizeConfirmationRequired,
    unitWeightKg,
  };
}

function appendMergedMatch(matchedList, mapIdxByKey, candidate) {
  const key = buildLineKey(candidate);
  const existingIdx = mapIdxByKey.get(key);
  if (existingIdx !== undefined) {
    matchedList[existingIdx] = mergeCartLineItemsMonotonic(matchedList[existingIdx], candidate);
  } else {
    mapIdxByKey.set(key, matchedList.length);
    matchedList.push(candidate);
  }
}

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
  const matchedIdxByKey = new Map();
  const unmatched = [];

  for (const line of rawLines) {
    const parsed = parseLineTokens(line);
    if (!parsed || !parsed.codeToken) continue;

    const directSku = /** @type {Record<string, any> | null} */ (getQuickProductBySlugOrAlias(parsed.codeToken));
    if (directSku) {
      const policy = resolveVariantPolicyForSku(directSku, parsed.variantHint);
      appendMergedMatch(matched, matchedIdxByKey, {
        skuId: directSku.id,
        qty: parsed.qty,
        size: policy.size,
        material: policy.material,
        sizeConfirmationRequired: policy.sizeConfirmationRequired,
        oemMatchedBlind: false,
        source: 'SKU_CANONICAL',
        nameEs: directSku.name_es || directSku.title_es || directSku.id,
        nameEn: directSku.name_en || directSku.title_en || directSku.id,
        unitWeightKg: policy.unitWeightKg,
        circuit: directSku.circuit || directSku.vertical || 'bombeo',
      });
      continue;
    }

    const combinedToken = parsed.variantHint ? `${parsed.codeToken}${parsed.variantHint}` : parsed.codeToken;
    const dropIn = verifyDropInEquivalence(combinedToken) || verifyDropInEquivalence(parsed.codeToken);
    const dropInSkuId = dropIn?.canonicalSkuId || dropIn?.smatSkuId || '';
    if (dropIn?.matched && dropInSkuId) {
      const linked = /** @type {Record<string, any> | null} */ (getQuickProductBySlugOrAlias(dropInSkuId));
      const policy = resolveVariantPolicyForSku(linked, parsed.variantHint, '', dropIn.alloyCode || '');
      appendMergedMatch(matched, matchedIdxByKey, {
        skuId: linked?.id || dropInSkuId,
        atomicCode: dropIn.atomicCode || linked?.id || dropInSkuId,
        size: policy.size,
        material: policy.material,
        sizeConfirmationRequired: policy.sizeConfirmationRequired,
        oemMatchedBlind: true,
        qty: parsed.qty,
        source: 'DROP_IN_EQUIVALENCE',
        nameEs: linked?.name_es || linked?.title_es || dropIn.titleEs || dropInSkuId,
        nameEn: linked?.name_en || linked?.title_en || dropIn.titleEn || dropInSkuId,
        unitWeightKg: policy.unitWeightKg,
        circuit: linked?.vertical || 'bombeo',
      });
      continue;
    }

    const oemHashed = lookupOemHashSync(combinedToken) || lookupOemHashSync(parsed.codeToken);
    if (oemHashed && oemHashed.matched && oemHashed.skuId) {
      const linkedOem = /** @type {Record<string, any> | null} */ (getQuickProductBySlugOrAlias(oemHashed.skuId));
      const policy = resolveVariantPolicyForSku(
        linkedOem,
        parsed.variantHint,
        oemHashed.size || '',
        oemHashed.material || ''
      );
      appendMergedMatch(matched, matchedIdxByKey, {
        skuId: linkedOem?.id || oemHashed.skuId,
        atomicCode: linkedOem?.id || oemHashed.skuId,
        material: policy.material,
        size: policy.size,
        sizeConfirmationRequired: policy.sizeConfirmationRequired,
        oemMatchedBlind: true,
        qty: parsed.qty,
        source: 'OEM_HASH_INDEX',
        nameEs: linkedOem?.name_es || linkedOem?.title_es || oemHashed.skuId,
        nameEn: linkedOem?.name_en || linkedOem?.title_en || oemHashed.skuId,
        unitWeightKg: policy.unitWeightKg,
        circuit: linkedOem?.vertical || 'bombeo',
      });
      continue;
    }

    const smatDecoded = parseUrlContextParams(`?codigo=${encodeURIComponent(parsed.codeToken)}`);
    if (smatDecoded?.decodedPart) {
      const decodedSkuId = smatDecoded.decodedPart.recommendedSkuId || 'SMAT-PUMP-IMP-AH';
      const linkedDecoded = /** @type {Record<string, any> | null} */ (getQuickProductBySlugOrAlias(decodedSkuId));
      const policy = resolveVariantPolicyForSku(linkedDecoded, parsed.variantHint);
      appendMergedMatch(matched, matchedIdxByKey, {
        skuId: linkedDecoded?.id || decodedSkuId,
        atomicCode: smatDecoded.decodedPart.atomicCode || parsed.codeToken.toUpperCase(),
        size: policy.size,
        material: policy.material,
        sizeConfirmationRequired: policy.sizeConfirmationRequired,
        oemMatchedBlind: false,
        qty: parsed.qty,
        source: 'SMAT_PART_CODE',
        nameEs: smatDecoded.decodedPart.roleEs || parsed.codeToken,
        nameEn: smatDecoded.decodedPart.roleEn || parsed.codeToken,
        unitWeightKg: policy.unitWeightKg,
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
      const hitSkuId = bomExact.kind === 'sku' ? bomExact.code : 'SMAT-PUMP-WETKIT-554';
      const linkedBiling = /** @type {Record<string, any> | null} */ (getQuickProductBySlugOrAlias(hitSkuId));
      const policy = resolveVariantPolicyForSku(linkedBiling, parsed.variantHint);
      appendMergedMatch(matched, matchedIdxByKey, {
        skuId: linkedBiling?.id || hitSkuId,
        atomicCode: bomExact.kind === 'atomic' ? bomExact.code : undefined,
        size: policy.size,
        material: policy.material,
        sizeConfirmationRequired: policy.sizeConfirmationRequired,
        oemMatchedBlind: false,
        qty: parsed.qty,
        source: 'BOM_BILINGUAL_MATCH',
        nameEs: bomExact.titleEs || bomExact.title,
        nameEn: bomExact.titleEn || bomExact.title,
        unitWeightKg: policy.unitWeightKg ?? (Number.isFinite(Number(bomExact.weightKg)) && Number(bomExact.weightKg) > 0
          ? Number(bomExact.weightKg)
          : null),
        circuit: bomExact.circuit || 'bombeo',
      });
      continue;
    }

    unmatched.push(parsed.rawLine);
  }

  const totalUnits = matched.reduce((acc, row) => acc + row.qty, 0);
  return { matched, unmatched, totalUnits, lineCount: rawLines.length };
}
