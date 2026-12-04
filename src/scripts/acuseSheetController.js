// @ts-check
/**
 * acuseSheetController.js
 * ---------------------------------------------------------------------------
 * Controlador compartido para el Acuse Formal Imprimible B2B (/acuse/ y /en/thank-you/).
 * Extraído por Costura Modular LCOM4 (∂(C) = 0, D5-V35 / D12-V35 / SLICE-V56-04).
 * Hidrata la bandeja multi-partida sin pérdida de metadatos (PutGet Lens), renderiza
 * las tuplas fiscales SAT CFDI 4.0 + TIGIE + Ventana JRP (s, S) por partida, y oculta
 * filas exclusivas de bombas cuando la requisición es de otro circuito.
 */

import {
  buildAcuseSapAndTsvLines,
  buildAcuseViewModel as buildAcuseVmPure,
  enrichTrayItemsPreservingMetadata as enrichTrayItemsHelper,
  formatAcuseTrayRowHtml,
  isNonPumpDomain as isNonPumpDomainHelper,
  resolvePrimaryJrpSkuForFolio,
} from './acuseProjectionHelpers.js';
import { normalizeCheckoutLane } from './cartLineResolver.js';
import { formatCheckoutLaneHuman, formatLogisticsDestinationHuman } from './i18nDomainLabels.js';
import { resolveHonestWebhookStatus, OUTBOX_STATUS, isPlaceholderWebhookUrl } from './leadOutboxStateMachine.js';
import { dispatchLeadWebhookAsync } from './leadWebhookTransport.js';
import { calculateCoupledReorderWindowDays } from './requisitionTrayBus.js';
import {
  deriveSessionLifecycleState,
  loadRfqSession,
  saveRfqSession,
} from './rfqSessionStore.js';
import {
  bindVendorPassportDownloadButtons,
  buildSapAnexo22ComplianceSummary,
  buildSmatVendorVcardString,
} from './vendorPassportAndTradeInController.js';
import { loadUnifiedEngineeringAndWorkbenchState } from './verticalStateAndCtaSyncBridge.js';
import { formatDualCheckoutPayload } from './workbenchExportFormatters.js';

export const buildAcuseViewModel = buildAcuseVmPure;

function computeFnv1aOrderHash(seedStr = '') {
  let h = 0x811c9dc5;
  const str = String(seedStr || 'SMAT-DEFAULT');
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return 'SMAT-ORD-' + h.toString(16).toUpperCase().padStart(8, '0').slice(0, 6);
}

export const enrichTrayItemsPreservingMetadata = enrichTrayItemsHelper;

function isNonPumpDomain(circuit = '', skuId = '', code = '') {
  return isNonPumpDomainHelper(
    skuId || code ? [{ id: skuId || code, circuit }] : [],
    circuit,
    code
  );
}

/**
 * @param {'es' | 'en'} [lang='es']
 * @param {Record<string, any>} [_options={}]
 */
export function initAcuseSheetController(lang = 'es', _options = {}) {
  /** @type {'es' | 'en'} */
  const uiLang = lang === 'en' ? 'en' : 'es';
  const isEn = uiLang === 'en';

  function populateSheet() {
    if (typeof window === 'undefined') return;
    const urlParams = new URLSearchParams(window.location.search);
    const rfqSession = /** @type {Record<string, any>} */ (loadRfqSession());
    const outboxSnapshot = /** @type {Record<string, any>} */ (
      rfqSession.outbox || rfqSession.stationSnapshots?.outbox || {}
    );
    const cached = /** @type {Record<string, any>} */ (outboxSnapshot.lastPayload || {});
    const wbV2 = /** @type {Record<string, any>} */ ({
      ...(rfqSession.plantContext || {}),
      ...(rfqSession.contact || {}),
    });
    /** @type {{ items: any[], coreReturnEnabled: boolean }} */
    const trayState = {
      items: Array.isArray(rfqSession.items) ? [...rfqSession.items] : [],
      coreReturnEnabled: Boolean(rfqSession.coreReturnEnabled),
    };

    const existingItems = Array.isArray(trayState.items) ? trayState.items : [];
    const trayQueryParam = urlParams.get('tray') || '';
    const skuQueryParam = urlParams.get('sku') || '';
    if (trayQueryParam) {
      const parsedItems = trayQueryParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((entry) => {
          const [id, qtyStr, crit] = entry.split(':');
          return {
            id: decodeURIComponent(id || 'SMAT-PUMP-IMP-AH').toUpperCase(),
            skuId: decodeURIComponent(id || 'SMAT-PUMP-IMP-AH').toUpperCase(),
            qty: Math.max(1, Number(qtyStr) || 1),
            criticalityMode: crit === 'STOCK_SS' ? 'STOCK_SS' : 'PARO_DE_LINEA'
          };
        });
      if (parsedItems.length > 0) {
        trayState.items = enrichTrayItemsPreservingMetadata(parsedItems, existingItems);
        saveRfqSession({
          ...rfqSession,
          items: trayState.items,
        });
      }
    } else if (skuQueryParam && existingItems.length === 0) {
      trayState.items = enrichTrayItemsPreservingMetadata(
        [{ id: skuQueryParam.toUpperCase(), skuId: skuQueryParam.toUpperCase(), qty: 1, criticalityMode: 'PARO_DE_LINEA' }],
        existingItems
      );
    } else if (existingItems.length > 0) {
      trayState.items = enrichTrayItemsPreservingMetadata(existingItems, existingItems);
    }

    const traySummary = Array.isArray(trayState.items) && trayState.items.length > 0
      ? trayState.items.map((i) => `${i.id}x${i.qty || 1}`).join(', ')
      : '';
    if (traySummary) {
      wbV2.traySkuSummary = traySummary;
      wbV2.clientRef = wbV2.clientRef || traySummary;
    }

    const unifiedState = /** @type {Record<string, any>} */ (loadUnifiedEngineeringAndWorkbenchState(window.location.search));
    const engCtx = unifiedState.engCtx || {};
    const resolvedSg = unifiedState.sg || 1.5;
    const resolvedD50Um = unifiedState.d50Um || 120;
    const jrpWindow = calculateCoupledReorderWindowDays({ sg: resolvedSg, d50Um: resolvedD50Um });
    const selectedLaneParam = urlParams.get('lane') || 'CAJA_CHICA_CFDI40';
    const checkoutMeta = formatDualCheckoutPayload({
      estimatedMxn: selectedLaneParam === 'ORDEN_COMPRA_SAP' ? 65000 : 18500,
      stockRegime: (trayState.items[0] && trayState.items[0].stockRegime) || 'hay'
    });

    const trayTbody = document.getElementById('acuse-multi-item-tray-tbody');
    if (trayTbody) {
      if (Array.isArray(trayState.items) && trayState.items.length > 0) {
        trayTbody.innerHTML = trayState.items
          .map((it) => {
            const itemJrp = calculateCoupledReorderWindowDays({
              sg: resolvedSg,
              d50Um: resolvedD50Um,
              criticalityMode: it.criticalityMode,
              stockRegime: it.stockRegime,
            });
            return formatAcuseTrayRowHtml(it, itemJrp, formatCheckoutLaneHuman(checkoutMeta.lane, uiLang), isEn);
          })
          .join('');
      } else {
        const catalogHref = isEn ? '/en/catalog/' : '/catalogo/';
        trayTbody.innerHTML = `<tr class="acuse-empty-row-tr"><td colspan="4" class="acuse-empty-row" data-label="${isEn ? 'Status' : 'Estado'}">${isEn
            ? `No confirmed line items in your requisition yet. <a class="acuse-empty-cta" href="${catalogHref}">Explore Durango Catalog →</a>`
            : `Aún no hay partidas confirmadas en tu requisición. <a class="acuse-empty-cta" href="${catalogHref}">Explorar Catálogo Durango →</a>`
          }</td></tr>`;
      }
    }

    const isReorderOnly = urlParams.get('reorder') === '1' && Array.isArray(trayState.items) && trayState.items.length > 0;
    const hasPumpItem = Array.isArray(trayState.items) && trayState.items.some(
      (it) => !isNonPumpDomain(it.circuit, it.id, it.skuId)
    );
    const leadItem = Array.isArray(trayState.items) && trayState.items.length > 0 ? trayState.items[0] : null;
    const activeCircuit = urlParams.get('circuito') || cached.circuito || wbV2.circuit || engCtx.activeCircuit || '';
    const codigo = urlParams.get('codigo') || cached.codigo_smat || wbV2.equipCode || (leadItem ? leadItem.id : '');
    const isNonPumpRequisition = isNonPumpDomain(activeCircuit, urlParams.get('sku') || '', codigo) && !hasPumpItem;
    const showPumpTechRows = hasPumpItem || Boolean(urlParams.get('hidraulica') || urlParams.get('metrologia') || wbV2.durandFactorFL);
    ['row-field-hydraulics', 'row-field-material-drive', 'row-field-clearance-kinematics', 'row-field-metrology'].forEach((rowId) => {
      const tr = document.getElementById(rowId);
      if (!tr) return;
      const shouldShow = showPumpTechRows && (!isNonPumpRequisition || rowId === 'row-field-metrology');
      tr.classList.toggle('hidden', !shouldShow);
      if (shouldShow) tr.removeAttribute('hidden');
      else tr.setAttribute('hidden', '');
    });

    const sessionNow = loadRfqSession();
    const lifecycleState = deriveSessionLifecycleState({
      ...sessionNow,
      items: trayState.items || sessionNow.items || [],
    });
    const hasUrlRequisition = Boolean(urlParams.get('folio') || urlParams.get('codigo') || urlParams.get('equipo') || urlParams.get('tray') || urlParams.get('sku'));
    const acuseVm = buildAcuseViewModel({
      lifecycleState,
      hasUrlRequisition,
      items: trayState.items || [],
      circuit: activeCircuit || leadItem?.circuit || '',
      material: urlParams.get('material') || cached.material_bombeo || wbV2.pump_material || wbV2.selectedMaterial || leadItem?.material || '',
      skuId: urlParams.get('sku') || leadItem?.id || codigo || '',
      locale: isEn ? 'en' : 'es',
      folioParam: urlParams.get('folio') || cached.folio || wbV2.folio || '',
      urgencyParam: urlParams.get('urgencia') || (cached.urgencia && cached.urgencia.includes('PARO') ? 'paro' : (wbV2.urgency === 'PARO_DE_LINEA' ? 'paro' : (wbV2.urgency === 'STOCK_SS' ? 'proyecto' : ''))),
    });
    const isEmptyRequisition = acuseVm.isEmptyRequisition;
    const sectionRoot = document.querySelector('.ack-main');
    const emptyCardEl = document.getElementById('acuse-empty-state-card');
    const printSheetEl = document.getElementById('print-sheet');
    const actionsEl = document.getElementById('acuse-screen-actions');
    const jrpAsideEl = document.getElementById('acuse-jrp-upsell-section');
    if (sectionRoot) {
      sectionRoot.setAttribute('data-acuse-state', isEmptyRequisition ? 'EMPTY_STATE' : 'OFFLINE_QUEUED');
    }
    if (emptyCardEl) emptyCardEl.classList.toggle('hidden', !isEmptyRequisition);
    if (printSheetEl) printSheetEl.classList.toggle('hidden', isEmptyRequisition);
    if (actionsEl) actionsEl.classList.toggle('hidden', isEmptyRequisition);
    if (jrpAsideEl) {
      const jrpDecision = resolvePrimaryJrpSkuForFolio(trayState.items || [], {
        lane: normalizeCheckoutLane(selectedLaneParam, isEn ? 'en' : 'es'),
        lang: isEn ? 'en' : 'es',
      });
      const hideJrp = isEmptyRequisition || !jrpDecision.visible;
      jrpAsideEl.classList.toggle('hidden', hideJrp);
      if (hideJrp) {
        jrpAsideEl.setAttribute('hidden', '');
      } else {
        jrpAsideEl.removeAttribute('hidden');
        const jrpCore = jrpAsideEl.querySelector('[data-domain-root="jrp"]');
        if (jrpCore) {
          jrpCore.setAttribute('data-active-sku', jrpDecision.skuId);
          jrpCore.setAttribute('data-coupled-sku', jrpDecision.coupledSkuId || '');
        }
        const addBtn = jrpAsideEl.querySelector('[data-quick-tray-add]');
        if (addBtn && jrpDecision.skuId) {
          addBtn.setAttribute('data-quick-tray-add', jrpDecision.skuId);
          addBtn.setAttribute('data-tray-part-code', jrpDecision.partCode || jrpDecision.skuId);
          addBtn.setAttribute('data-sku-title', jrpDecision.title || jrpDecision.skuId);
          addBtn.setAttribute('data-sku-size', jrpDecision.series || '');
          addBtn.setAttribute('data-sku-material', jrpDecision.material || '');
          addBtn.setAttribute('data-sku-circuit', jrpDecision.circuit || 'bombeo');
          addBtn.textContent = isEn
            ? `+ Add ${jrpDecision.partCode || jrpDecision.skuId} to Tray`
            : `+ Bandeja (${jrpDecision.partCode || jrpDecision.skuId})`;
        }
        const pairBtn = jrpAsideEl.querySelector('[data-add-coupled-pair-btn]');
        if (pairBtn && jrpDecision.coupledSkuId) {
          pairBtn.setAttribute('data-pair-primary-sku', jrpDecision.skuId);
          pairBtn.setAttribute('data-pair-primary-title', jrpDecision.title || jrpDecision.skuId);
          pairBtn.setAttribute('data-pair-secondary-sku', jrpDecision.coupledSkuId);
          pairBtn.setAttribute('data-pair-secondary-title', jrpDecision.coupledTitle || jrpDecision.coupledSkuId);
          pairBtn.setAttribute('data-pair-series', jrpDecision.series || '');
          pairBtn.setAttribute('data-pair-material', jrpDecision.material || '');
        }
      }
    }
    if (isEmptyRequisition) {
      return;
    }

    const defaultRoleTitle = leadItem
      ? (isEn ? leadItem.nameEn : leadItem.nameEs)
      : (isEmptyRequisition
        ? (isEn ? 'No active items yet — Configure spares in Quote Wizard' : 'Sin partidas activas — Seleccione refacciones en el Cotizador')
        : (isEn ? 'Critical Slurry Pumping Wear Replacement' : 'Refaccionamiento Crítico de Pulpa / Bombeo'));

    const folio = isEmptyRequisition
      ? acuseVm.folio
      : (urlParams.get('folio') || cached.folio || wbV2.folio || ('SMAT-' + new Date().getFullYear() + '-' + Math.floor(1000 + Math.random() * 9000)));
    const nombre = urlParams.get('nombre') || urlParams.get('name') || cached.nombre || cached.name || wbV2.name || sessionNow.contact?.name || (isEn ? '— Pending capture in Quote Wizard —' : '— Pendiente de captura en Cotizador —');
    const empresa = urlParams.get('empresa') || urlParams.get('company') || cached.empresa || cached.company || wbV2.company || sessionNow.contact?.company || (isEn ? '— Select site or company —' : '— Seleccionar operación minera —');
    const telefono = urlParams.get('telefono') || urlParams.get('phone') || cached.telefono || cached.phone || wbV2.phone || sessionNow.contact?.phone || (isEn ? 'Pending capture' : 'Pendiente de captura');
    const correo = urlParams.get('correo') || urlParams.get('email') || cached.correo || cached.email || wbV2.email || sessionNow.contact?.email || '—';
    const equipo = urlParams.get('equipo') || urlParams.get('role') || cached.equipo || wbV2.equipTitle || defaultRoleTitle;
    const pieza = urlParams.get('pieza') || cached.codigo_pieza_atomica || wbV2.atomicPartCode || '';
    const refCliente = urlParams.get('ref_cliente') || cached.referencia_cliente || wbV2.clientRef || (isEn ? 'No internal reference declared' : 'Sin referencia interna declarada');
    const medidas = urlParams.get('medidas') || cached.medidas_flexometro || (isEn ? '1:1 dimensional verification at Durango Warehouse' : 'Verificación dimensional 1:1 en Almacén Durango');
    const perfilPulpa = urlParams.get('perfil_pulpa') || cached.perfil_pulpa_mina || '';
    const phVal = urlParams.get('ph') || cached.pulp_ph || wbV2.pulpPh || '7.5';
    const flVal = urlParams.get('fl') || cached.durand_fl || wbV2.durandFactorFL || '';
    const cvVal = urlParams.get('cv') || cached.solids_cv_pct || wbV2.solidsVolumetricPercent || '';
    const vRecVal = urlParams.get('v_rec') || cached.recommended_velocity_ms || wbV2.recommendedPipeVelocityMs || '';
    const erVal = urlParams.get('eff_ratio_er') || cached.eff_ratio_er || wbV2.eff_ratio_er || '0.88';
    const impLifeVal = urlParams.get('impeller_life_h') || cached.impeller_life_h || wbV2.impeller_life_h || '2800';
    const wearRatioVal = urlParams.get('wear_life_ratio') || cached.wear_life_ratio || wbV2.wear_life_ratio || '3.8';
    const pAtmMcaVal = urlParams.get('p_atm_mca') || cached.p_atm_mca || wbV2.p_atm_mca || '7.98';
    const deltaNpshVal = urlParams.get('delta_npsh_m') || cached.delta_npsh_m || wbV2.delta_npsh_m || '2.35';
    const motorDeratingVal = urlParams.get('motor_derating_iec') || cached.motor_derating_iec || wbV2.motor_derating_iec || '0.920';
    const kMotorAltVal = urlParams.get('k_motor_alt') || cached.k_motor_alt || wbV2.k_motor_alt || '1.24';
    const pipeVelLossVal = urlParams.get('pipe_vel_loss_pct') || cached.pipe_vel_loss_pct || wbV2.pipe_vel_loss_pct || '0.3';
    const gateClassVal = isEmptyRequisition ? 'DRAFT' : (urlParams.get('gate_classification') || cached.gate_classification || wbV2.gate_classification || 'STANDARD_PROJECT');
    const hidraulicaBase = urlParams.get('hidraulica') || cached.memoria_hidraulica_durand || (isEn ? 'Hydraulic calculation subject to plant flow rate and % solids confirmation.' : 'Cálculo hidráulico sujeto a confirmación de flujo y % de sólidos en planta.');
    const hidraulicaExtras = [
      `pH = ${phVal}`,
      flVal ? `F_L = ${flVal}` : '',
      cvVal ? `C_v = ${cvVal}%` : '',
      vRecVal ? `v_rec = ${vRecVal} m/s` : '',
      `η_r = ${erVal}`,
      `${isEn ? 'Impeller Life' : 'Vida Impulsor'} = ${impLifeVal} h (${wearRatioVal}x)`,
      `P_atm = ${pAtmMcaVal} mca (ΔNPSH = -${deltaNpshVal} m)`,
      `f_IEC = ${motorDeratingVal} (K_motor,alt = ${kMotorAltVal}x)`
    ].filter(Boolean).join(' | ');
    const hidraulica = hidraulicaBase.includes('K_motor,alt') ? hidraulicaBase : `${hidraulicaBase} (${hidraulicaExtras})`;
    const tco = urlParams.get('tco') || cached.proyeccion_tco || '';
    const notasEspeciales = urlParams.get('notas_especiales') || cached.custom_notes || wbV2.custom_notes || '';
    const detallesBase = urlParams.get('detalles') || urlParams.get('specs') || cached.especificacion_tecnica || cached.details || wbV2.notes || wbV2.details || (isEn ? 'Technical requisition subject to Durango yard dimensional inspection.' : 'Requisición técnica sujeta a validación dimensional de patio Durango.');
    const detalles = notasEspeciales && !detallesBase.includes(notasEspeciales) ? `${detallesBase} | ${notasEspeciales}` : detallesBase;
    const rawDestino = urlParams.get('destino') || cached.modalidad_logistica || wbV2.destination || sessionNow.contact?.destination || 'warehouse_durango_pickup';
    const destino = formatLogisticsDestinationHuman(rawDestino, isEn ? 'en' : 'es');
    const urgencia = acuseVm.urgencia;
    const material = urlParams.get('material') || cached.material_bombeo || wbV2.pump_material || wbV2.selectedMaterial || (leadItem ? leadItem.material : (isEmptyRequisition ? '' : 'alto_cromo_cr27'));
    const transmision = urlParams.get('transmision') || urlParams.get('arreglo') || cached.arreglo_transmision || wbV2.drive_arrangement || wbV2.driveArrangement || 'ZVZ';
    const estacion = urlParams.get('estacion') || cached.estacion_armado || wbV2.stationCode || 'S4';
    const sealBranch = urlParams.get('seal_branch') || cached.rama_sellado || wbV2.seal_branch || wbV2.sealBranch || 'expeller_dry';
    const pesoKg = urlParams.get('peso_kg') || cached.peso_pieza_kg || wbV2.partMassKg || wbV2.weight_kg || (leadItem?.unitWeightKg != null ? String(leadItem.unitWeightKg) : '');
    const claroMm = urlParams.get('claro_mm') || cached.claro_axial_mm || wbV2.clearance_mm || wbV2.clearanceMm || '0.75';
    const b2Mm = urlParams.get('b2_mm') || cached.ancho_impulsor_b2_mm || wbV2.b2_mm || wbV2.impellerExitWidthMm || '48';
    const capCKn = urlParams.get('cap_c_kn') || cached.capacidad_rodamiento_c_kn || wbV2.cap_c_kn || wbV2.dynamicCapacityCkN || '185';
    const trustBoundaryId = urlParams.get('trust_boundary_id') || cached.trust_boundary_id || wbV2.trust_boundary_id || 'NONE';
    const deltaEtaV = urlParams.get('delta_eta_v') || cached.perdida_eficiencia_vol_pct || wbV2.volumetricEfficiencyDropPct || '0.3';
    const u2Ms = urlParams.get('u2_ms') || cached.velocidad_periferica_u2_ms || wbV2.tipSpeedU2Ms || '22.4';
    const n2Rpm = urlParams.get('n2_rpm') || cached.n2_rpm || (wbV2.kinematics && wbV2.kinematics.pumpRpm) || '1149';
    const frKn = urlParams.get('fr_kn') || cached.fr_kn || (wbV2.kinematics && wbV2.kinematics.beltRadialLoadKn) || '5.20';
    const floodImm = urlParams.get('inmunidad_sumidero') || cached.inmunidad_sumidero || (wbV2.kinematics && wbV2.kinematics.sumpFloodImmunity) || 'HIGH';
    const structReason = urlParams.get('razon_estructural') || cached.razon_estructural || (wbV2.clearance_eval && (isEn ? wbV2.clearance_eval.structuralReasonEn : wbV2.clearance_eval.structuralReasonEs)) || '';
    const l10h = urlParams.get('l10h') || cached.vida_rodamiento_l10h || wbV2.l10hHours || '38500';
    const rhopVal = urlParams.get('rhop') || cached.densidad_mineral_rhop || wbV2.oreDensitySg || '';
    const libUmVal = urlParams.get('lib_um') || wbV2.lib_um || '';
    const gradeVal = urlParams.get('grade') || wbV2.grade || '';
    const airPsiVal = urlParams.get('air_psi') || wbV2.air_psi || '';
    const rrNVal = urlParams.get('rr_n') || wbV2.rr_n || '';
    const retP80Val = urlParams.get('ret_p80') || wbV2.ret_p80 || '';
    const rhoFVal = urlParams.get('rho_f') || (wbV2.cycloneCircuit && wbV2.cycloneCircuit.feedSg) || '';
    const rhoUVal = urlParams.get('rho_u') || (wbV2.cycloneCircuit && wbV2.cycloneCircuit.underflowSg) || '';
    const rhoOVal = urlParams.get('rho_o') || (wbV2.cycloneCircuit && wbV2.cycloneCircuit.overflowSg) || '';
    const rsPctVal = urlParams.get('rs_pct') || (wbV2.cycloneCircuit && wbV2.cycloneCircuit.solidsRecoveryPct) || '';
    const cvUVal = urlParams.get('cv_u') || (wbV2.cycloneCircuit && wbV2.cycloneCircuit.underflowCvPct) || '';
    const d50cVal = urlParams.get('d50c') || (wbV2.cycloneCircuit && wbV2.cycloneCircuit.d50cMicrons) || '';
    const hasMarcy3Cup = Boolean(urlParams.get('rho_f') || urlParams.get('rho_u') || urlParams.get('rs_pct') || urlParams.get('circuito') === 'clasificacion' || wbV2.circuit === 'clasificacion');
    const marcy3CupSummary = hasMarcy3Cup
      ? `3-Vasos Marcy: ρ_f=${rhoFVal || '1.35'} | ρ_u=${rhoUVal || '1.82'} | ρ_o=${rhoOVal || '1.15'} | R_s=${rsPctVal || '84.2'}%${cvUVal ? ' | Cv,u=' + cvUVal + '%' : ''}${d50cVal ? ' | d50c=' + d50cVal + ' µm' : ''}`
      : '';
    const metrologiaBase = urlParams.get('metrologia') || cached.memoria_metrologica || '';
    const metroExtras = [
      libUmVal ? `d_l=${libUmVal} µm` : '',
      gradeVal ? `a_L=${gradeVal}%` : '',
      airPsiVal ? `P_air=${airPsiVal} PSI` : '',
      rrNVal ? `n=${rrNVal}` : '',
      retP80Val ? `R(P80)=${retP80Val}%` : '',
      marcy3CupSummary
    ].filter(Boolean).join(' | ');
    const metrologia = metrologiaBase
      ? (metroExtras && !metrologiaBase.includes('d_l=') && !metrologiaBase.includes('3-Vasos') ? `${metrologiaBase} (${metroExtras})` : metrologiaBase)
      : (rhopVal || marcy3CupSummary
        ? (isEn ? `Ore density ρ_p = ${rhopVal || '2.70'} t/m³ calibrated at metrology station${metroExtras ? ' (' + metroExtras + ')' : ''}.` : `Densidad mineral ρ_p = ${rhopVal || '2.70'} t/m³ calibrada en estación metrológica${metroExtras ? ' (' + metroExtras + ')' : ''}.`)
        : (isEn ? 'No laboratory pre-calibration attached (Marcy Scale / Bond / Filter Press).' : 'Sin pre-calibración de laboratorio adjunta (Balanza Marcy / Bond / Prensa).'));

    const elFolio = document.getElementById('display-folio');
    if (elFolio) elFolio.textContent = folio;

    const elDate = document.getElementById('display-date');
    if (elDate) {
      const now = new Date();
      elDate.textContent = now.toLocaleDateString(isEn ? 'en-US' : 'es-MX', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    const elUrgency = document.getElementById('display-urgency');
    if (elUrgency) {
      elUrgency.textContent = acuseVm.urgencyHeading;
      elUrgency.classList.toggle('is-urgency-paro', !isEmptyRequisition && urgencia === 'paro');
    }

    const webhookStatus = outboxSnapshot.dispatchStatus || null;
    const webhookQueryOverride = urlParams.get('webhook') || urlParams.get('status');
    const isOnlineNow = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
    const resolvedWebhook = resolveHonestWebhookStatus({
      endpointUrl: String(webhookStatus?.endpointUrl || ''),
      webhookFlag: webhookQueryOverride || webhookStatus?.status || (webhookStatus?.blocked ? 'blocked' : ''),
      httpStatus: Number(webhookStatus?.httpStatus || 0),
      isOnline: isOnlineNow,
      isEn,
    });
    const acuseState = resolvedWebhook.verifiedDelivery ? 'CONFIRMED_SENT' : 'OFFLINE_QUEUED';
    if (sectionRoot) sectionRoot.setAttribute('data-acuse-state', acuseState);
    const webhookBanner = document.getElementById('acuse-webhook-status');
    const webhookTextEl = document.getElementById('acuse-webhook-status-text');
    const retryOutboxBtn = document.getElementById('acuse-retry-outbox-btn');
    const waFolioLink = document.getElementById('acuse-whatsapp-folio-link');
    const bannerWaLink = document.getElementById('acuse-banner-wa-link');
    const waMessage = isEn
      ? `[SMAT-DGO] Folio ${folio}${traySummary ? ` | Items: ${traySummary}` : ''}`
      : `[SMAT-DGO] Folio ${folio}${traySummary ? ` | Partidas: ${traySummary}` : ''}`;
    const waPrefilledHref = `https://wa.me/526183670664?text=${encodeURIComponent(waMessage)}`;
    if (waFolioLink) waFolioLink.setAttribute('href', waPrefilledHref);
    if (bannerWaLink) bannerWaLink.setAttribute('href', waPrefilledHref);
    if (webhookBanner) {
      webhookBanner.setAttribute('data-webhook-state', resolvedWebhook.dataAttr);
      webhookBanner.setAttribute('data-outbox-state', resolvedWebhook.state);
      webhookBanner.setAttribute('data-acuse-state', acuseState);
      webhookBanner.classList.remove('is-webhook-blocked', 'is-webhook-sent', 'is-webhook-preview', 'is-webhook-draft');
      webhookBanner.classList.add(resolvedWebhook.verifiedDelivery ? 'is-webhook-sent' : 'is-webhook-preview');
      const stateMsg = resolvedWebhook.verifiedDelivery
        ? (isEn
          ? 'Confirmed & Delivered (HTTP 200) — Request registered by Durango Engineering.'
          : 'Confirmada y Enviada (HTTP 200) — Solicitud registrada por Ingeniería Durango.')
        : (isEn
          ? 'Folio generated and saved on this device — Send via direct WhatsApp or save your Official PDF (A4).'
          : 'Folio generado y guardado en este equipo — Envíe por WhatsApp directo o guarde su PDF Oficial (A4).');
      if (webhookTextEl) webhookTextEl.textContent = stateMsg;
      else webhookBanner.textContent = stateMsg;
    }
    if (retryOutboxBtn) {
      const showRetry = acuseState === 'OFFLINE_QUEUED' && Boolean(webhookStatus?.endpointUrl) && !isPlaceholderWebhookUrl(String(webhookStatus?.endpointUrl || ''));
      retryOutboxBtn.classList.toggle('hidden', !showRetry);
      if (showRetry) retryOutboxBtn.removeAttribute('hidden');
      else retryOutboxBtn.setAttribute('hidden', '');
      if (retryOutboxBtn.getAttribute('data-retry-bound') !== '1') {
        retryOutboxBtn.setAttribute('data-retry-bound', '1');
        retryOutboxBtn.addEventListener('click', async () => {
          const ep = String(outboxSnapshot?.dispatchStatus?.endpointUrl || '');
          const retryPayload = outboxSnapshot?.lastPayload || { folio };
          if (isPlaceholderWebhookUrl(ep)) return;
          const res = await dispatchLeadWebhookAsync(retryPayload, 'web_acuse_retry', ep);
          if (res.httpStatus === 200) {
            try {
              const rawQ = window.localStorage?.getItem('smat_lead_outbox_v1');
              const parsedQ = rawQ ? JSON.parse(rawQ) : [];
              if (Array.isArray(parsedQ)) {
                const updatedQ = parsedQ.map((it) => (it && (it.folio === folio || it.idempotencyKey === res.idempotencyKey))
                  ? { ...it, status: OUTBOX_STATUS.DISPATCHED }
                  : it);
                window.localStorage?.setItem('smat_lead_outbox_v1', JSON.stringify(updatedQ));
              }
            } catch { /* ignore */ }
            window.dispatchEvent(new CustomEvent('smat:outbox-updated'));
            populateSheet();
          }
        });
      }
    }
    if (acuseState === 'CONFIRMED_SENT') {
      try {
        const rawQ = window.localStorage?.getItem('smat_lead_outbox_v1');
        const parsedQ = rawQ ? JSON.parse(rawQ) : [];
        if (Array.isArray(parsedQ)) {
          const settledQ = parsedQ.map((it) => (it && it.folio === folio) ? { ...it, status: OUTBOX_STATUS.DISPATCHED } : it);
          window.localStorage?.setItem('smat_lead_outbox_v1', JSON.stringify(settledQ));
        }
      } catch { /* ignore */ }
      window.dispatchEvent(new CustomEvent('smat:outbox-updated'));
    }

    const fullTcoAndProfile = [
      perfilPulpa ? `${isEn ? 'Mineral Profile' : 'Perfil Mineral'}: ${perfilPulpa}` : '',
      tco ? `${isEn ? 'Operational Impact' : 'Impacto Operativo'}: ${tco}` : '',
      trayState.coreReturnEnabled
        ? (isEn ? 'Circular Economy Core Trade-In: -22% on GGG40 Cartridge (H7 Bore Verified)' : 'Economía Circular Casco al Cambio: -22% en Cartucho GGG40 (Alojamiento H7 Verificado)')
        : ''
    ].filter(Boolean).join(' • ') || (isEn ? 'Operational continuity assessment at Durango Central Warehouse.' : 'Evaluación de continuidad operativa en Almacén Central Durango.');

    const fullPayloadPre = document.getElementById('acuse-full-payload-pre');
    if (fullPayloadPre) {
      const detailPayload = {
        folio,
        urgencia,
        gate_classification: gateClassVal,
        trust_boundary_id: trustBoundaryId,
        webhook_status: resolvedWebhook.state,
        webhook_verified_delivery: resolvedWebhook.verifiedDelivery,
        memoria_hidraulica: hidraulica,
        estacion_despiece: estacion,
        cedula_metrologia: metrologia,
        tco_resumen: fullTcoAndProfile,
        material_wet_end: material,
        arreglo_transmision: transmision,
        rama_sellado: sealBranch,
        peso_pieza_kg: pesoKg || '',
        claro_axial_mm: claroMm,
        ancho_impulsor_b2_mm: b2Mm,
        capacidad_rodamiento_c_kn: capCKn,
        velocidad_punta_u2_ms: u2Ms,
        rpm_bomba_n2: n2Rpm,
        carga_radial_fr_kn: frKn,
        vida_rodamiento_l10h: l10h,
        derating_eficiencia_er: erVal,
        vida_estimada_impulsor_h: impLifeVal,
        perdida_npsh_altitud_m: deltaNpshVal,
        derating_motor_iec: motorDeratingVal,
        multiplicador_motor_altitud: kMotorAltVal,
        perdida_margen_vc_pct: pipeVelLossVal,
        tray_items: trayState.items || []
      };
      fullPayloadPre.textContent = JSON.stringify(detailPayload, null, 2);
    }

    const setText = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    const fullCode = [codigo, pieza ? `[${isEn ? 'Part' : 'Pieza'}: ${pieza}]` : '', traySummary ? `[${isEn ? 'Tray' : 'Bandeja'}: ${traySummary}]` : ''].filter(Boolean).join(' ') || (isEmptyRequisition ? acuseVm.folio : (isEn ? 'SMAT-STD (1:1 Fit)' : 'SMAT-STD (Cotejo 1:1)'));
    const orderHashCode = isEmptyRequisition ? acuseVm.folio : computeFnv1aOrderHash(`${fullCode}|${material}|${transmision}|${estacion}`);
    setText(
      'dossier-order-code',
      isEmptyRequisition
        ? acuseVm.orderCodeLabel
        : (isEn ? `${orderHashCode} • DURANGO HUB` : `${orderHashCode} • ALMACÉN DURANGO`)
    );
    setText('dossier-title', acuseVm.dossierTitle);

    setText('field-name', nombre);
    setText('field-company', empresa);
    setText('field-phone', telefono);
    setText('field-email', correo);
    setText('field-destination', destino);
    setText('field-role', equipo);
    setText('field-code', fullCode);
    setText('field-client-ref', refCliente);
    setText('field-dimensions', medidas);
    setText('field-details', detalles);
    setText('field-hydraulics', hidraulica);

    const matLabel = isEmptyRequisition
      ? `${acuseVm.matSpec.badge} (${acuseVm.matSpec.hardnessSpec})`
      : (material === 'hybrid_a05_r55' || material === 'hibrido_a05_r55'
        ? (isEn ? 'Branch D Hybrid Wet-End: Cr27% A05 Impeller + R55 Natural Rubber Liners' : 'Rama D Híbrida de Extremo Húmedo: Impulsor Alto Cromo Cr27% A05 + Forros Hule R55')
        : (material === 'hule_natural' || material === 'R55'
          ? (isEn ? 'Anti-Abrasion Natural Rubber R55 (55–65 Shore A)' : 'Hule Natural Antiabrasivo R55 (55–65 Shore A)')
          : (material === 'poliuretano' || material === 'PU'
            ? (isEn ? 'Mining Polyurethane U01 (85–95 Shore A)' : 'Poliuretano Grado Minero U01 (85–95 Shore A)')
            : ((material === 'ceramica_sic' || material === 'carburo_silicio' || material === 'SiC')
              ? (isEn ? 'Sintered Silicon Carbide SiC (≥2200 HV, Mohs 9.2, K_Ic=4.1 MPa·√m)' : 'Carburo de Silicio Sinterizado SiC (≥2200 HV, Mohs 9.2, K_Ic=4.1 MPa·√m)')
              : `${acuseVm.matSpec.badge} (${acuseVm.matSpec.hardnessSpec})`))));
    const sealLabel = sealBranch === 'gland_water'
      ? (isEn ? 'S5b Flushed Gland Packing' : 'S5b Prensaestopa con Agua')
      : (isEn ? 'S5a Dry Centrifugal Expeller' : 'S5a Expulsor Centrífugo Seco');
    const wNum = Number(pesoKg) || 0;
    const liShaft = wNum > 0 ? (wNum / 11.1).toFixed(2) : '0.00';
    const nioshTier = wNum >= 23
      ? (isEn ? `Mandatory Hoist / Crane (≥23 kg NOM-036-1, LI_shaft=${liShaft})` : `Polipasto / Grúa Obligatorio (≥23 kg NOM-036-1, LI_shaft=${liShaft})`)
      : (wNum > 11.1
        ? (isEn ? `2-Tech Assisted Shaft Mount (11.1–23 kg NOM-036-1, RWL_shaft=11.1 kg, LI_shaft=${liShaft})` : `Montaje Asistido 2 Técnicos (11.1–23 kg NOM-036-1, RWL_shaft=11.1 kg, LI_shaft=${liShaft})`)
        : (isEn ? `Safe 1-Tech Manual Handling (≤11.1 kg NOM-036-1, LI_shaft=${liShaft})` : `Manejo Manual Seguro 1 Técnico (≤11.1 kg NOM-036-1, LI_shaft=${liShaft})`));
    const nioshLabel = pesoKg ? ` • ${isEn ? 'Weight' : 'Peso'}: ${pesoKg} kg (${nioshTier})` : '';
    setText(
      'field-material-drive',
      isEmptyRequisition
        ? `${matLabel} • ${acuseVm.urgencyHeading}`
        : (isEn
          ? `${matLabel} • V-Belt Drive: ${transmision} (Sump: ${floodImm}) • Station: ${estacion} (${sealLabel})${nioshLabel}`
          : `${matLabel} • Arreglo V-Belt: ${transmision} (Sumidero: ${floodImm}) • Estación: ${estacion} (${sealLabel})${nioshLabel}`)
    );
    setText(
      'field-clearance-kinematics',
      isEn
        ? `Axial Clearance δ = ${claroMm} mm (b₂ = ${b2Mm} mm, Δη_v = -${deltaEtaV}%, Δv_pipe = -${pipeVelLossVal}%) • n₂ = ${n2Rpm} RPM • u₂ = ${u2Ms} m/s • F_r = ${frKn} kN • C = ${capCKn} kN (ISO 281 Life L₁₀ₕ = ${Number(l10h).toLocaleString('en-US')} h)${structReason ? ' • ' + structReason : ''}`
        : `Claro Axial δ = ${claroMm} mm (b₂ = ${b2Mm} mm, Δη_v = -${deltaEtaV}%, Δv_pipe = -${pipeVelLossVal}%) • n₂ = ${n2Rpm} RPM • u₂ = ${u2Ms} m/s • F_r = ${frKn} kN • C = ${capCKn} kN (Vida ISO 281 L₁₀ₕ = ${Number(l10h).toLocaleString('es-MX')} h)${structReason ? ' • ' + structReason : ''}`
    );
    setText('field-metrology', metrologia);
    setText('field-tco', fullTcoAndProfile);
    setText(
      'field-type',
      isEmptyRequisition
        ? (isEn ? 'Technical Draft (Pending Quote Wizard selection)' : 'Borrador Técnico (Pendiente de selección en Cotizador)')
        : (isEn
          ? `${urgencia === 'paro' ? 'Emergency Plant Shutdown' : 'Formal Equipment Requisition / Project'} [${gateClassVal}${trustBoundaryId !== 'NONE' ? ' • ' + trustBoundaryId : ''}]`
          : `${urgencia === 'paro' ? 'Paro Operativo Prioritario' : 'Requisición Formal de Proyecto'} [${gateClassVal}${trustBoundaryId !== 'NONE' ? ' • ' + trustBoundaryId : ''}]`)
    );

    const sapTrayLines = Array.isArray(trayState.items) && trayState.items.length > 0
      ? trayState.items.map((it) => `LINE_ITEM: ${String(it.satLine || it.id || 'SMAT-SKU')} | QTY=${Number(it.qty) || 1}${it.coupledPairSku ? ` | COUPLED=${it.coupledPairSku}` : ''}`)
      : [];
    const sapBlockText = isEmptyRequisition
      ? (isEn
        ? `FOLIO: ${folio} | STATUS: DRAFT (NO ACTIVE LINE ITEMS)\nACTION: Select spares or paste parts list in /en/quote/ before dispatching to Durango Warehouse.`
        : `FOLIO: ${folio} | ESTADO: BORRADOR SIN PARTIDAS ACTIVAS\nACCIÓN: Seleccione refacciones o pegue lista de partes en /cotizar/ antes de enviar al Almacén Durango.`)
      : [
        `FOLIO: ${folio} | ORDER_HASH: ${orderHashCode} | GATE: ${gateClassVal} | BOUNDARY: ${trustBoundaryId} | ${isEn ? 'LANE' : 'CARRIL'}: ${formatCheckoutLaneHuman(checkoutMeta.lane, uiLang)}`,
        `${isEn ? 'COMPANY' : 'EMPRESA'}: ${empresa} | ${isEn ? 'REQUESTER' : 'SOLICITANTE'}: ${nombre}`,
        `${isEn ? 'EQUIPMENT' : 'EQUIPO'}: ${equipo} (${fullCode})`,
        ...sapTrayLines,
        ...(isNonPumpRequisition
          ? []
          : [
            `${isEn ? 'METALLURGY & DRIVE' : 'METALURGIA Y ARREGLO'}: ${matLabel} | ${transmision} (${floodImm}) | ${estacion} (${sealLabel})${nioshLabel}`,
            `${isEn ? 'HYDRAULICS & ALTITUDE' : 'HIDRAULICA Y ALTITUD'}: ${hidraulica}`,
            `KINEMATICS: delta=${claroMm}mm (b2=${b2Mm}mm, dEtaV=-${deltaEtaV}%, dvPipe=-${pipeVelLossVal}%), n2=${n2Rpm}RPM, u2=${u2Ms}m/s, Fr=${frKn}kN, C=${capCKn}kN, L10h=${l10h}h${structReason ? ' | ' + structReason : ''}`
          ]),
        `${isEn ? 'METROLOGY' : 'METROLOGIA'}: ${metrologia}`
      ].join('\n');
    setText('sap-plaintext-block', sapBlockText);

    const copySapBtn = document.getElementById('copy-sap-acuse-btn');
    if (copySapBtn) {
      copySapBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(sapBlockText);
          copySapBtn.textContent = isEn ? 'SAP Text Copied' : 'Texto SAP Copiado';
        } catch (_e) { }
      };
    }

    const dlTsvBtn = document.getElementById('download-tsv-acuse-btn');
    if (dlTsvBtn) {
      dlTsvBtn.onclick = () => {
        const headers = ['Folio', 'Gate', 'Boundary', 'Empresa', 'Solicitante', 'Equipo', 'Codigo', 'Material', 'Arreglo', 'Inmunidad_Sumidero', 'Estacion', 'Sello', 'Peso_kg', 'NIOSH_Waters_Tier', 'Claro_mm', 'b2_mm', 'n2_RPM', 'u2_ms', 'Fr_kN', 'Capacidad_C_kN', 'L10h_h', 'Er_Cave', 'Vida_Impulsor_h', 'Delta_NPSH_m', 'Derating_IEC', 'K_Motor_Alt', 'Perdida_v_pct', 'Razon_Estructural', 'Hidraulica', 'Metrologia'];
        const row = [folio, gateClassVal, trustBoundaryId, empresa, nombre, equipo, fullCode, matLabel, transmision, floodImm, estacion, sealLabel, pesoKg || (isEn ? 'N/A' : 'S/D'), nioshTier, claroMm, b2Mm, n2Rpm, u2Ms, frKn, capCKn, l10h, erVal, impLifeVal, deltaNpshVal, motorDeratingVal, kMotorAltVal, pipeVelLossVal, structReason, hidraulica, metrologia];
        const multiTsv = (trayState.items?.length || 0) > 1
          ? '\n' + buildAcuseSapAndTsvLines(trayState.items, { lane: selectedLaneParam }, uiLang) + '\n'
          : '';
        const tsv = headers.join('\t') + '\n' + row.map((v) => String(v || '').replace(/[\t\r\n]+/g, ' ')).join('\t') + '\n' + multiTsv;
        const blob = new Blob(['\uFEFF' + tsv], { type: 'text/tab-separated-values;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${folio}_SAP_ERP.tsv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      };
    }

    bindVendorPassportDownloadButtons(document, uiLang);

    const vcardBtn = document.getElementById('download-vendor-vcard-btn');
    if (vcardBtn) {
      vcardBtn.onclick = () => {
        const vcf = buildSmatVendorVcardString();
        const blob = new Blob([vcf], { type: 'text/vcard;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'SMAT_Minerals_Vendor_Passport.vcf';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      };
    }

    const jsonBtn = document.getElementById('download-vendor-json-btn');
    if (jsonBtn) {
      jsonBtn.onclick = () => {
        const anexo22 = buildSapAnexo22ComplianceSummary({
          circuit: activeCircuit || leadItem?.circuit || 'bombeo',
          smatCode: codigo || leadItem?.id || '',
          stockRegime: leadItem?.stockRegime || 'hay',
          estimatedMxn: normalizeCheckoutLane(selectedLaneParam, isEn ? 'en' : 'es') === 'OC_SAP' ? 65000 : 18500,
          lang: uiLang,
        });
        const payload = {
          schema: 'smat.vendor.passport.v3',
          companyName: 'SMAT Minerals S.A. de C.V.',
          industrialHub: 'Mariano Salas #114, Col. Primer Presidente, Durango, DGO, C.P. 34166, México',
          postalCode: '34166',
          incoterms: ['EXW Durango', isEn ? 'DAP Mine Site' : 'DAP Unidad Minera'],
          unspscCodes: ['40151500', '20121500', '40161500', '41111500'],
          metallurgyCert: 'ASTM A532 Clase III Tipo A Cr27 >= 650 HB / HRC >= 58',
          anexo22Compliance: anexo22,
        };
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'SMAT_Minerals_Vendor_Passport.json';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      };
    }

    const reorderLink = document.getElementById('reorder-ss-link');
    if (reorderLink) {
      try {
        if (Array.isArray(trayState.items) && trayState.items.length > 0) {
          const ser = trayState.items.map((i) => `${encodeURIComponent(i.id)}:${i.qty}:STOCK_SS`).join(',');
          const baseQuote = isEn ? '/en/quote/' : '/cotizar/';
          reorderLink.setAttribute('href', `${baseQuote}?reorder=1&tray=${ser}#rfq`);
        }
      } catch (_e) { }
    }
  }

  populateSheet();
  document.addEventListener('astro:page-load', populateSheet);
}
