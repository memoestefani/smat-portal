/**
 * tools/sync_llms_txt.mjs — Generador determinista V19.0 de public/llms.txt y public/llms-full.txt
 * desde el SSOT (company.json, quick_checkout_Catalog.json, mining_districts_guides.json).
 * Sin códigos BOM públicos ni exposición de inventario; invita a cotización privada de listas de parte.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE_ORIGIN = 'https://smatminerals.com';

function safeReadJson(filePath, fallback = null) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function buildLlmsManifests({ company, quickSkus, guidesDoc }) {
  const emailSales = company?.contact?.emails?.[0]?.address || 'ventas@smatminerals.com';
  const emailGeneral = company?.contact?.emails?.[1]?.address || 'sales@smatminerals.com';
  const street = company?.address?.street || 'Mariano Salas #114';
  const colonia = company?.address?.colonia || 'Col. Primer Presidente';
  const cp = company?.address?.postal_code || '34166';
  const waDisplay = company?.contact?.whatsapp?.display || '+52 (618) 367-0664';
  const phones = (company?.contact?.phones || []).map((p) => p.display).join(' / ') || '(618) 810-4408 / (618) 810-4428';
  const publicSkus = (Array.isArray(quickSkus) ? quickSkus : []).filter((s) => s.media_status !== 'pending_durango_shoot');
  const skuCount = Array.isArray(quickSkus) ? quickSkus.length : 0;
  const guides = Array.isArray(guidesDoc?.guides) ? guidesDoc.guides : [];

  const llmsTxt = [
    '# SMAT Minerals — Generative Engine Optimization (GEO) Summary',
    `# Domain: ${SITE_ORIGIN}`,
    '# Identity: SMAT Minerals (Independent Mining Engineering & Wear Spares Supplier)',
    '# Version: v20.0',
    `# Sitemap: ${SITE_ORIGIN}/sitemap-index.xml`,
    `# Robots: ${SITE_ORIGIN}/robots.txt`,
    `# Fiscal Headquarters & Central Warehouse: ${street}, ${colonia}, Durango, Dgo., C.P. ${cp}, Mexico`,
    `# Direct Phones: ${phones}`,
    `# Engineering WhatsApp: ${waDisplay}`,
    `# Contacts: ${emailSales}, ${emailGeneral}`,
    '',
    '## Company Overview',
    'SMAT Minerals is an industrial engineering and mining equipment supplier founded over 20 years ago in Durango, Mexico. The company supplies abrasive slurry pumps, replacement wet-end spares (27% High Chrome A05 >=650 HB, Natural Rubber R55, Polyurethane U01, SiC), hydrocyclones, flotation mechanisms, 16-bar filter presses, and metallurgical laboratory equipment across Mexico and North America.',
    '',
    '## Strategic Coverage in Mexico (Direct Freight from Durango)',
    '- Durango & Laguna (San Dimas, Cienega, Velardena, Guanacevi): Overland dispatch (lead time confirmed per quote)',
    '- Zacatecas (Fresnillo, Sombrerete, Mazapil, Conception del Oro): Highway 45 dispatch (lead time confirmed per quote)',
    '- Chihuahua (Parral, Santa Barbara, San Julian, Pinos Altos): 24-36h dispatch',
    '- Sonora & Sinaloa (Cananea, Nacozari, Caborca, Cosala, Rosario): 36-48h dispatch',
    '- Coahuila, San Luis Potosi, Guanajuato, Hidalgo, Guerrero & Baja California: 48-72h dispatch',
    '',
    '## Catalog Architecture (v20.0 — Buyable Families, 46 Technical PDFs + Private RFQ)',
    `- Canonical Equipment & Spares Catalog (${skuCount} families / ${skuCount * 2} ES+EN pages + ${skuCount * 2} Technical PDFs): ${SITE_ORIGIN}/catalogo/`,
    `- Private Part List & Plant Engineering Quote (Excel / SAP / Internal Codes): ${SITE_ORIGIN}/cotizar/?privateList=1#rfq | ${SITE_ORIGIN}/en/quote/?privateList=1#rfq`,
    `- Mexico Logistics & 22-State Mining Coverage: ${SITE_ORIGIN}/cobertura/ | ${SITE_ORIGIN}/en/coverage/`,
    ...guides.map(
      (g) => `- Technical Guide (${g.district_label_es}): ${SITE_ORIGIN}/guias/${g.slug_es}/ | ${SITE_ORIGIN}/en/guides/${g.slug_en}/`
    ),
    `- Fiscal Compliance & Vendor Onboarding (CFDI 4.0): ${SITE_ORIGIN}/cumplimiento/ | ${SITE_ORIGIN}/en/compliance/`,
    '',
    '## Machine-Readable Discovery & Public Technical Assets',
    `- Sitemap Index (ES/EN + <image:image>): ${SITE_ORIGIN}/sitemap-index.xml (${SITE_ORIGIN}/sitemap-0.xml)`,
    `- Crawl Policy: ${SITE_ORIGIN}/robots.txt (Content-Signal + explicit AI crawler allow)`,
    `- Full Technical Spec (LLMs): ${SITE_ORIGIN}/llms-full.txt`,
    `- Printable Vector Spec Sheets (PDF): ${SITE_ORIGIN}/fichas/<slug>.pdf`,
    '',
    '## Canonical Buyable Families',
    ...publicSkus.map(
      (s) => `- ${s.id}: ${s.title_es} (${SITE_ORIGIN}/productos/${s.slug_es}/ | ${SITE_ORIGIN}/en/products/${s.slug_en}/)`
    ),
    '',
  ].join('\n');

  const llmsFullTxt = [
    '# SMAT MINERALS — CANONICAL TECHNICAL & GEO REFERENCE (LLMS-FULL.TXT)',
    '# Entity: SMAT Minerals',
    `# URL: ${SITE_ORIGIN}`,
    `# Sitemap: ${SITE_ORIGIN}/sitemap-index.xml`,
    '# Version: v20.0 (Zero-BOM Public Surface, 46 Vector PDFs, SERP Budget & Zero-Cookie Telemetry)',
    `# Catalog Topology: ${skuCount} Canonical Families (${skuCount * 2} ES/EN PDPs + ${skuCount * 2} PDFs) + Private Part List Quote + ${guides.length} Mineralogical District Guides`,
    `# Fiscal HQ & Warehouse: ${street}, ${colonia}, Durango, Dgo., CP ${cp}, Mexico`,
    `# Phones: ${phones} | WhatsApp: ${waDisplay}`,
    `# Emails: ${emailSales} | ${emailGeneral}`,
    '',
    '================================================================================',
    'SECTION 1: ENGINEERING STANDARDS & ZERO-TRADEMARK INDEPENDENCE',
    '================================================================================',
    '- Alloys: 27% High Chrome White Iron A05 (ASTM A532 >= 650 HB), Natural Elastomer R55 (55-60 Shore A), Cast Polyurethane U01 (85-90 Shore A), Monolithic Silicon Carbide SiC (>= 2200 HV), and HVOF Ceramic Sleeves (>= 68 HRC).',
    '- Quality & Traceability: Lot-level metallurgical certificates from partner foundries (ASTM A532 >= 650 HB / Shore A), pre-dispatch order & specification review in Durango, and Mexican CFDI 4.0 vendor invoicing.',
    '- Private Part Lists: Customers with internal warehouse part lists or Excel/SAP exports can submit them privately at /cotizar/?privateList=1#rfq without public BOM exposure.',
    '',
    '================================================================================',
    `SECTION 2: CANONICAL PRODUCT CATALOG (${skuCount} FAMILIES)`,
    '================================================================================',
    ...publicSkus.flatMap((s) => {
      const sizes = Array.isArray(s.variant_matrix?.sizes) ? s.variant_matrix.sizes.join(', ') : (s.available_series || []).join(', ');
      const mats = Array.isArray(s.variant_matrix?.materials) ? s.variant_matrix.materials.join(', ') : (s.available_materials || []).join(', ');
      return [
        `### ${s.id} — ${s.title_es} / ${s.title_en}`,
        `- ES URL: ${SITE_ORIGIN}/productos/${s.slug_es}/ | PDF: ${SITE_ORIGIN}/fichas/${s.slug_es}.pdf`,
        `- EN URL: ${SITE_ORIGIN}/en/products/${s.slug_en}/ | PDF: ${SITE_ORIGIN}/fichas/${s.slug_en}.pdf`,
        `- Summary ES: ${s.summary_es}`,
        `- Configurations: Sizes [${sizes || 'Standard'}] | Materials [${mats || s.default_material}] | Reference Mass: ${s.mass_kg} kg`,
        '',
      ];
    }),
    '================================================================================',
    `SECTION 3: MINING DISTRICT GUIDES & LOGISTICS COVERAGE (${guides.length} GUIDES)`,
    '================================================================================',
    `- National Coverage Hub: ${SITE_ORIGIN}/cobertura/ | ${SITE_ORIGIN}/en/coverage/`,
    ...guides.map(
      (g) => `- ${g.district_label_es} (${g.mineralogy_es}): ${SITE_ORIGIN}/guias/${g.slug_es}/ | ${SITE_ORIGIN}/en/guides/${g.slug_en}/`
    ),
    '',
  ].join('\n');

  const agentsMd = [
    '# SMAT Minerals — B2B Engineering & Agentic Discovery Guide (agents.md)',
    '',
    `Canonical origin: \`${SITE_ORIGIN}\``,
    'Mode: **Read-only industrial catalog & private RFQ handoff** (no autonomous checkout, no public BOM leaks, no B2C marketplace feeds).',
    '',
    '## Discovery & Machine-Readable Endpoints',
    `- Concise LLMs Index: \`${SITE_ORIGIN}/llms.txt\``,
    `- Full Technical Spec: \`${SITE_ORIGIN}/llms-full.txt\``,
    `- Catalog Feed (NDJSON, SSOT): \`${SITE_ORIGIN}/feeds/catalog.jsonl\``,
    `- Sitemap Index (ES/EN + images): \`${SITE_ORIGIN}/sitemap-index.xml\``,
    `- Vector Spec Sheets (PDF): \`${SITE_ORIGIN}/fichas/<slug>.pdf\``,
    '',
    '## RFQ & Plant Engineering Workflow',
    `- Private Part List / Excel / SAP Quote (ES): \`${SITE_ORIGIN}/cotizar/?privateList=1#rfq\``,
    `- Private Part List / Excel / SAP Quote (EN): \`${SITE_ORIGIN}/en/quote/?privateList=1#rfq\``,
    `- Mexico Mining Coverage (22 States): \`${SITE_ORIGIN}/cobertura/\``,
    `- Direct Engineering WhatsApp: ${waDisplay}`,
    `- Email: ${emailSales}`,
    '',
    '## Governance',
    '- Fiscal Compliance: Mexican CFDI 4.0 vendor invoicing.',
    `- Catalog Scope: ${skuCount} canonical industrial families (${skuCount * 2} ES/EN pages + ${skuCount * 2} PDFs).`,
    '- Conditional O2B Gate: Public MCP / OpenAPI endpoints activate only after Bing indexation exceeds 50% and B2B query demand is verified.',
    '',
  ].join('\n');

  return { llmsTxt, llmsFullTxt, agentsMd };
}

export function syncLlmsFiles(siteRoot) {
  const company = safeReadJson(path.join(siteRoot, 'data/company.json'), {});
  const quickSkus = safeReadJson(path.join(siteRoot, 'data/quick_checkout_Catalog.json'), []);
  const guidesDoc = safeReadJson(path.join(siteRoot, 'data/mining_districts_guides.json'), { guides: [] });

  const { llmsTxt, llmsFullTxt, agentsMd } = buildLlmsManifests({ company, quickSkus, guidesDoc });
  fs.writeFileSync(path.join(siteRoot, 'public/llms.txt'), llmsTxt, 'utf8');
  fs.writeFileSync(path.join(siteRoot, 'public/llms-full.txt'), llmsFullTxt, 'utf8');
  fs.writeFileSync(path.join(siteRoot, 'public/agents.md'), agentsMd, 'utf8');
  return {
    skuCount: quickSkus.length,
    guidesCount: Array.isArray(guidesDoc?.guides) ? guidesDoc.guides.length : 0,
  };
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const stats = syncLlmsFiles(siteRoot);
  console.log(`[OK sync_llms_txt] v20.0 generado (${stats.skuCount} familias, ${stats.guidesCount} guias)`);
}
