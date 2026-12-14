// @ts-check
/**
 * wizardMiningAndCodeDecoder.js
 * ---------------------------------------------------------------------------
 * Sub-módulo extraído por Costura Limpia LCOM4 = 1 (∂(C) = 0, D9-V37 / DEB-V37-01)
 * desde quoteWizardController.js.
 *
 * Responsabilidades:
 * 1. Proyección declarativa DOM ([data-wb-field] / [data-wb-bind]) y FORMATTERS_BY_FIELD.
 * 2. Codificación y decodificación determinista de códigos institucionales SMAT y piezas atómicas.
 * 3. Inferencia de perfiles reológicos por unidad minera (resolveMiningUnitPulpPreset) y dominio corporativo.
 * 4. Compresión de fotografías de placa en memoria (Canvas -> JPEG Blob) sin servidor.
 */

import { generateSmatPartCode } from './urlContextAndPartCodeParser.js';
import { resolveMiningDistrictPreset } from './ephemeralTelemetryStore.js';
import { validatePlantLeadInput } from './slurryEngine.js';
import { MINING_GROUPS_CATALOG } from './wizardCatalogData.js';

/**
 * Resuelve los parámetros reológicos pre-calibrados (Cw, d80, Ss, pH, Q, altitud) para una unidad minera
 * @param {any} groupObj
 * @param {any} unitObj
 * @param {number} [currentAltitude=2400]
 */
export function resolveMiningUnitPulpPreset(groupObj, unitObj, currentAltitude = 2400) {
  if (!groupObj || !unitObj) return null;
  const profileText = unitObj.pulp_profile || '';
  const pLower = profileText.toLowerCase();
  const districtPreset = resolveMiningDistrictPreset(groupObj.id || unitObj.name) || {};
  let presetCw = districtPreset.solidsCw || 45;
  let presetD80 = districtPreset.d80Microns || 180;
  let presetSg = districtPreset.solidsSg || 2.8;
  const presetAlt = districtPreset.altitudeM || currentAltitude;
  const presetPh = districtPreset.pulpPh || 7.5;
  const presetFlow = districtPreset.flowM3h || 180;

  if (pLower.includes('hierro') || pLower.includes('ferro') || pLower.includes('manganeso') || pLower.includes('pellet')) {
    presetCw = 60;
    presetD80 = 190;
    presetSg = 4.1;
  } else if (pLower.includes('alta densidad') || pLower.includes('abrasiv') || pLower.includes('skarn') || pLower.includes('cobre') || pLower.includes('sag') || pLower.includes('pesad')) {
    presetCw = 56;
    presetD80 = 210;
    presetSg = 3.2;
  } else if (pLower.includes('jales') || pLower.includes('relave') || pLower.includes('espesad') || pLower.includes('filtr')) {
    presetCw = 58;
    presetD80 = 135;
    presetSg = 2.9;
  } else if (pLower.includes('flotaci') || pLower.includes('cianura') || pLower.includes('fina')) {
    presetCw = 40;
    presetD80 = 105;
    presetSg = 2.7;
  }

  return {
    profileText,
    companyLabel: `${groupObj.name} / ${String(unitObj.name || '').split('(')[0].trim()}`,
    destinationLabel: unitObj.name || '',
    presetFlow,
    presetCw,
    presetD80,
    presetSg,
    presetPh,
    presetAlt
  };
}

/**
 * Busca el grupo minero correspondiente al dominio de un correo corporativo
 * @param {string} [email='']
 * @param {readonly any[]} [miningGroups=[]]
 */
export function matchMiningGroupByEmailDomain(email = '', miningGroups = []) {
  const clean = String(email || '').trim();
  if (!clean.includes('@') || !Array.isArray(miningGroups)) return null;
  const domain = clean.split('@')[1]?.toLowerCase().trim();
  if (!domain) return null;
  return miningGroups.find((g) => Array.isArray(g.domains) && g.domains.includes(domain)) || null;
}

/**
 * Proyecta en vivo la telemetría geológico-metalúrgica de la unidad o distrito
 * minero activo hacia `#wb-mining-preset-telemetry` en `/cotizar/` (`D9-V48`).
 *
 * @param {ParentNode | null} root
 * @param {string | Record<string, any> | null} queryOrPreset
 * @param {string} [lang]
 */
export function renderMiningPresetTelemetry(
  root = typeof document !== 'undefined' ? document : null,
  queryOrPreset = '',
  lang = 'es'
) {
  if (!root || typeof root.querySelector !== 'function') return null;
  const el = /** @type {HTMLElement | null} */ (root.querySelector('#wb-mining-preset-telemetry, [data-mining-preset-telemetry]'));
  const preset = typeof queryOrPreset === 'string'
    ? resolveMiningDistrictPreset(queryOrPreset)
    : (queryOrPreset && queryOrPreset.matched ? queryOrPreset : null);

  if (!preset) {
    if (el) {
      if (el.style) el.style.display = 'none';
      el.textContent = '';
      if (typeof el.removeAttribute === 'function') {
        el.removeAttribute('data-preset-group');
      }
    }
    return null;
  }

  const isEn = String(lang).toLowerCase() === 'en';
  const groupName = String(preset.groupName || preset.groupId || '');
  const unitName = String(preset.unitName || preset.mineName || '');
  const pulpProfile = String(preset.pulpProfileEs || preset.pulpProfile || '');
  const alt = Number(preset.altitudeMsnm ?? preset.altitudeM ?? 2200);
  const sg = Number(preset.solidsSg ?? 2.8);
  const cw = Number(preset.solidsCw ?? preset.solidsPct ?? 48);
  const d80 = Number(preset.d80Microns ?? 180);
  const ph = Number(preset.pulpPh ?? 7.5);
  const flow = Number(preset.flowM3h ?? preset.presetFlow ?? 180);

  if (el) {
    if (el.style) el.style.display = 'block';
    if (typeof el.setAttribute === 'function') {
      el.setAttribute('data-preset-group', String(preset.groupId || ''));
    }
    const headerHtml = isEn
      ? `<strong>${groupName} — ${unitName}</strong>: ${pulpProfile} · Altitude <strong>${alt} masl</strong> · Ss <strong>${sg.toFixed(1)}</strong> · Cw <strong>${cw}%</strong> · d80 <strong>${d80} µm</strong> · <strong>pH ${ph.toFixed(1)}</strong>`
      : `<strong>${groupName} — ${unitName}</strong>: ${pulpProfile} · Altitud <strong>${alt} m s.n.m.</strong> · Ss <strong>${sg.toFixed(1)}</strong> · Cw <strong>${cw}%</strong> · d80 <strong>${d80} µm</strong> · <strong>pH ${ph.toFixed(1)}</strong>`;
    const stripHtml = `<div class="qw-preset-edit-grid font-mono-tech" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(95px,1fr));gap:0.35rem;margin-top:0.4rem;">`
      + `<label>Q (m³/h)<input type="number" data-mining-preset-edit="presetFlow" value="${flow}" min="10" max="3000" step="5" class="wb-input" /></label>`
      + `<label>Cw (%)<input type="number" data-mining-preset-edit="presetCw" value="${cw}" min="10" max="75" step="1" class="wb-input" /></label>`
      + `<label>d80 (µm)<input type="number" data-mining-preset-edit="presetD80" value="${d80}" min="25" max="2000" step="5" class="wb-input" /></label>`
      + `<label>Ss<input type="number" data-mining-preset-edit="presetSg" value="${sg.toFixed(2)}" min="1.2" max="5.0" step="0.05" class="wb-input" /></label>`
      + `<label>pH<input type="number" data-mining-preset-edit="presetPh" value="${ph.toFixed(1)}" min="1.0" max="14.0" step="0.1" class="wb-input" /></label>`
      + `<label>${isEn ? 'Alt (m)' : 'Alt (msnm)'}<input type="number" data-mining-preset-edit="presetAlt" value="${alt}" min="0" max="5000" step="50" class="wb-input" /></label>`
      + `</div>`;
    el.innerHTML = `${headerHtml}${stripHtml}`;
  }

  return preset;
}

/**
 * @param {any} root
 */
export function initMiningPresetTelemetryBridge(root = typeof document !== 'undefined' ? document : null) {
  if (!root || typeof root.getElementById !== 'function') return null;
  const companyInputEl = /** @type {HTMLInputElement | null} */ (root.getElementById('wb-company'));
  const syncFromControls = () => {
    const lang = root.documentElement?.lang?.toLowerCase().startsWith('en') ? 'en' : 'es';
    const query = String(companyInputEl?.value || '').trim();
    return renderMiningPresetTelemetry(root, query, lang);
  };
  const telemetryBox = root.querySelector('#wb-mining-preset-telemetry, [data-mining-preset-telemetry]');
  if (companyInputEl && companyInputEl.dataset?.smatPresetTelemetryInit !== '1') {
    if (companyInputEl.dataset) companyInputEl.dataset.smatPresetTelemetryInit = '1';
    companyInputEl.addEventListener('change', syncFromControls);
    companyInputEl.addEventListener('input', syncFromControls);
  }
  if (telemetryBox && !telemetryBox.dataset?.smatPresetEditBound) {
    if (telemetryBox.dataset) telemetryBox.dataset.smatPresetEditBound = '1';
    telemetryBox.addEventListener('change', (evt) => {
      const target = /** @type {HTMLInputElement | null} */ (evt?.target);
      const key = target?.getAttribute?.('data-mining-preset-edit');
      if (!target || !key || typeof window === 'undefined') return;
      try {
        telemetryBox.setAttribute(`data-${key.toLowerCase()}`, String(target.value || ''));
        window.dispatchEvent(new CustomEvent('smat:mining-preset-edited', { detail: { field: key, value: Number(target.value) } }));
      } catch (_e) { /* safe SSR guard */ }
    });
  }
  if (typeof document !== 'undefined' && root === document && document.documentElement?.dataset?.smatPresetPageLoadBound !== '1') {
    if (document.documentElement?.dataset) document.documentElement.dataset.smatPresetPageLoadBound = '1';
    document.addEventListener('astro:page-load', () => initMiningPresetTelemetryBridge(document));
  }
  return syncFromControls();
}

export { resolveBomPartSpecs } from './pumpAssemblyAndDriveEngine.js';

export function matchMiningUnitFromCatalog(rawInput = '') {
  const query = String(rawInput || '').trim().toLowerCase();
  if (query.length < 2) return null;
  for (const grp of MINING_GROUPS_CATALOG) {
    for (const unit of grp.units || []) {
      const unitName = String(unit.name || '');
      if (unitName.toLowerCase() === query) {
        return { groupId: grp.id, groupName: grp.name, unitName, pulpProfile: unit.pulp_profile || '' };
      }
    }
  }
  if (query.length < 4) return null;
  for (const grp of MINING_GROUPS_CATALOG) {
    for (const unit of grp.units || []) {
      const unitName = String(unit.name || '');
      if (unitName.toLowerCase().includes(query)) {
        return { groupId: grp.id, groupName: grp.name, unitName, pulpProfile: unit.pulp_profile || '' };
      }
    }
  }
  return null;
}

export function buildLeadGateFeedback({ company = '', lang = 'es', pulpParams = {} } = {}) {
  const isEs = String(lang || 'es').toLowerCase() !== 'en';
  const trimmed = String(company || '').trim();
  const matchedUnit = matchMiningUnitFromCatalog(trimmed);
  const validation = validatePlantLeadInput({ company: trimmed, ...pulpParams });

  if (trimmed.length < 2) {
    return {
      statusClass: 'idle',
      classification: validation.classification,
      matchedUnit: null,
      message: isEs
        ? 'Capture empresa o unidad minera (52 unidades verificadas) y teléfono para validación prioritaria.'
        : 'Enter your company or mine unit (52 verified sites) and phone for priority plant routing.',
    };
  }
  if (!validation.plausible) {
    return {
      statusClass: 'warn',
      classification: validation.classification,
      matchedUnit,
      message: isEs ? validation.badgeLabelEs : validation.badgeLabelEn,
    };
  }
  if (matchedUnit) {
    return {
      statusClass: 'ok',
      classification: validation.classification,
      matchedUnit,
      message: isEs
        ? `Unidad verificada (${matchedUnit.groupName}) • ${matchedUnit.pulpProfile || validation.slaCommitmentEs}`
        : `Verified site (${matchedUnit.groupName}) • ${matchedUnit.pulpProfile || 'Priority Plant Engineering Desk'}`,
    };
  }
  return {
    statusClass: 'ok',
    classification: validation.classification,
    matchedUnit: null,
    message: isEs
      ? `${validation.badgeLabelEs} — ${validation.slaCommitmentEs}`
      : `${validation.badgeLabelEn} — Priority plant engineering dispatch`,
  };
}

/**
 * Conecta #wb-company (<datalist> 52 unidades) con #gate-lead-status y selectores mineros.
 * @param {{ doc?: Document | null, lang?: string }} [opts]
 */
export function bindCompanyDatalistAndLeadGate({ doc = typeof document !== 'undefined' ? document : null, lang = 'es' } = {}) {
  if (!doc) return null;
  const companyEl = /** @type {HTMLInputElement | null} */ (doc.getElementById('wb-company'));
  const statusEl = doc.getElementById('gate-lead-status');
  if (!companyEl || !statusEl) return null;

  const revealLeadStatus = () => {
    statusEl.hidden = false;
    statusEl.classList.remove('hidden');
  };

  const syncLeadGate = () => {
    const feedback = buildLeadGateFeedback({ company: companyEl.value, lang });
    statusEl.textContent = feedback.message;
    statusEl.setAttribute('data-lead-classification', feedback.classification);
    statusEl.setAttribute('data-status-tone', feedback.statusClass);

    if (companyEl.value.trim()) {
      revealLeadStatus();
    }

    const confirmWrap = doc.getElementById('qw-mining-unit-confirm-wrap');
    const confirmLabel = doc.getElementById('qw-mining-unit-confirm-label');
    const confirmBtn = /** @type {HTMLButtonElement | null} */ (doc.getElementById('qw-mining-unit-confirm-btn'));

    if (feedback.matchedUnit) {
      const matchedHit = feedback.matchedUnit;
      const grpObj = MINING_GROUPS_CATALOG.find((g) => g.id === matchedHit.groupId);
      const unitObj = /** @type {any} */ (grpObj?.units?.find((u) => u.name === matchedHit.unitName));
      const knownAlt = Number.isFinite(Number(unitObj?.altitudeM)) && Number(unitObj?.altitudeM) > 0
        ? Number(unitObj.altitudeM)
        : null;
      const isEsLocale = String(lang || 'es').toLowerCase() !== 'en';
      if (confirmWrap && confirmLabel && confirmBtn) {
        confirmLabel.textContent = isEsLocale
          ? `Unidad: ${matchedHit.unitName} (${grpObj?.name || matchedHit.groupName})${knownAlt ? ` · ${knownAlt} msnm` : ''}`
          : `Site: ${matchedHit.unitName} (${grpObj?.name || matchedHit.groupName})${knownAlt ? ` · ${knownAlt} masl` : ''}`;
        confirmWrap.classList.remove('hidden');
        confirmWrap.hidden = false;
        confirmBtn.onclick = () => {
          const preset = resolveMiningUnitPulpPreset(grpObj, unitObj, knownAlt || 0);
          const badgeEl = doc.getElementById('wb-step1-pulp-profile-badge');
          if (badgeEl && preset?.profileText) {
            badgeEl.textContent = `${preset.companyLabel} — ${preset.profileText}`;
            badgeEl.classList.remove('hidden');
          }
          const destEl = /** @type {HTMLInputElement | null} */ (doc.getElementById('wb-erp-destination'));
          if (destEl) destEl.value = matchedHit.unitName;
          renderMiningPresetTelemetry(doc, matchedHit.unitName, lang);
          confirmWrap.setAttribute('data-unit-confirmed', '1');
        };
      }
    } else if (confirmWrap) {
      confirmWrap.classList.add('hidden');
      confirmWrap.hidden = true;
      confirmWrap.removeAttribute('data-unit-confirmed');
    }
    return feedback;
  };

  if (!companyEl.value.trim()) {
    statusEl.hidden = true;
    statusEl.classList.add('hidden');
  }

  if (companyEl.getAttribute('data-lead-gate-bound') !== '1') {
    companyEl.setAttribute('data-lead-gate-bound', '1');
    companyEl.addEventListener('focus', revealLeadStatus);
    companyEl.addEventListener('input', () => {
      revealLeadStatus();
      syncLeadGate();
    });
    companyEl.addEventListener('change', () => {
      revealLeadStatus();
      syncLeadGate();
    });
    companyEl.addEventListener('blur', () => {
      if (!companyEl.value.trim()) {
        statusEl.hidden = true;
        statusEl.classList.add('hidden');
      }
    });
  }
  return syncLeadGate();
}

