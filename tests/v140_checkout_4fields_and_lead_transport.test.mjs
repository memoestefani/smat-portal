import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildIdempotencyKey,
  canonicalizeValue,
  dispatchLeadWebhookAsync,
} from '../src/scripts/leadWebhookTransport.js';
import {
  buildSmatVendorPassportPayload,
  formatDualCheckoutPayload,
} from '../src/scripts/requisitionFormatters.js';
import {
  buildFullQuoteOutboxPayload,
  buildWhatsappOrderUrl,
} from '../src/scripts/quoteOutboxDomBinder.js';
import {
  buildLeadGateFeedback,
  deriveCheckoutViewState,
  matchMiningUnitFromCatalog,
} from '../src/scripts/quoteWizardController.js';
import {
  processRfqEdgeRelay,
} from '../src/scripts/rfqEdgeRelayCore.js';
import {
  signLeadPayloadHmacSha256,
  validateRfqSubmissionBody,
} from '../src/server/rfqEdgeHelpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

function readSiteFile(relPath) {
  return fs.readFileSync(path.join(SITE_ROOT, relPath), 'utf8');
}

test('V140-B9..B10: Header limpio sin Excel/SAP ni barra móvil superior, Checkout 4 campos y términos sin pre-check', () => {
  const header = readSiteFile('src/components/Header.astro');
  const desktopHeaderSection = header.split('<details class="header-mobile-menu"')[0] || header;
  assert.equal(header.includes('header-bom-link'), false, 'Header no debe incluir .header-bom-link redundante');
  assert.equal(desktopHeaderSection.includes('Excel / SAP'), false, 'Header no debe mostrar Excel / SAP en escritorio');
  assert.ok(header.includes('.header-utility-strip { display: none; }'), 'Header debe ocultar franja superior en móvil <= 768px');

  const wizard = readSiteFile('src/components/QuoteWizard.astro');
  const privateListPanel = readSiteFile('src/components/QuotePrivateListPanel.astro');
  const checkoutMarkup = `${wizard}\n${privateListPanel}`;
  assert.ok(wizard.includes('id="qw-required-contact-fields"'), 'QuoteWizard debe agrupar #qw-required-contact-fields');
  assert.ok(wizard.includes('id="qw-advanced-erp-drawer"'), 'QuoteWizard debe mover entrega y folio ERP opcionales a drawer #qw-advanced-erp-drawer');
  assert.equal(wizard.includes('id="qw-optional-logistics-drawer"'), false, 'QuoteWizard debe purgar id legado qw-optional-logistics-drawer');
  assert.ok(wizard.includes('id="qw-mining-units-datalist"') && wizard.includes('list="qw-mining-units-datalist"'), 'QuoteWizard debe conectar #wb-company a #qw-mining-units-datalist (52 unidades)');
  assert.ok(wizard.includes('id="gate-lead-status"'), 'QuoteWizard debe exponer retroalimentación visible #gate-lead-status');
  assert.equal(wizard.includes('EN 1 PANTALLA'), false, 'QuoteWizard no debe incluir jerga interna EN 1 PANTALLA');
  for (const fieldId of ['wb-name', 'wb-email', 'wb-company', 'wb-phone']) {
    assert.match(wizard, new RegExp(`id="${fieldId}"[^>]*required`), `Campo ${fieldId} debe ser obligatorio en Paso 2`);
  }
  assert.equal(/id="wb-g5-advance-confirm"[^>]*checked/.test(wizard), false, '#wb-g5-advance-confirm no debe venir pre-marcado');
  assert.ok(wizard.includes('id="qw-empty-state-card"') && wizard.includes('data-empty-recovery-cta="1"'), 'QuoteWizard debe exponer tarjeta de recuperación vacía con CTA');
  assert.ok(checkoutMarkup.includes('id="qw-private-parts-input"'), 'QuoteWizard debe exponer captura privada de códigos/Excel (#qw-private-parts-input)');
  assert.ok(checkoutMarkup.includes('id="qw-private-parts-apply-btn"'), 'QuoteWizard debe priorizar #qw-private-parts-apply-btn en captura privada (D10-V17)');

  assert.equal(deriveCheckoutViewState({ items: [], privatePartList: [] }).mode, 'empty');
  assert.equal(deriveCheckoutViewState({ items: [], privatePartList: ['E4147'] }).mode, 'private_list');
  assert.equal(deriveCheckoutViewState({ items: [{ id: 'X' }], privatePartList: [], lane: 'OC_SAP' }).selectedLane, 'OC_SAP');

  const matched = matchMiningUnitFromCatalog('San Dimas (Tayoltita, Durango)');
  assert.equal(matched?.groupId, 'first-majestic');
  const leadFeedbackOk = buildLeadGateFeedback({ company: 'San Dimas (Tayoltita, Durango)', lang: 'es' });
  assert.equal(leadFeedbackOk.statusClass, 'ok');
  assert.equal(leadFeedbackOk.classification, 'PRIORITY_MINING_PLANT');
  assert.ok(leadFeedbackOk.message.includes('First Majestic Silver Corp.'));
  const leadFeedbackIdle = buildLeadGateFeedback({ company: '', lang: 'es' });
  assert.equal(leadFeedbackIdle.statusClass, 'idle');

  const tray = readSiteFile('src/components/QuickOrderTray.astro');
  assert.equal(/id="smat-qtray-g5-advance"[^>]*checked/.test(tray), false, '#smat-qtray-g5-advance no debe venir pre-marcado');
});

test('V15-A13..A14: Canonicalización SHA-256 idempotente, lista_partidas_privada, rate-limit y deduplicación TTL 600s en Code.gs', async () => {
  const c1 = canonicalizeValue({ b: 2, a: { z: 9, m: 1 } });
  const c2 = canonicalizeValue({ a: { m: 1, z: 9 }, b: 2 });
  assert.equal(JSON.stringify(c1), JSON.stringify(c2));

  const k1 = await buildIdempotencyKey({ folio: 'SMAT-1', correo: 'a@b.mx', empresa: 'Mina', lista_partidas_privada: 'D4147A05' });
  const k2 = await buildIdempotencyKey({ lista_partidas_privada: 'D4147A05', empresa: 'Mina', correo: 'a@b.mx', folio: 'SMAT-1' });
  assert.ok(k1.startsWith('smat-idem-') && k1 === k2, 'buildIdempotencyKey debe ser determinista independiente del orden');

  const hpRes = await dispatchLeadWebhookAsync({ website: 'bot-spam' }, 'web_quote_outbox', 'https://example.com/exec');
  assert.deepEqual(hpRes, { httpStatus: 403, dispatched: false, error: 'honeypot_blocked' });

  const placeholderRes = await dispatchLeadWebhookAsync({ contact_name: 'Ana' }, 'web_quote_outbox', 'https://script.google.com/macros/s/PLACEHOLDER/exec');
  assert.deepEqual(placeholderRes, { httpStatus: 0, dispatched: false });

  const origFetch = globalThis.fetch;
  try {
    let seenBody = null;
    globalThis.fetch = async (_url, opts) => {
      seenBody = JSON.parse(opts.body);
      return {
        status: 200,
        ok: true,
        text: async () => JSON.stringify({ status: 'ok', code: 200, folio: 'SMAT-2026-1001' }),
      };
    };
    const okRes = await dispatchLeadWebhookAsync({ contact_name: 'Ing. Pérez', email_address: 'p@mina.mx', lista_partidas_privada: 'C2017MR55 x 2' }, 'web_quote_outbox', 'https://script.google.com/macros/s/LIVE_REAL_DEPLOY_ID/exec');
    assert.equal(okRes.httpStatus, 200);
    assert.equal(okRes.dispatched, true);
    assert.equal(seenBody.lista_partidas_privada, 'C2017MR55 x 2');
    assert.ok(seenBody.idempotency_key.startsWith('smat-idem-'));

    globalThis.fetch = async () => ({
      status: 200,
      ok: true,
      text: async () => JSON.stringify({ status: 'busy', code: 503, message: 'Lead intake busy' }),
    });
    const busyRes = await dispatchLeadWebhookAsync({ contact_name: 'Ing. Pérez' }, 'web_quote_outbox', 'https://script.google.com/macros/s/LIVE_REAL_DEPLOY_ID/exec');
    assert.equal(busyRes.httpStatus, 503);
    assert.equal(busyRes.dispatched, false);

    globalThis.fetch = async () => {
      throw new Error('timeout');
    };
    const errRes = await dispatchLeadWebhookAsync({ contact_name: 'Ing. Pérez' }, 'web_quote_outbox', 'https://script.google.com/macros/s/LIVE_REAL_DEPLOY_ID/exec');
    assert.equal(errRes.httpStatus, 503);
    assert.equal(errRes.dispatched, false);

    // SLICE-V24-A14: HTTP 500 server failure fallback cleanly preserves non-dispatched state
    globalThis.fetch = async () => ({
      status: 500,
      ok: false,
      text: async () => 'Internal Server Error',
    });
    const http500Res = await dispatchLeadWebhookAsync({ contact_name: 'Ing. Pérez' }, 'web_quote_outbox', 'https://script.google.com/macros/s/LIVE_REAL_DEPLOY_ID/exec');
    assert.equal(http500Res.dispatched, false);
    assert.equal(http500Res.httpStatus >= 500, true);
  } finally {
    globalThis.fetch = origFetch;
  }

  const gsSrc = readSiteFile('tools/google_apps_script/Code.gs');
  assert.ok(gsSrc.includes('if (!lock.tryLock(10000))') && gsSrc.includes('code: 503'), 'Code.gs debe validar lock.tryLock y responder 503 si está ocupado');
  assert.ok(gsSrc.includes('checkRateLimitBuckets') && gsSrc.includes('code: 429'), 'Code.gs debe validar 4 cubetas CacheService y responder 429');
  assert.ok(gsSrc.includes('cache.put("idem_" + idempotencyKey, folio, 600)'), 'Code.gs debe deduplicar idempotency_key con TTL 600s');
  assert.ok(gsSrc.includes('lista_partidas_privada'), 'Code.gs debe registrar columna lista_partidas_privada');

  const csvHeader = readSiteFile('tools/sheets_template/leads_header_template.csv').split(/\r?\n/)[0];
  assert.ok(csvHeader.includes('idempotency_key') && csvHeader.includes('lista_partidas_privada'));

  const outboxPayload = buildFullQuoteOutboxPayload({
    folio: 'SMAT-2026-9910',
    name: 'Ing. Ruiz',
    company: 'Minera San Martín',
    phone: '6181234567',
    email: 'compras@mina.mx',
    details: 'Bomba #2',
    lane: 'OC_SAP',
    mining_group: 'GRUPO_MEXICO',
    mining_unit: 'Buenavista del Cobre',
    intent: 'opex_paro',
    destination: 'Flete directo a unidad',
    g5_advance_confirmed: true,
    items: [{ skuId: 'SMAT-PUMP-IMP-AH', size: '3x2', material: 'A05', qty: 2, unitWeightKg: 18 }],
    privatePartList: ['D4147A05 x 1'],
    lang: 'es',
  });
  assert.equal(outboxPayload.items.length, 1);
  assert.equal(outboxPayload.items[0].size, '3x2');
  assert.equal(outboxPayload.lane, 'OC_SAP');
  assert.equal(outboxPayload.mining_unit, 'Buenavista del Cobre');
  assert.equal(outboxPayload.g5_advance_confirmed, true);
  assert.equal(outboxPayload.lista_partidas_privada, 'D4147A05 x 1');
  const waUrl = buildWhatsappOrderUrl(outboxPayload);
  assert.ok(waUrl.startsWith('https://wa.me/526183670664?text='));
  assert.ok(decodeURIComponent(waUrl).includes('SMAT-PUMP-IMP-AH (3x2 A05) x2'));
  assert.ok(decodeURIComponent(waUrl).includes('Buenavista del Cobre'));
  const binderSrc = readSiteFile('src/scripts/quoteOutboxDomBinder.js');
  assert.ok(binderSrc.includes('queuedIdempotencyKey'), 'Outbox debe liquidar HTTP 200 con la misma llave SHA-256 encolada');
  assert.equal(binderSrc.includes('idempotencyKey: `${folio}:'), false, 'Prohibido liquidar con folio:email distinto al SHA-256 encolado');
  const transportSrc = readSiteFile('src/scripts/leadWebhookTransport.js');
  assert.ok(transportSrc.includes('PUBLIC_LEAD_INTAKE_URL'), 'Transporte debe resolver PUBLIC_LEAD_INTAKE_URL con prioridad');
  assert.ok(gsSrc.includes('modalidad_compra') && csvHeader.includes('modalidad_compra') && csvHeader.includes('confirmacion_anticipo_g5'));
  assert.ok(gsSrc.includes("event_type") && gsSrc.includes("telemetry") && gsSrc.includes("items_json") && gsSrc.includes("_sig"));
  assert.ok(readSiteFile('src/components/CheckoutOrderSummary.astro').includes('id="qw-wa-fallback-link"'));
  assert.ok(readSiteFile('src/components/QuoteWizard.astro').includes('id="qw-checkout-form"') && readSiteFile('src/components/QuoteWizard.astro').includes('novalidate'));
  assert.ok(readSiteFile('src/components/CheckoutOrderSummary.astro').includes('id="live-folio"'));
  assert.ok(fs.existsSync(path.join(SITE_ROOT, '.env.example')));
});

test('V27-A09/A10: Edge /api/rfq relay (POST/405, honeypot, HMAC-SHA256, [SMAT-DGO], 4xx/5xx honest)', async () => {
  const getRes = await processRfqEdgeRelay({ method: 'GET', body: null, env: {} });
  assert.equal(getRes.status, 405);

  const botRes = await processRfqEdgeRelay({ method: 'POST', body: { website: 'spam-bot' }, env: {} });
  assert.equal(botRes.status, 403);

  const missingContact = validateRfqSubmissionBody({ items: [{ skuId: 'X' }] });
  assert.equal(missingContact.ok, false);
  assert.equal(missingContact.status, 400);

  const unconfiguredRes = await processRfqEdgeRelay({
    method: 'POST',
    body: {
      folio: 'SMAT-2026-4040',
      contact_name: 'Ing. Garza',
      email_address: 'garza@mina.mx',
      lista_partidas_privada: 'E4147 x 2',
    },
    env: {},
  });
  assert.equal(unconfiguredRes.status, 503);
  assert.equal(unconfiguredRes.payload.status, 'offline_queued');

  const sig = await signLeadPayloadHmacSha256('{"folio":"F1"}', 'top-secret');
  assert.match(sig, /^[a-f0-9]{64}$/);

  let forwardedHeaders = null;
  let forwardedPayload = null;
  const okRelay = await processRfqEdgeRelay({
    method: 'POST',
    body: {
      folio: 'SMAT-2026-5050',
      contact_name: 'Ing. Mendoza',
      email_address: 'mendoza@mina.mx',
      subject: '[SMAT-DGO] Requisición Bomba 6x4',
      idempotency_key: 'smat-idem-test123',
      items: [{ skuId: 'SMAT-PUMP-IMP-AH', qty: 1 }],
    },
    env: { GSHEET_WEBHOOK_URL: 'https://script.google.com/macros/s/LIVE_OK/exec', RFQ_HMAC_SECRET: 'sec-key' },
    fetchImpl: async (_url, opts) => {
      forwardedHeaders = opts.headers;
      forwardedPayload = JSON.parse(opts.body);
      return { ok: true, status: 200, text: async () => JSON.stringify({ code: 200, folio: 'SMAT-2026-5050' }) };
    },
  });
  assert.equal(okRelay.status, 200);
  assert.equal(okRelay.payload.status, 'confirmed_server');
  assert.equal(forwardedHeaders['X-SMAT-Idempotency-Key'], 'smat-idem-test123');
  assert.ok(forwardedHeaders['X-SMAT-Signature'].startsWith('sha256='));
  assert.ok(forwardedPayload.subject.startsWith('[SMAT-DGO]'));
  assert.ok(typeof forwardedPayload._ts === 'number' && typeof forwardedPayload._sig === 'string' && /^[a-f0-9]{64}$/.test(forwardedPayload._sig));

  const upstreamErr = await processRfqEdgeRelay({
    method: 'POST',
    body: {
      folio: 'SMAT-2026-5051',
      contact_name: 'Ing. Mendoza',
      email_address: 'mendoza@mina.mx',
      items: [{ skuId: 'SMAT-PUMP-IMP-AH', qty: 1 }],
    },
    env: { GSHEET_WEBHOOK_URL: 'https://script.google.com/macros/s/LIVE_OK/exec' },
    fetchImpl: async () => ({ ok: false, status: 422, text: async () => JSON.stringify({ error: 'invalid_folio' }) }),
  });
  assert.equal(upstreamErr.status, 422);
  assert.equal(upstreamErr.payload.ok, false);

  const unknownTelemetryRes = await processRfqEdgeRelay({
    method: 'POST',
    body: { event_type: 'telemetry', event_name: 'nonexistent_telemetry_event', route_path: '/bombeo/' },
    env: {},
  });
  assert.equal(unknownTelemetryRes.status, 400);
  assert.equal(unknownTelemetryRes.payload.status, 'invalid_telemetry_event');

  // SLICE-MA99-A02/B15: KV sink activo para telemetry, cero fallback GSHEET_WEBHOOK_URL, y HMAC fail-closed en produccion
  let gasCalledForTelemetry = false;
  const prodMissingSecret = await processRfqEdgeRelay({
    method: 'POST',
    body: {
      folio: 'SMAT-2026-5052',
      contact_name: 'Ing. Mendoza',
      email_address: 'mendoza@mina.mx',
      items: [{ skuId: 'SMAT-PUMP-IMP-AH', qty: 1 }],
    },
    env: { CF_PAGES: '1', GSHEET_WEBHOOK_URL: 'https://script.google.com/macros/s/LIVE_OK/exec' },
    requestUrl: 'https://smatminerals.com/api/rfq',
  });
  assert.equal(prodMissingSecret.status, 503);
  assert.equal(prodMissingSecret.payload.status, 'hmac_secret_unconfigured');

  const kvStore = new Map();
  const persistedSurfaceTelemetry = await processRfqEdgeRelay({
    method: 'POST',
    body: { event_type: 'telemetry', event_name: 'commerce_surface_view', route_path: '/bombeo/' },
    env: {
      GSHEET_WEBHOOK_URL: 'https://script.google.com/macros/s/SHOULD_NOT_CALL/exec',
      SMAT_TELEMETRY_KV: {
        get: async (k) => kvStore.get(k) ?? null,
        put: async (k, v) => { kvStore.set(k, v); },
      },
    },
    fetchImpl: async () => { gasCalledForTelemetry = true; return { ok: true, status: 200 }; },
  });
  assert.equal(gasCalledForTelemetry, false, 'Telemetry nunca debe caer a GSHEET_WEBHOOK_URL');
  assert.equal(persistedSurfaceTelemetry.status, 200);
  assert.equal(persistedSurfaceTelemetry.payload.status, 'telemetry_persisted');
  assert.equal(persistedSurfaceTelemetry.payload.sink, 'kv');

  const persistedTelemetryRes = await processRfqEdgeRelay({
    method: 'POST',
    body: { event_type: 'telemetry', event_name: 'list_attach', route_path: '/cotizar/' },
    env: {
      SMAT_TELEMETRY_KV: {
        get: async (k) => kvStore.get(k) ?? null,
        put: async (k, v) => { kvStore.set(k, v); },
      },
    },
  });
  assert.equal(persistedTelemetryRes.status, 200);
  assert.equal(persistedTelemetryRes.payload.status, 'telemetry_persisted');
  assert.equal(persistedTelemetryRes.payload.sink, 'kv');
  assert.equal(persistedTelemetryRes.payload.count, 1);

  const waClickTelemetry = await processRfqEdgeRelay({
    method: 'POST',
    body: {
      event_type: 'telemetry',
      event_name: 'whatsapp_click',
      route_path: '/productos/impulsor-bomba-lodos-serie-ah/?mat=A05',
      sku_id: 'SMAT-PUMP-IMP-AH',
      variant: '6x4-A05',
    },
    env: {
      SMAT_TELEMETRY_KV: {
        get: async (k) => kvStore.get(k) ?? null,
        put: async (k, v) => { kvStore.set(k, v); },
      },
    },
  });
  assert.equal(waClickTelemetry.status, 200);
  assert.equal(waClickTelemetry.payload.event_name, 'whatsapp_click');
  assert.equal(waClickTelemetry.payload.sku_id, 'SMAT-PUMP-IMP-AH');
  assert.equal(waClickTelemetry.payload.variant, '6x4-A05');

  const unmatchedTelemetry = await processRfqEdgeRelay({
    method: 'POST',
    body: {
      event_type: 'telemetry',
      event_name: 'unmatched_oem_query',
      route_path: '/catalogo/',
      query_term: 'E4147-SPEC 6181234567 a@b.mx',
    },
    env: {
      SMAT_TELEMETRY_KV: {
        get: async (k) => kvStore.get(k) ?? null,
        put: async (k, v) => { kvStore.set(k, v); },
      },
    },
  });
  assert.equal(unmatchedTelemetry.status, 200);
  assert.equal(unmatchedTelemetry.payload.event_name, 'unmatched_oem_query');
  assert.equal(unmatchedTelemetry.payload.query_term, 'E4147-SPEC [num] [email]');

  const omniboxSrc = readSiteFile('src/scripts/catalogOmniboxSearch.js');
  assert.ok(omniboxSrc.includes("emitFunnelTelemetryEvent('unmatched_oem_query'"));
  const dispatcherSrc = readSiteFile('src/scripts/requisitionCartDispatcher.js');
  assert.ok(dispatcherSrc.includes('wa.me/526183670664') && dispatcherSrc.includes("emitFunnelTelemetryEvent('whatsapp_click'"));

  // SLICE-MA99-B06: Confirmacion explicita de unidad minera sin autocompletado ciego
  const wizardB06 = readSiteFile('src/components/QuoteWizard.astro');
  assert.ok(wizardB06.includes('id="qw-mining-unit-confirm-wrap"') && wizardB06.includes('id="qw-mining-unit-confirm-btn"'));
  const decoderSrc = readSiteFile('src/scripts/wizardMiningAndCodeDecoder.js');
  assert.ok(decoderSrc.includes('confirmBtn.onclick = () =>') && !decoderSrc.includes('altitudeM || 2200'));
});

test('PROS-W1 D08/D09: NAP postal code 34166 consistency and Application Engineering contact in /contacto/ and /en/contact/', () => {
  const dual = formatDualCheckoutPayload({ estimatedMxn: 18500, stockRegime: 'hay' });
  assert.ok(dual.hubLocation.includes('34166'), `hubLocation debe usar C.P. 34166, obtuvo: ${dual.hubLocation}`);
  assert.equal(dual.hubLocation.includes('34080'), false, 'hubLocation no debe conservar el C.P. obsoleto 34080');
  const passport = buildSmatVendorPassportPayload({ lang: 'es' });
  assert.equal(passport.jsonMetadata.postalCode, '34166');

  const esContact = readSiteFile('src/pages/contacto.astro');
  const enContact = readSiteFile('src/pages/en/contact.astro');
  assert.ok(esContact.includes('Guillermo Estefani') && esContact.includes('memo@smatminerals.com'));
  assert.ok(enContact.includes('Guillermo Estefani') && enContact.includes('memo@smatminerals.com'));
  assert.ok(esContact.includes('ventas@smatminerals.com') && enContact.includes('ventas@smatminerals.com'));
  assert.ok(esContact.includes('sales@smatminerals.com') && enContact.includes('sales@smatminerals.com'));

  for (const rel of [
    'src/pages/contacto.astro',
    'src/pages/en/contact.astro',
    'src/pages/aviso.astro',
    'src/pages/en/privacy.astro',
    'src/scripts/requisitionFormatters.js',
    'data/company.json',
  ]) {
    assert.equal(readSiteFile(rel).includes('contacto@smatminerals.com'), false, `${rel} no debe incluir el correo inexistente contacto@smatminerals.com`);
  }

  const forbiddenPromisesRe = /mismo\s+d[ií]a|same[- ]day|cotejo\s+(?:f[ií]sico|dimensional)\s+1:1|plantilla\s+maestra|master\s+gauge|master\s+template|witness\s+inspection|12\s+a\s+24\s+horas|mismo\s+d[ií]a\s+a\s+24/i;
  for (const rel of [
    'src/pages/contacto.astro',
    'src/pages/en/contact.astro',
    'src/pages/garantia.astro',
    'src/pages/en/warranty.astro',
    'src/scripts/requisitionFormatters.js',
    'src/scripts/emergencySpareHelper.js',
    'data/company.json',
    'data/trust.json',
    'data/mining_districts_guides.json',
    'public/llms.txt',
  ]) {
    assert.equal(forbiddenPromisesRe.test(readSiteFile(rel)), false, `${rel} no debe prometer mismo dia, 24h ni cotejo 1:1`);
  }

  const forbiddenFoundryOrOriginRe = /Durango\s+Foundry|Durango-Manufactured|Wear\s+Spares\s+Manufacturer|master-template|anticipo\s+para\s+fundici[oó]n|casting\s+advance|XRF\s+en\s+SMAT\s+Durango|dur[oó]metro\s+Brinell|\bchina\b|\bchinos\b/i;
  for (const rel of [
    'src/components/Header.astro',
    'src/pages/nosotros.astro',
    'src/pages/en/about.astro',
    'src/pages/garantia.astro',
    'src/pages/en/warranty.astro',
    'src/components/QuoteWizard.astro',
    'src/scripts/quoteWizardController.js',
    'src/scripts/seoSerpBudget.js',
    'src/scripts/seoStructuredData.js',
    'tools/build_product_pdfs.mjs',
    'public/llms.txt',
    'public/llms-full.txt',
  ]) {
    assert.equal(forbiddenFoundryOrOriginRe.test(readSiteFile(rel)), false, `${rel} no debe afirmar fundicion propia, laboratorio en bodega ni origen extranjero`);
  }

  const unsourcedCaseMetricsRe = /54\s+d[ií]as|12\.8%|140\s+m|\+1\.4%|2\.5\s+paros|665\s+HB|REGISTROS\s+DE\s+TURNO/i;
  for (const rel of ['data/cases.json', 'src/components/CaseCards.astro']) {
    assert.equal(unsourcedCaseMetricsRe.test(readSiteFile(rel)), false, `${rel} no debe contener metricas ilustrativas sin fuente verificada`);
  }

  const distPagesForMxNaturalization = [
    'dist/index.html',
    'dist/nosotros/index.html',
    'dist/bombeo/index.html',
    'dist/cotizar/index.html',
    'dist/productos/bomba-vertical-lodos-sumidero-sp/index.html',
    'dist/productos/lote-humedo-554-bomba-ah/index.html',
  ];
  const forbiddenCalquesDistRe = /secar\s+relaves|Bomba\s+Vertical\s+(?:Cantilever\s+para\s+Lodos\s+en\s+)?Sumidero|Lote\s+(?:de\s+)?Extremo\s+H[uú]medo|partes\s+h[uú]medas\s+verificadas|Hacemos\s+piezas\s+de\s+uso\s+rudo|env[ií]o\s+a\s+tu\s+mina\s+hoy|We\s+make\s+tough\s+wear\s+parts|altitud\s+de\s+la\s+faena|b[aá]scula[^<]{0,30}marcy/i;
  for (const rel of distPagesForMxNaturalization) {
    const absPath = path.join(SITE_ROOT, rel);
    if (fs.existsSync(absPath)) {
      const html = fs.readFileSync(absPath, 'utf8');
      assert.equal(forbiddenCalquesDistRe.test(html), false, `${rel} no debe contener calcos de traducción ni afirmaciones de fabricación propia`);
    }
  }
});
