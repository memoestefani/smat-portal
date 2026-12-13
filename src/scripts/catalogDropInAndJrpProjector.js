/**
 * catalogDropInAndJrpProjector.js
 * ---------------------------------------------------------------------------
 * Costura Modular Cohesiva LCOM4 = 1 ($\partial(C) = 0$) para:
 *   1. Tarjeta Armónica JRP `(s, c, S)` de 3 etapas hidratada desde el bus unificado con toggle
 *      `normal` vs `paro_planta` + Par Casado sincronizado en `/catalogo/[code]/` y `/productos/[slug]/` (`D7-V48`).
 *   2. Clausura `Def-Use` 100% en `/control-de-procesos/` (`MARCY_STANDARD_RINGS`, Gy, ASTM E11) (`D6/D10-V48`).
 */

import { calculateCoupledReorderWindowDays } from './requisitionPriorityAndJrpEngine.js';
import { addToRequisition } from './requisitionCartDispatcher.js';
import {
  loadUnifiedEngineeringAndWorkbenchState,
} from './verticalStateAndCtaSyncBridge.js';
import { MARCY_STANDARD_RINGS } from './tribologyAndCompatibilityEngine.js';
import { buildMetrologyViewModel, projectViewModelToDom } from './instrumentViewModels.js';

/**
 * Inicializa la tarjeta Armónica JRP `(s, c, S)` de 3 etapas (`T0/2, T0, 2T0`)
 * hidratada con `sg` y `d50Um` reales del bus unificado, con selector `normal` vs
 * `paro_planta` y botón de Par Casado Sincronizado (`D7-V48`).
 *
 * @param {Document | Element | null} [root]
 * @param {string} [lang]
 */
export function initHarmonicJrpWindowAndPairCard(
  root = typeof document !== 'undefined' ? document : null,
  lang = 'es'
) {
  if (!root || typeof root.querySelectorAll !== 'function') return null;
  const isEn = String(lang).toLowerCase() === 'en';

  const cards = Array.from(root.querySelectorAll('[data-jrp-window-card]'));
  if (cards.length === 0) return null;

  const unified = loadUnifiedEngineeringAndWorkbenchState();
  let lastEval = null;

  for (const card of cards) {
    let activeCrit = card.getAttribute?.('data-jrp-criticality') || 'normal';

    const sleeveEl = card.querySelector('[data-jrp-sleeve-day]');
    const impellerEl = card.querySelector('[data-jrp-impeller-day]');
    const voluteEl = card.querySelector('[data-jrp-volute-day]');
    const windowEl = card.querySelector('[data-jrp-window-days]');
    const rawLifeEl = card.querySelector('[data-jrp-raw-life-days], #wb-jrp-raw-life-days');
    const severityEl = card.querySelector('[data-jrp-severity]');
    const telemetryBadgeEl = card.querySelector('[data-jrp-telemetry-badge]');
    const summaryEl = card.querySelector('[data-jrp-policy-summary]');
    const toggleBtns = Array.from(card.querySelectorAll('[data-jrp-criticality-toggle]'));
    const pairBtn = card.querySelector('[data-add-coupled-pair-btn]');

    const render = (critMode) => {
      activeCrit = critMode === 'paro_planta' ? 'paro_planta' : 'normal';
      if (typeof card.setAttribute === 'function') {
        card.setAttribute('data-jrp-criticality', activeCrit);
      }

      const jrp = calculateCoupledReorderWindowDays({
        sg: unified.sg,
        d50Um: unified.d50Um,
        criticalityMode: activeCrit,
      });
      lastEval = jrp;

      if (sleeveEl) sleeveEl.textContent = isEn ? `Day ${jrp.sleeveInspectionDay}` : `Día ${jrp.sleeveInspectionDay}`;
      if (impellerEl) impellerEl.textContent = isEn ? `Day ${jrp.impellerThroatbushSwapDay}` : `Día ${jrp.impellerThroatbushSwapDay}`;
      if (voluteEl) voluteEl.textContent = isEn ? `Day ${jrp.voluteLinerOverhaulDay}` : `Día ${jrp.voluteLinerOverhaulDay}`;
      if (windowEl) {
        windowEl.textContent = isEn
          ? `${jrp.recommendedWindowDays} d window`
          : `${jrp.recommendedWindowDays} d ventana`;
      }
      if (rawLifeEl) {
        rawLifeEl.textContent = `${jrp.rawLifeDays || jrp.baseCycleDays || 100} d`;
      }
      if (severityEl) severityEl.textContent = `${jrp.severityFactor}× (${jrp.criticalityFactor}×)`;
      if (telemetryBadgeEl) {
        telemetryBadgeEl.textContent = isEn
          ? `Session Pulp SG ${unified.sg.toFixed(2)} • d50 ${Math.round(unified.d50Um)} µm`
          : `Pulpa Sesión SG ${unified.sg.toFixed(2)} • d50 ${Math.round(unified.d50Um)} µm`;
      }
      if (summaryEl) {
        summaryEl.textContent = isEn ? jrp.policySummaryEn : jrp.policySummaryEs;
      }

      toggleBtns.forEach((b) => {
        const mode = b.getAttribute('data-jrp-criticality-toggle');
        const isActive = mode === activeCrit;
        b.setAttribute('aria-pressed', isActive ? 'true' : 'false');
        if (b.classList) {
          b.classList.toggle('is-active', isActive);
          b.classList.toggle('is-selected', isActive);
          b.classList.toggle('active', isActive);
        }
      });
      return jrp;
    };

    if (!card.dataset || card.dataset.jrpBound !== '1') {
      if (card.dataset) card.dataset.jrpBound = '1';
      toggleBtns.forEach((btn) => {
        if (typeof btn.addEventListener === 'function') {
          btn.addEventListener('click', () => {
            render(btn.getAttribute('data-jrp-criticality-toggle') || 'normal');
          });
        }
      });

      if (pairBtn && typeof pairBtn.addEventListener === 'function') {
        pairBtn.addEventListener('click', () => {
          const getP = (attr, prop, fb = '') => pairBtn.getAttribute?.(attr) || pairBtn.dataset?.[prop] || fb;
          const pSku = getP('data-pair-primary-sku', 'pairPrimarySku', 'SMAT-PUMP-IMP-147');
          const pTitle = getP('data-pair-primary-title', 'pairPrimaryTitle', pSku);
          const sSku = getP('data-pair-secondary-sku', 'pairSecondarySku', 'SMAT-PUMP-TB-083');
          const sTitle = getP('data-pair-secondary-title', 'pairSecondaryTitle', sSku);
          const series = getP('data-pair-series', 'pairSeries', '6x4');
          const material = getP('data-pair-material', 'pairMaterial', 'A05');

          addToRequisition({
            id: pSku,
            skuId: pSku,
            atomicCode: pSku,
            nameEs: pTitle,
            nameEn: pTitle,
            series,
            material,
            circuit: 'bombeo',
            criticalityMode: activeCrit === 'paro_planta' ? 'PARO_DE_LINEA' : 'NORMAL',
            qty: 1,
            source: 'jrp_coupled_pair',
          }, { openDrawer: false });
          addToRequisition({
            id: sSku,
            skuId: sSku,
            atomicCode: sSku,
            nameEs: sTitle,
            nameEn: sTitle,
            series,
            material,
            circuit: 'bombeo',
            criticalityMode: activeCrit === 'paro_planta' ? 'PARO_DE_LINEA' : 'NORMAL',
            qty: 1,
            source: 'jrp_coupled_pair',
          }, { openDrawer: true });
          pairBtn.textContent = isEn ? 'Synchronized Pair Added' : 'Par Casado Agregado';
        });
      }
    }

    render(activeCrit);
  }

  return lastEval;
}

/**
 * Proyecta el 100% de invariantes de Pierre Gy, Rosin-Rammler y los 12 anillos
 * `MARCY_STANDARD_RINGS` en `/control-de-procesos/` (`D6-V48`, `D10-V48`, clausura `Def-Use`).
 */
export function projectProcessControlMetrologyInvariants(
  root = typeof document !== 'undefined' ? document : null,
  lang = 'es',
  snapshot = {}
) {
  if (!root || typeof root.querySelector !== 'function') return null;
  const isEn = String(lang).toLowerCase() === 'en';

  const marcy = snapshot.marcy || null;
  const gy = snapshot.gy || null;
  const sieveStack = snapshot.sieveStack || null;

  const ringsContainer = root.querySelector('[data-marcy-rings-list]');
  if (ringsContainer && MARCY_STANDARD_RINGS.length > 0) {
    const activeRing = marcy ? Number(marcy.recommendedRingSg) : 2.8;
    if (!ringsContainer.dataset || ringsContainer.dataset.ringsRendered !== '1') {
      if (ringsContainer.dataset) ringsContainer.dataset.ringsRendered = '1';
      ringsContainer.innerHTML = MARCY_STANDARD_RINGS.map((r) => {
        const sgVal = Number(r?.oreSg ?? r).toFixed(1);
        return `<button type="button" class="marcy-ring-chip" data-marcy-ring-sg="${sgVal}">SG ${sgVal}</button>`;
      }).join('');

      const sgInput = root.querySelector('#wb-ctrl-sg');
      ringsContainer.querySelectorAll('[data-marcy-ring-sg]').forEach((chip) => {
        if (typeof chip.addEventListener === 'function' && sgInput) {
          chip.addEventListener('click', () => {
            sgInput.value = chip.getAttribute('data-marcy-ring-sg') || '2.8';
            if (typeof sgInput.dispatchEvent === 'function' && typeof Event === 'function') {
              sgInput.dispatchEvent(new Event('input', { bubbles: true }));
            }
          });
        }
      });
    }
    ringsContainer.querySelectorAll('[data-marcy-ring-sg]').forEach((chip) => {
      const val = Number(chip.getAttribute('data-marcy-ring-sg'));
      const isMatch = Math.abs(val - activeRing) < 0.06;
      chip.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
      if (chip.classList) {
        chip.classList.toggle('is-active', isMatch);
      }
    });
  }

  let waterVolumeMlInCup = 0;
  let volumetricFractionCvPct = 0;
  if (marcy) {
    waterVolumeMlInCup = Math.max(0, Math.round(Number(marcy.cupNetMassGrams || 0) - Number(marcy.drySolidsMassGramsInCup || 0)));
    volumetricFractionCvPct = Number(marcy.solidsVolumePercent || 0);
    const setTxt = (sel, txt) => {
      const el = root.querySelector(sel);
      if (el) el.textContent = String(txt);
    };
    setTxt('[data-met-defuse-water-ml]', `${waterVolumeMlInCup} mL`);
    setTxt('[data-met-defuse-cv-pct]', `${volumetricFractionCvPct.toFixed(1)}%`);
    setTxt('[data-met-defuse-cup-mass]', `${marcy.cupNetMassGrams} g`);
    setTxt('[data-met-defuse-dry-solids]', `${marcy.drySolidsMassGramsInCup} g`);
  }

  if (gy) {
    const setTxt = (sel, txt) => {
      const el = root.querySelector(sel);
      if (!el) return;
      const isSchemaBound = typeof el.hasAttribute === 'function'
        ? el.hasAttribute('data-schema-output')
        : Boolean(el?.attrs && 'data-schema-output' in el.attrs);
      if (!isSchemaBound) el.textContent = String(txt);
    };
    setTxt('[data-met-defuse-gy-beta]', `β = ${gy.liberationFactorBeta}`);
    setTxt('[data-met-defuse-gy-m]', `m = ${gy.mineralogicalFactorM}`);
    setTxt('[data-met-defuse-gy-pulp]', `${gy.requiredPulpLiters} L`);
    setTxt('[data-met-defuse-gy-minutes]', `${gy.recommendedCycleMinutes} min`);
    setTxt('[data-met-defuse-gy-moisture]', `${gy.estimatedCakeMoisturePct}%`);
    setTxt('[data-met-defuse-gy-status]', String(gy.filterPressStatus || ''));
  }

  if (marcy || gy || sieveStack) {
    const metVm = buildMetrologyViewModel(
      { marcy: marcy || {}, gy: gy || {}, astm: sieveStack || {} },
      isEn ? 'en' : 'es'
    );
    projectViewModelToDom(root, metVm);
  }

  if (sieveStack) {
    const firstSieve = Array.isArray(sieveStack.sieveStack) && sieveStack.sieveStack[0] ? sieveStack.sieveStack[0] : null;
    const totalCumMass = Array.isArray(sieveStack.sieveStack) && sieveStack.sieveStack.length > 0
      ? Number(sieveStack.sieveStack[sieveStack.sieveStack.length - 1].cumulativeMassRetainedGrams || 0)
      : 0;
    const frameMat = firstSieve?.frameMaterial || sieveStack.recommendedFrameMaterialEs || (isEn ? '304/316 SS' : 'Acero Inox 304/316');
    const setTxt = (sel, txt) => {
      const el = root.querySelector(sel);
      if (!el) return;
      const isSchemaBound = typeof el.hasAttribute === 'function'
        ? el.hasAttribute('data-schema-output')
        : Boolean(el?.attrs && 'data-schema-output' in el.attrs);
      if (!isSchemaBound) el.textContent = String(txt);
    };
    setTxt('[data-met-defuse-d63]', `${sieveStack.characteristicSizeD63Microns} µm`);
    setTxt('[data-met-defuse-cum-mass]', `${totalCumMass.toFixed(1)} g`);
    setTxt('[data-met-defuse-frame-mat]', frameMat);
  }

  return {
    ringsCount: MARCY_STANDARD_RINGS.length,
    waterVolumeMlInCup,
    volumetricFractionCvPct,
    hasGyProjection: Boolean(gy),
    hasSieveProjection: Boolean(sieveStack),
  };
}
