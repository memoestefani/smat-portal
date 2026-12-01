import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { dispatchLeadWebhookAsync } from '../src/scripts/leadWebhookTransport.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SITE_ROOT = path.resolve(__dirname, '..');

function readSiteFile(relPath) {
  return fs.readFileSync(path.join(SITE_ROOT, relPath), 'utf8');
}

test('V140-B9..B10: Header limpio sin Excel/SAP ni barra móvil superior, Checkout 4 campos y términos sin pre-check', () => {
  const header = readSiteFile('src/components/Header.astro');
  assert.equal(header.includes('header-bom-link'), false, 'Header no debe incluir .header-bom-link redundante');
  assert.equal(header.includes('Excel / SAP'), false, 'Header no debe mostrar Excel / SAP en escritorio');
  assert.ok(header.includes('.header-utility-strip { display: none; }'), 'Header debe ocultar franja superior en móvil <= 768px');

  const wizard = readSiteFile('src/components/QuoteWizard.astro');
  assert.ok(wizard.includes('id="qw-required-contact-fields"'), 'QuoteWizard debe agrupar #qw-required-contact-fields');
  assert.ok(wizard.includes('id="qw-optional-logistics-drawer"'), 'QuoteWizard debe mover entrega y folio opcionales a drawer');
  for (const fieldId of ['wb-name', 'wb-email', 'wb-company', 'wb-phone']) {
    assert.match(wizard, new RegExp(`id="${fieldId}"[^>]*required`), `Campo ${fieldId} debe ser obligatorio en Paso 2`);
  }
  assert.equal(/id="wb-g5-advance-confirm"[^>]*checked/.test(wizard), false, '#wb-g5-advance-confirm no debe venir pre-marcado');
  assert.ok(wizard.includes('.workbench-split[data-wb-has-items="0"] [data-qw-next-step="2"]'), 'QuoteWizard debe ocultar botón Continuar si el carrito está vacío');

  const tray = readSiteFile('src/components/QuickOrderTray.astro');
  assert.equal(/id="smat-qtray-g5-advance"[^>]*checked/.test(tray), false, '#smat-qtray-g5-advance no debe venir pre-marcado');
});

test('V140-B11: Contrato transporte HTTP 200 honesto (Apps Script JSON code === 200 vs 503 busy) y Code.gs tryLock', async () => {
  const hpRes = await dispatchLeadWebhookAsync({ website: 'bot-spam' }, 'web_quote_outbox', 'https://example.com/exec');
  assert.deepEqual(hpRes, { httpStatus: 403, dispatched: false, error: 'honeypot_blocked' });

  const placeholderRes = await dispatchLeadWebhookAsync({ contact_name: 'Ana' }, 'web_quote_outbox', 'https://script.google.com/macros/s/PLACEHOLDER/exec');
  assert.deepEqual(placeholderRes, { httpStatus: 0, dispatched: false });

  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({
      status: 200,
      ok: true,
      text: async () => JSON.stringify({ status: 'success', code: 200, folio: 'SMAT-2026-1001' }),
    });
    const okRes = await dispatchLeadWebhookAsync({ contact_name: 'Ing. Pérez', email_address: 'p@mina.mx' }, 'web_quote_outbox', 'https://script.google.com/macros/s/LIVE_REAL_DEPLOY_ID/exec');
    assert.equal(okRes.httpStatus, 200);
    assert.equal(okRes.dispatched, true);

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
  } finally {
    globalThis.fetch = origFetch;
  }

  const gsSrc = readSiteFile('tools/google_apps_script/Code.gs');
  assert.ok(gsSrc.includes('if (!lock.tryLock(10000))') && gsSrc.includes('code: 503'), 'Code.gs debe validar lock.tryLock y responder 503 si está ocupado');
});
