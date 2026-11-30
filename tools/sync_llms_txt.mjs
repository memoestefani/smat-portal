/**
 * tools/sync_llms_txt.mjs — Generador determinista de public/llms.txt y public/llms-full.txt
 * desde el SSOT (company.json, quick_checkout_Catalog.json, atomic_parts.json, mining_districts_guides.json).
 * Sin dependencias externas ni marcas de terceros.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE_ORIGIN = 'https://smatminerals.com';

function safeReadJson(filePath, fallback = null) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function buildLlmsManifests({ company, quickSkus, atomicParts, guidesDoc }) {
  const emailSales = company?.contact?.emails?.[0]?.address || 'ventas@smatminerals.com';
  const emailGeneral = company?.contact?.emails?.[1]?.address || 'contacto@smatminerals.com';
  const street = company?.address?.street || 'Mariano Salas #114';
  const colonia = company?.address?.colonia || 'Col. Primer Presidente';
  const cp = company?.address?.postal_code || '34166';
  const waDisplay = company?.contact?.whatsapp?.display || '+52 (618) 367-0664';
  const phones = (company?.contact?.phones || []).map((p) => p.display).join(' / ') || '(618) 810-4408 / (618) 810-4428';
  const skuCount = Array.isArray(quickSkus) ? quickSkus.length : 0;
  const atomicCount = Array.isArray(atomicParts) ? atomicParts.length : 0;
  const guides = Array.isArray(guidesDoc?.guides) ? guidesDoc.guides : [];

  const llmsTxt = [
    '# SMAT Minerals — Generative Engine Optimization (GEO) Summary',
    `# Domain: ${SITE_ORIGIN}`,
    '# Identity: SMAT Minerals (Independent Mining Engineering & Wear Spares Manufacturer)',
    '# Version: v12.0',
    `# Fiscal Headquarters & Yard: ${street}, ${colonia}, Durango, Dgo., C.P. ${cp}, Mexico`,
    `# Direct Phones: ${phones}`,
    `# Engineering WhatsApp: ${waDisplay}`,
    `# Contacts: ${emailSales}, ${emailGeneral}`,
    '',
    '## Company Overview',
    'SMAT Minerals is an industrial engineering and mining equipment supplier founded over 20 years ago in Durango, Mexico. The company engineers, machines, inspects, and dispatches severe abrasive slurry pumps, replacement wet-end spares (27% High Chrome A05 >=650 HB, Natural Rubber R55, Polyurethane U01, SiC), hydrocyclones, flotation mechanisms, 16-bar filter presses, and metallurgical laboratory instruments across all 22 mining states in Mexico and North America.',
    '',
    '## Strategic Coverage in Mexico (Direct Freight from Durango)',
    '- Durango & Laguna (San Dimas, Cienega, Velardena, Guanacevi): Same-day to 24h',
    '- Zacatecas (Fresnillo, Sombrerete, Mazapil, Conception del Oro): 24h highway dispatch',
    '- Chihuahua (Parral, Santa Barbara, San Julian, Pinos Altos): 24-36h dispatch',
    '- Sonora & Sinaloa (Cananea, Nacozari, Caborca, Cosala, Rosario): 36-48h dispatch',
    '- Coahuila, San Luis Potosi, Guanajuato, Hidalgo, Guerrero & Baja California: 48-72h dispatch',
    '',
    '## Catalog Architecture (v12.0)',
    `- Canonical Equipment & Kits (${skuCount} SKUs / ${skuCount * 2} ES+EN pages): ${SITE_ORIGIN}/catalogo/`,
    `- Dimensional Universal Part-Number Spares (${atomicCount} codes / ${atomicCount * 2} ES+EN pages): ${SITE_ORIGIN}/catalogo/<code >/`,
    `- Mexico Logistics & 22-State Mining Coverage: ${SITE_ORIGIN}/cobertura/ | ${SITE_ORIGIN}/en/coverage/`,
    ...guides.map(
      (g) => `- Technical Guide (${g.district_label_es}): ${SITE_ORIGIN}/guias/${g.slug_es}/ | ${SITE_ORIGIN}/en/guides/${g.slug_en}/`
    ),
    `- Fiscal Compliance & Vendor Onboarding (CFDI 4.0): ${SITE_ORIGIN}/cumplimiento/ | ${SITE_ORIGIN}/en/compliance/`,
    '',
    '## Key Universal Part Codes (1:1 Dimensional Drop-In Compatibility)',
    ...atomicParts.map(
      (p) => `- ${p.part_number} (${p.frame}): ${p.name_es} — ${p.metallurgy_es || p.metallurgy} [${p.availability_regime === 'fabricacion_programada' ? 'Scheduled 2-4 wks' : 'Durango Stock'}] (${SITE_ORIGIN}/catalogo/${String(p.code).toLowerCase()}/)`
    ),
    '',
    '## Canonical Products',
    ...quickSkus.map(
      (s) => `- ${s.id}: ${s.title_es} (${SITE_ORIGIN}/productos/${s.slug_es}/ | ${SITE_ORIGIN}/en/products/${s.slug_en}/)`
    ),
    '',
  ].join('\n');

  const llmsFullTxt = [
    '# SMAT MINERALS — CANONICAL TECHNICAL & GEO REFERENCE (LLMS-FULL.TXT)',
    '# Entity: SMAT Minerals',
    `# URL: ${SITE_ORIGIN}`,
    '# Version: v12.0 (National Mexico Visibility & Purchase-First Catalog)',
    `# Catalog Topology: ${skuCount} Canonical SKUs (${skuCount * 2} ES/EN PDPs) + ${atomicCount} Universal Part-Number Spares (${atomicCount * 2} routes) + ${guides.length} Mineralogical District Guides`,
    `# Fiscal HQ & Warehouse: ${street}, ${colonia}, Durango, Dgo., CP ${cp}, Mexico`,
    `# Phones: ${phones} | WhatsApp: ${waDisplay}`,
    `# Emails: ${emailSales} | ${emailGeneral}`,
    '',
    '================================================================================',
    'SECTION 1: ENGINEERING STANDARDS & ZERO-TRADEMARK INDEPENDENCE',
    '================================================================================',
    '- Alloys: 27% High Chrome White Iron A05 (ASTM A532 Class III Type A, >= 650 HB), Natural Elastomer R55 (55-60 Shore A), Cast Polyurethane U01 (85-90 Shore A), Monolithic Silicon Carbide SiC (>= 2200 HV), and HVOF WC-10Co-4Cr Shaft Sleeves (>= 68 HRC).',
    '- Quality Control in Durango: 1:1 physical pattern metrology check (ISO 2768-m), dynamic balancing, Brinell hardness certification, and Mexican CFDI 4.0 vendor invoicing.',
    '- Non-affiliation statement: All dimensional frame codes and wear part designations identify independent geometric compatibility only.',
    '',
    '================================================================================',
    `SECTION 2: CANONICAL PRODUCT CATALOG (${skuCount} FAMILIES)`,
    '================================================================================',
    ...quickSkus.flatMap((s) => [
      `### ${s.id} — ${s.title_es} / ${s.title_en}`,
      `- ES URL: ${SITE_ORIGIN}/productos/${s.slug_es}/`,
      `- EN URL: ${SITE_ORIGIN}/en/products/${s.slug_en}/`,
      `- Summary ES: ${s.summary_es}`,
      `- Spec & Hardness: ${s.hardness_spec || s.default_material} | Mass: ${s.mass_kg} kg`,
      `- Reference: ${s.oem_cross_ref || s.id}`,
      '',
    ]),
    '================================================================================',
    `SECTION 3: ATOMIC UNIVERSAL WEAR CODES (${atomicCount} CODES)`,
    '================================================================================',
    ...atomicParts.map(
      (p) => `- ${p.part_number} | Frame ${p.frame} | ${p.name_es} | ${p.metallurgy_es || p.metallurgy} | ${p.hardness} | ${p.weight_kg} kg | ${SITE_ORIGIN}/catalogo/${String(p.code).toLowerCase()}/`
    ),
    '',
    '================================================================================',
    `SECTION 4: MINING DISTRICT GUIDES & LOGISTICS COVERAGE (${guides.length} GUIDES)`,
    '================================================================================',
    `- National Coverage Hub: ${SITE_ORIGIN}/cobertura/ | ${SITE_ORIGIN}/en/coverage/`,
    ...guides.map(
      (g) => `- ${g.district_label_es} (${g.mineralogy_es}): ${SITE_ORIGIN}/guias/${g.slug_es}/ | ${SITE_ORIGIN}/en/guides/${g.slug_en}/`
    ),
    '',
  ].join('\n');

  return { llmsTxt, llmsFullTxt };
}

export function syncLlmsFiles(siteRoot) {
  const company = safeReadJson(path.join(siteRoot, 'data/company.json'), {});
  const quickSkus = safeReadJson(path.join(siteRoot, 'data/quick_checkout_Catalog.json'), []);
  const atomicParts = safeReadJson(path.join(siteRoot, 'data/atomic_parts.json'), []);
  const guidesDoc = safeReadJson(path.join(siteRoot, 'data/mining_districts_guides.json'), { guides: [] });

  const { llmsTxt, llmsFullTxt } = buildLlmsManifests({ company, quickSkus, atomicParts, guidesDoc });
  fs.writeFileSync(path.join(siteRoot, 'public/llms.txt'), llmsTxt, 'utf8');
  fs.writeFileSync(path.join(siteRoot, 'public/llms-full.txt'), llmsFullTxt, 'utf8');
  return {
    skuCount: quickSkus.length,
    atomicCount: atomicParts.length,
    guidesCount: Array.isArray(guidesDoc?.guides) ? guidesDoc.guides.length : 0,
  };
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const stats = syncLlmsFiles(siteRoot);
  console.log(
    `[OK sync_llms_txt] v12.0 generado (${stats.skuCount} SKUs, ${stats.atomicCount} codigos atomicos, ${stats.guidesCount} guias)`
  );
}
