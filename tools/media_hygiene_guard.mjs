// tools/media_hygiene_guard.mjs — Compuerta Pura Cero-OEM y Congruencia Material-Visual (D03-C+, D04-C+, ARB-SMAT-71)
// Sin I/O de disco: verifica nombres de archivo, firmas visual_brand_audit, material_class y unicidad source_sha256 pre-recorte.

const FORBIDDEN_BRAND_TOKENS = Object.freeze([
  'warman',
  'weir',
  'metso',
  'safematic',
  'tyler',
  'ro-tap',
  'rotap',
  'ro tap',
  'ruite',
  'longteng',
  'xkj',
  'estemon',
  'advantech',
  'copilot',
  'caterpillar',
  '0371-67315555',
  'weg',
  'eam028a05',
  '029a05',
  'shibo',
  'xkjgroup',
  'allpumpscn',
  'pinnxun',
  'guang',
  'ming',
  'guang ming',
  'flsmidth',
  'brass cover',
  'keystone',
  'at pump',
  'at_pump',
  'zrb',
  'lmi',
  'warman usadas',
  'grupo estemon',
  'pulverizador_discos_ua_gabinete',
  'malla_fina_poliuretano_rojo_panel',
  'tamizador_tapa_plato_receptor_bronce',
  'equipo_rotatorio_laboratorio_verde',
  'celda_flotacion_mecanismo_suspendido',
  'celda_flotacion_rotor_estator_corte',
  'tamizador_cilindros_soporte_lab'
]);

const VALID_IMAGE_ORIGINS = Object.freeze([
  'durango_real',
  'embarque_tecnico',
  'referencia_tecnica',
  'diagrama_cad',
  'licensed_reference',
  'technical_cad'
]);

const VALID_PURCHASE_MODES = Object.freeze([
  'configurable',
  'fixed_unit',
  'engineering_rfq'
]);

const FORBIDDEN_VISUAL_AUDITS = Object.freeze([
  'CAD_RENDER',
  'AI_GENERATED'
]);

const VALID_BRAND_AUDITS = Object.freeze([
  'CLEAN_ZERO_OEM',
  'CROPPED_CLEAN_ZERO_OEM'
]);

const SKU_EXPECTED_MATERIAL_CLASS = Object.freeze({
  'SMAT-PUMP-WETKIT-554': 'A05_METAL',
  'SMAT-PUMP-IMP-AH': 'A05_METAL',
  'SMAT-PUMP-LINERS-AH': 'BIMODAL_A05_OR_R55',
  'SMAT-PUMP-EXPELLER-KIT': 'EXPELLER_DRY_SEAL',
  'SMAT-PUMP-BRG-005M': 'SAE4140_DUCTILE_IRON',
  'SMAT-COUPLED-PUMP-CYC': 'SLURRY_PUMP_ASSEMBLY',
  'SMAT-CYC-D6-D20': 'PU_OR_SIC_CYCLONE',
  'SMAT-SCR-TH48-30': 'PU_URETHANE',
  'SMAT-SCR-MOD-1X1': 'PU_URETHANE',
  'SMAT-FILT-CLOTH-PLATE': 'PP_AND_CLOTH',
  'SMAT-FILT-SHIFTER-CHAIN': 'SHIFTER_CARRIAGE',
  'SMAT-FLOT-MECH-18SP': 'FLOTATION_MECHANISM',
  'SMAT-LAB-MARCY-1000': 'LAB_METROLOGY_STEEL',
  'SMAT-LAB-VASO-1000': 'STAINLESS_304',
  'SMAT-LAB-TAMIZ-E11': 'BRASS_WIRE_SIEVE',
  'SMAT-LAB-ROTAP-MECH': 'LAB_SIEVE_SHAKER',
  'SMAT-LAB-PLATO-TENT': 'STAINLESS_PAN',
  'SMAT-LAB-PULV-DISC': 'CR_NI_GRINDING_DISC',
  'SMAT-LAB-FILTRO-BATCH': 'LAB_PRESSURE_FILTER',
  'SMAT-CRUSH-JAW-CONE': 'MN18_CRUSHER',
  'SMAT-MILL-BALL-LINER': 'CRMO_MILL_LINER',
  'SMAT-THICK-MECH': 'THICKENER_DRIVE',
  'SMAT-PUMP-VERT-SP': 'VERTICAL_SLURRY_PUMP'
});

function findForbiddenBrandToken(text) {
  const lower = String(text || '').toLowerCase();
  for (const token of FORBIDDEN_BRAND_TOKENS) {
    if (lower.includes(token)) {
      return token;
    }
  }
  return null;
}

export function assertZeroOemTextOrPath(value, contextLabel) {
  const hit = findForbiddenBrandToken(value);
  if (hit) {
    throw new Error(`[E_OEM_TRADEMARK_LEAK] ${contextLabel} contiene token prohibido '${hit}': ${value}`);
  }
}

export function assertEntryHygiene(entry, expectedMaterialClass, contextLabel) {
  if (!entry || !entry.relPath) {
    throw new Error(`[E_MISSING_MEDIA_ENTRY] ${contextLabel} carece de relPath`);
  }
  assertZeroOemTextOrPath(entry.relPath, `${contextLabel}.relPath`);
  assertZeroOemTextOrPath(entry.captionEs || '', `${contextLabel}.captionEs`);
  assertZeroOemTextOrPath(entry.captionEn || '', `${contextLabel}.captionEn`);
  if (/expo/i.test(String(entry.relPath || '')) && (!entry.cropBox || entry.visual_brand_audit !== 'CROPPED_CLEAN_ZERO_OEM')) {
    throw new Error(`[E_UNCROPPED_EXPO_BANNER] ${contextLabel} usa archivo expo sin cropBox + CROPPED_CLEAN_ZERO_OEM`);
  }

  const rawAudit = String(entry.visual_brand_audit || '').toUpperCase();
  const rawOrigin = String(entry.origin || '').toUpperCase();
  if (FORBIDDEN_VISUAL_AUDITS.includes(rawAudit) || FORBIDDEN_VISUAL_AUDITS.includes(rawOrigin)) {
    throw new Error(`[E_CAD_OR_AI_RENDER_VETOED] ${contextLabel} bloqueado por política v9.0 cero-CAD/IA`);
  }
  if (!VALID_BRAND_AUDITS.includes(entry.visual_brand_audit)) {
    throw new Error(
      `[E_UNAUDITED_BRAND_IMAGE] ${contextLabel} requiere visual_brand_audit válido (${VALID_BRAND_AUDITS.join('|')}), recibido: ${entry.visual_brand_audit}`
    );
  }
  if (!entry.material_class || typeof entry.material_class !== 'string') {
    throw new Error(`[E_MISSING_MATERIAL_CLASS] ${contextLabel} carece de material_class`);
  }
  if (expectedMaterialClass && entry.material_class !== expectedMaterialClass) {
    throw new Error(
      `[E_MATERIAL_CLASS_MISMATCH] ${contextLabel} declara '${entry.material_class}' pero el SKU exige '${expectedMaterialClass}'`
    );
  }
  if (entry.image_origin) {
    if (!VALID_IMAGE_ORIGINS.includes(entry.image_origin)) {
      throw new Error(
        `[E_INVALID_IMAGE_ORIGIN] ${contextLabel} tiene image_origin inválido: ${entry.image_origin}`
      );
    }
    if (entry.image_origin === 'licensed_reference' && !String(entry.license_ref || '').trim()) {
      throw new Error(
        `[E_MISSING_LICENSE_REF] ${contextLabel} con image_origin='licensed_reference' exige license_ref verificable`
      );
    }
  }
  const keyLower = String(contextLabel || '').toLowerCase();
  if ((keyLower.includes('028') || keyLower.includes('029')) && entry.material_class !== 'EXPELLER_DRY_SEAL') {
    throw new Error(
      `[E_EXPELLER_ELASTOMER_FORBIDDEN] ${contextLabel} es sello centrífugo metálico (EXPELLER_DRY_SEAL), nunca '${entry.material_class}'`
    );
  }
}

export function assertUniqueAtomicMediaAndPhysicalCheck(atomicResults, specAtomicMap, minHamming = 8) {
  assertUniqueSourceSha256(atomicResults);
  for (const [code, spec] of Object.entries(specAtomicMap || {})) {
    if (spec?.verified_by_physical_check !== true) {
      throw new Error(`[E_UNVERIFIED_PHYSICAL_ATOM] atomic_parts[${code}] requiere verified_by_physical_check: true`);
    }
  }
  for (let i = 0; i < atomicResults.length; i += 1) {
    for (let j = i + 1; j < atomicResults.length; j += 1) {
      const a = atomicResults[i];
      const b = atomicResults[j];
      if (!a.dhash64 || !b.dhash64) continue;
      let diff = BigInt(`0x${a.dhash64}`) ^ BigInt(`0x${b.dhash64}`);
      let dist = 0;
      while (diff > 0n) {
        dist += Number(diff & 1n);
        diff >>= 1n;
      }
      if (dist < minHamming) {
        throw new Error(
          `[E_ATOMIC_DHASH_CLONE] Atomos ${a.code} y ${b.code} visualmente gemelos (Hamming=${dist} < ${minHamming})`
        );
      }
    }
  }
  return { checkedAtomic: atomicResults.length, minHamming };
}

export function assertUniqueSourceSha256(entries) {
  const seen = new Map();
  for (const entry of entries) {
    if (!entry.source_sha256) {
      throw new Error(`[E_MISSING_SOURCE_SHA256] ${entry.id || entry.label} carece de source_sha256`);
    }
    if (seen.has(entry.source_sha256)) {
      throw new Error(
        `[E_SOURCE_SHA256_CLONE] '${entry.id || entry.label}' clona el archivo original de '${seen.get(entry.source_sha256)}' antes de recorte/rotación`
      );
    }
    seen.set(entry.source_sha256, entry.id || entry.label);
  }
}

export function validateMediaGallerySpec(specDoc, catalogSkus) {
  if (!specDoc || typeof specDoc !== 'object') {
    throw new Error('[E_INVALID_GALLERY_SPEC] media_gallery_spec.json inválido');
  }
  const seenSkuDirs = new Set();
  for (const sku of catalogSkus) {
    const skuKey = sku.sku_id || sku.id;
    seenSkuDirs.add(skuKey);
    const gallery = specDoc.sku_galleries?.[skuKey];
    if (!gallery || !Array.isArray(gallery.slides) || gallery.slides.length === 0) {
      throw new Error(`[E_MISSING_SKU_GALLERY] Falta galería para ${skuKey}`);
    }
    const expectedMaterial = SKU_EXPECTED_MATERIAL_CLASS[skuKey] || null;
    if (sku.catalog_visibility === 'public' && gallery.visual_congruence_verified === false) {
      throw new Error(`[E_UNVERIFIED_VISUAL_CONGRUENCE] SKU público ${skuKey} exige visual_congruence_verified !== false`);
    }
    gallery.slides.forEach((slide, idx) => {
      assertEntryHygiene(slide, idx === 0 ? expectedMaterial : slide.material_class ? expectedMaterial : null, `${skuKey}[${idx}]`);
    });
  }
  for (const item of specDoc.almacen_gallery || []) {
    assertZeroOemTextOrPath(item.fileName || '', `almacen[${item.id}].fileName`);
    assertEntryHygiene(item, null, `almacen[${item.id}]`);
  }
  return { checkedSkus: seenSkuDirs.size, checkedAtomic: 0 };
}

export function assertAlmacenPhotoReuseCap(routeImageMap, maxUses = 2) {
  const counts = new Map();
  for (const [routeFamily, images] of Object.entries(routeImageMap || {})) {
    const uniqueInRoute = new Set(
      (Array.isArray(images) ? images : [images])
        .map((src) => String(src || '').trim())
        .filter((src) => src.includes('/images/almacen/'))
    );
    for (const img of uniqueInRoute) {
      const list = counts.get(img) || [];
      list.push(routeFamily);
      counts.set(img, list);
    }
  }
  for (const [img, routes] of counts.entries()) {
    if (routes.length > maxUses) {
      throw new Error(
        `[E_ALMACEN_REUSE_CAP] ${img} aparece en ${routes.length} familias de ruta (> ${maxUses}): ${routes.join(', ')}`
      );
    }
  }
  return { checkedImages: counts.size, maxUses };
}

export function assertSiblingVerticalDhashSeparation(primaryRecords, catalogSkus, minHamming = 8) {
  const verticalMap = new Map(
    (catalogSkus || []).map((s) => [String(s.sku_id || s.id), String(s.vertical || '')])
  );
  const violations = [];
  for (let i = 0; i < (primaryRecords || []).length; i += 1) {
    for (let j = i + 1; j < primaryRecords.length; j += 1) {
      const a = primaryRecords[i];
      const b = primaryRecords[j];
      const va = verticalMap.get(a.id);
      const vb = verticalMap.get(b.id);
      if (va && va === vb && a.dhash64 && b.dhash64) {
        let diff = BigInt(`0x${a.dhash64}`) ^ BigInt(`0x${b.dhash64}`);
        let dist = 0;
        while (diff > 0n) {
          dist += Number(diff & 1n);
          diff >>= 1n;
        }
        if (dist < minHamming) {
          violations.push({ a: a.id, b: b.id, vertical: va, dist });
        }
      }
    }
  }
  if (violations.length > 0) {
    const first = violations[0];
    throw new Error(
      `[E_SIBLING_VISUAL_CLONE] SKUs hermanos en '${first.vertical}' casi gemelos (${first.a} vs ${first.b}, Hamming=${first.dist} < ${minHamming})`
    );
  }
  return { checked: (primaryRecords || []).length, minHamming };
}

export function assertBimodalAndFramingContract(manifest, specDoc) {
  if (!manifest || !specDoc) {
    throw new Error('[E_BIMODAL_MANIFEST_MISSING] Manifest y media_gallery_spec requeridos');
  }
  const maxThumbBytes = Number(manifest.max_bytes_limit || 46080);
  const maxHdBytes = Number(manifest.max_hd_bytes_limit || 122880);
  if (Number(manifest.max_bytes || 0) > maxThumbBytes) {
    throw new Error(`[E_THUMB_BUDGET_EXCEEDED] max_bytes=${manifest.max_bytes} > ${maxThumbBytes}`);
  }
  if (Number(manifest.max_hd_bytes || 0) > maxHdBytes) {
    throw new Error(`[E_HD_BUDGET_EXCEEDED] max_hd_bytes=${manifest.max_hd_bytes} > ${maxHdBytes}`);
  }
  if (Number(manifest.total_hd_slides || 0) < Number(manifest.total_product_slides || 0)) {
    throw new Error('[E_HD_PARITY_MISMATCH] Faltan activos -hd.webp para galería PDP');
  }
  for (const [skuId, g] of Object.entries(specDoc.sku_galleries || {})) {
    for (let idx = 0; idx < (g.slides || []).length; idx += 1) {
      const s = g.slides[idx];
      const captions = `${s.captionEs || ''} ${s.captionEn || ''}`.toLowerCase();
      if (/\btaller\b|\bworkshop\b/i.test(captions)) {
        throw new Error(`[E_FORBIDDEN_CAPTION_TERM] ${skuId}[${idx}] expone léxico prohibido (taller/workshop)`);
      }
      if (s.cropBox) {
        const { leftRatio, topRatio, widthRatio, heightRatio } = s.cropBox;
        if (leftRatio < 0 || topRatio < 0 || widthRatio <= 0.1 || heightRatio <= 0.1 || leftRatio + widthRatio > 1.001 || topRatio + heightRatio > 1.001) {
          throw new Error(`[E_INVALID_CROPBOX] ${skuId}[${idx}] fuera de límites [0..1]`);
        }
      }
    }
  }
  return {
    checkedSlides: Number(manifest.total_product_slides || 0),
    checkedHdSlides: Number(manifest.total_hd_slides || 0),
    maxBytes: manifest.max_bytes,
    maxHdBytes: manifest.max_hd_bytes,
  };
}

/**
 * Compuerta contractual V16 (D01-V16, D03-V16, D05-V16, ARB-SMAT-81):
 * exige purchase_mode, image_origin, licencia verificable si aplica, cero public con pending_durango_shoot
 * y unicidad estricta de relPath primario entre SKUs publicos.
 */
export function assertCatalogMediaTruth(catalogSkus, specDoc) {
  const seenPrimaryPaths = new Map();
  for (const sku of catalogSkus || []) {
    const skuKey = String(sku.sku_id || sku.id);
    if (!VALID_PURCHASE_MODES.includes(sku.purchase_mode)) {
      throw new Error(`[E_MISSING_PURCHASE_MODE] SKU ${skuKey} requiere purchase_mode válido`);
    }
    if (!VALID_IMAGE_ORIGINS.includes(sku.image_origin)) {
      throw new Error(`[E_MISSING_IMAGE_ORIGIN] SKU ${skuKey} requiere image_origin válido`);
    }
    if (sku.image_origin === 'licensed_reference' && !String(sku.license_ref || '').trim()) {
      throw new Error(`[E_MISSING_LICENSE_REF] SKU ${skuKey} licensed_reference requiere license_ref`);
    }
    if (sku.catalog_visibility === 'public' && sku.media_status === 'pending_durango_shoot') {
      throw new Error(`[E_PUBLIC_PENDING_MEDIA] SKU ${skuKey} no puede ser 'public' con media_status='pending_durango_shoot'`);
    }
    const gallery = specDoc?.sku_galleries?.[skuKey];
    const primary = gallery?.slides?.[0];
    if (sku.catalog_visibility === 'public' && primary?.relPath) {
      const srcKey = `${primary.root}:${primary.relPath}`;
      if (seenPrimaryPaths.has(srcKey)) {
        throw new Error(`[E_DUPLICATE_PRIMARY_MEDIA] ${skuKey} comparte foto primaria con ${seenPrimaryPaths.get(srcKey)}: ${srcKey}`);
      }
      seenPrimaryPaths.set(srcKey, skuKey);
    }
  }
  return { checkedSkus: (catalogSkus || []).length, publicVerifiedPrimary: seenPrimaryPaths.size };
}
