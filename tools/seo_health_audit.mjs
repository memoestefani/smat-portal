/**
 * tools/seo_health_audit.mjs — CLI `npm run seo:audit` para auditoria periodica real (14/30 dias).
 * Verifica endpoints vivos (si no se pasa `--offline`), vigencia de `indexing_health_snapshot.json`,
 * estado de `company.json.same_as` y brecha real `human_verified_by` en catalogo.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE_ORIGIN = 'https://smatminerals.com';

/**
 * Evalua el estado local de salud SEO/entidad y fotografia fisica sin inventar cifras.
 * @param {string} siteRoot
 */
export function evaluateLocalSeoHealth(siteRoot) {
  const company = JSON.parse(fs.readFileSync(path.join(siteRoot, 'data/company.json'), 'utf8'));
  const catalog = JSON.parse(fs.readFileSync(path.join(siteRoot, 'data/quick_checkout_Catalog.json'), 'utf8'));
  const healthPath = path.join(siteRoot, 'data/seo/indexing_health_snapshot.json');
  const health = fs.existsSync(healthPath) ? JSON.parse(fs.readFileSync(healthPath, 'utf8')) : null;
  const pdfDir = path.join(siteRoot, 'public/fichas');
  const pdfCount = fs.existsSync(pdfDir) ? fs.readdirSync(pdfDir).filter((f) => f.endsWith('.pdf')).length : 0;

  const sameAsCount = Array.isArray(company?.same_as)
    ? company.same_as.filter((u) => typeof u === 'string' && /^https:\/\//i.test(u)).length
    : 0;
  const pendingHumanVerify = catalog.filter((s) => !s.human_verified_by).map((s) => s.id);
  const lastAuditAt = health?.last_operator_audit_at || null;
  let daysSinceAudit = null;
  if (lastAuditAt) {
    const ts = Date.parse(lastAuditAt);
    if (Number.isFinite(ts)) {
      daysSinceAudit = Math.floor((Date.now() - ts) / 86400000);
    }
  }

  return {
    pdfCount,
    sameAsCount,
    gscIndexedOfTotal: health?.gsc_indexed_of_total ?? null,
    bingIndexedOfTotal: health?.bing_indexed_of_total ?? null,
    lastOperatorAuditAt: lastAuditAt,
    daysSinceAudit,
    auditOverdue: lastAuditAt === null || (daysSinceAudit !== null && daysSinceAudit > 14),
    pendingHumanVerifyCount: pendingHumanVerify.length,
    pendingHumanVerifySkus: pendingHumanVerify,
  };
}

export async function checkLiveEndpoints() {
  const probes = [
    `${SITE_ORIGIN}/robots.txt`,
    `${SITE_ORIGIN}/a7d9e4c2b8f1406395a2c6e1d4b8f037.txt`,
    `${SITE_ORIGIN}/sitemap-0.xml`,
    `${SITE_ORIGIN}/productos/impulsor-bomba-lodos-serie-ah/`,
    `${SITE_ORIGIN}/fichas/impulsor-bomba-lodos-serie-ah.pdf`,
  ];
  const results = [];
  for (const url of probes) {
    const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
    results.push({ url, status: res.status, ok: res.ok });
  }
  return results;
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntrypoint) {
  const offline = process.argv.includes('--offline');
  const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const local = evaluateLocalSeoHealth(siteRoot);
  console.log('[SMAT SEO HEALTH AUDIT v20.0]');
  console.log(`- PDFs locales: ${local.pdfCount}/46 | same_as verificados: ${local.sameAsCount}`);
  console.log(
    `- Snapshot GSC/Bing: gsc=${String(local.gscIndexedOfTotal)}, bing=${String(local.bingIndexedOfTotal)}, last_audit=${String(local.lastOperatorAuditAt)}, vencida=${local.auditOverdue}`
  );
  console.log(`- SKUs pendientes firma fisica Don Guillermo: ${local.pendingHumanVerifyCount}`);
  if (!offline) {
    const live = await checkLiveEndpoints();
    for (const r of live) {
      console.log(`- LIVE ${r.status} ${r.url}`);
      if (!r.ok) process.exitCode = 1;
    }
  }
}
