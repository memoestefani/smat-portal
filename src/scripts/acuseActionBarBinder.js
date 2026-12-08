// @ts-check
/**
 * acuseActionBarBinder.js
 * ---------------------------------------------------------------------------
 * Costura modular LCOM4 = 1 (`SLICE-RCB-08`) para los controles de acción
 * del Acuse Formal B2B (/acuse/ y /en/thank-you/):
 *  - Co-primarios: PDF A4 + WhatsApp con folio y masa + baliza `whatsapp_click`
 *  - Secundarios: Copiar SAP plaintext, exportar TSV, Reordenar, .vcf y .json
 */

import {
  buildAcuseSapTsvExport,
  buildAcuseVendorPassportJson,
} from './acuseExportFormatters.js';
import {
  bindVendorPassportDownloadButtons,
  buildSmatVendorVcardString,
} from './vendorPassportAndTradeInController.js';

/**
 * Envía evento no bloqueante hacia `/api/rfq` respetando el contrato cerrado.
 * @param {string} folio
 * @param {string} waHref
 */
function emitAcuseWhatsappClick(folio, waHref) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  try {
    const lang = document.documentElement?.lang === 'en' ? 'en' : 'es';
    const routePath = String(window.location?.pathname || '/acuse/').split('?')[0].slice(0, 128);
    const body = JSON.stringify({
      event_type: 'telemetry',
      event_name: 'whatsapp_click',
      route_path: routePath,
      sku_id: String(folio || 'SMAT-ACUSE').slice(0, 48),
      variant: 'acuse_folio',
      lang,
      target: waHref ? 'wa.me/526183670664' : '',
    });
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const ok = navigator.sendBeacon('/api/rfq', new Blob([body], { type: 'application/json' }));
      if (ok) return;
    }
    if (typeof fetch === 'function') {
      void fetch('/api/rfq', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: true,
      }).catch(() => {});
    }
  } catch { /* silent non-blocking telemetry */ }
}

/**
 * Enlaza todos los botones de acción y exportación en `/acuse/`.
 * @param {{
 *   doc?: Document,
 *   isEn: boolean,
 *   uiLang: string,
 *   folio: string,
 *   selectedLaneParam: string,
 *   activeCircuit: string,
 *   codigo: string,
 *   leadItem: Record<string, any> | null,
 *   trayState: { items?: Array<any> },
 *   sapBlockText: string,
 *   rowValues: Array<string>,
 *   waPrefilledHref: string,
 * }} ctx
 */
export function bindAcuseActionBar(ctx) {
  const doc = ctx.doc || (typeof document !== 'undefined' ? document : null);
  if (!doc) return;

  const {
    isEn,
    uiLang,
    folio,
    selectedLaneParam,
    activeCircuit,
    codigo,
    leadItem,
    trayState,
    sapBlockText,
    rowValues,
    waPrefilledHref,
  } = ctx;

  for (const linkId of ['acuse-whatsapp-folio-link', 'acuse-banner-wa-link']) {
    const waLink = doc.getElementById(linkId);
    if (waLink) {
      if (waPrefilledHref) waLink.setAttribute('href', waPrefilledHref);
      if (waLink.getAttribute('data-wa-acuse-bound') !== '1') {
        waLink.setAttribute('data-wa-acuse-bound', '1');
        waLink.addEventListener('click', () => {
          emitAcuseWhatsappClick(folio, waLink.getAttribute('href') || waPrefilledHref);
        });
      }
    }
  }

  const copySapBtn = doc.getElementById('copy-sap-acuse-btn');
  if (copySapBtn) {
    copySapBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(sapBlockText);
        copySapBtn.textContent = isEn ? 'SAP Text Copied' : 'Texto SAP Copiado';
      } catch { /* clipboard unavailable */ }
    };
  }

  const dlTsvBtn = doc.getElementById('download-tsv-acuse-btn');
  if (dlTsvBtn) {
    dlTsvBtn.onclick = () => {
      const tsv = buildAcuseSapTsvExport({
        isEn,
        uiLang,
        selectedLaneParam,
        trayItems: trayState?.items || [],
        rowValues,
      });
      const blob = new Blob(['\uFEFF' + tsv], { type: 'text/tab-separated-values;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = doc.createElement('a');
      a.href = url;
      a.download = `${folio}_SAP_ERP.tsv`;
      doc.body.appendChild(a);
      a.click();
      doc.body.removeChild(a);
      URL.revokeObjectURL(url);
    };
  }

  bindVendorPassportDownloadButtons(doc, uiLang);

  const vcardBtn = doc.getElementById('download-vendor-vcard-btn');
  if (vcardBtn) {
    vcardBtn.onclick = () => {
      const vcf = buildSmatVendorVcardString();
      const blob = new Blob([vcf], { type: 'text/vcard;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = doc.createElement('a');
      a.href = url;
      a.download = 'SMAT_Minerals_Vendor_Passport.vcf';
      doc.body.appendChild(a);
      a.click();
      doc.body.removeChild(a);
      URL.revokeObjectURL(url);
    };
  }

  const jsonBtn = doc.getElementById('download-vendor-json-btn');
  if (jsonBtn) {
    jsonBtn.onclick = () => {
      const payload = buildAcuseVendorPassportJson({
        isEn,
        uiLang,
        selectedLaneParam,
        activeCircuit,
        codigo,
        leadItem,
      });
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = doc.createElement('a');
      a.href = url;
      a.download = 'SMAT_Minerals_Vendor_Passport.json';
      doc.body.appendChild(a);
      a.click();
      doc.body.removeChild(a);
      URL.revokeObjectURL(url);
    };
  }

  const reorderLink = doc.getElementById('reorder-ss-link');
  if (reorderLink && Array.isArray(trayState?.items) && trayState.items.length > 0) {
    try {
      const ser = trayState.items.map((i) => `${encodeURIComponent(i.id)}:${i.qty}:STOCK_SS`).join(',');
      const baseQuote = isEn ? '/en/quote/' : '/cotizar/';
      reorderLink.setAttribute('href', `${baseQuote}?reorder=1&tray=${ser}#rfq`);
    } catch { /* malformed tray state */ }
  }
}
