// @ts-check
/**
 * domainDomBinder.js
 * ---------------------------------------------------------------------------
 * Enlazador ligero runtime EngineSchema <-> DOM (reemplaza schemaRuntimeBinder.js).
 * Zero-HTML, Zero-innerHTML, Zero-eval. Solo 4 puntos de entrada runtime.
 */

import {
  TWO_SORT_PARTITION_VERSION,
  formatSchemaOutputValue,
  getEngineSchema,
  listAllEngineSchemas,
  validateSchemaPayload,
} from './engineSchemaRegistry.js';

function queryAllSafe(root, selector) {
  if (!root || !selector) return [];
  const list = [];
  if (typeof root.matches === 'function' && root.matches(selector)) list.push(root);
  if (typeof root.querySelectorAll === 'function') {
    const found = root.querySelectorAll(selector);
    if (found && typeof found.length === 'number') {
      for (let i = 0; i < found.length; i += 1) {
        if (found[i] && !list.includes(found[i])) list.push(found[i]);
      }
    }
  } else if (typeof root.querySelector === 'function') {
    const one = root.querySelector(selector);
    if (one && !list.includes(one)) list.push(one);
  }
  return list;
}

function resolveCandidateRoots(root, domainId) {
  if (!root) return [];
  const roots = queryAllSafe(root, `[data-domain-root="${domainId}"]`);
  return roots.length > 0 ? roots : [root];
}

function readSingleNodeValue(node, fieldDef) {
  if (!node) return { found: false, value: undefined };
  const tag = String(node.tagName || '').toLowerCase();
  const typeAttr = String(node.type || node.getAttribute?.('type') || '').toLowerCase();
  if (fieldDef.type === 'boolean') {
    if (typeAttr === 'checkbox' || typeAttr === 'radio') return { found: true, value: Boolean(node.checked) };
    const pressed = node.getAttribute?.('aria-pressed');
    if (pressed !== null && pressed !== undefined) return { found: true, value: pressed === 'true' };
    return { found: true, value: String(node.value ?? node.textContent ?? '').toLowerCase() === 'true' };
  }
  if (fieldDef.type === 'array') {
    const rawAttr = node.getAttribute?.('data-array-value') ?? node.value ?? node.textContent ?? '';
    if (Array.isArray(node.value)) return { found: true, value: node.value };
    const trimmed = String(rawAttr || '').trim();
    if (!trimmed) return { found: true, value: [] };
    if (trimmed.startsWith('[')) {
      try { const p = JSON.parse(trimmed); if (Array.isArray(p)) return { found: true, value: p }; } catch (_e) {}
    }
    return { found: true, value: trimmed.split(',').map((s) => s.trim()).filter(Boolean) };
  }
  if (tag === 'button' || (!('value' in node) && !tag)) {
    const pressed = node.getAttribute?.('aria-pressed');
    const isPressed = pressed === 'true' || node.classList?.contains?.('active');
    if (pressed !== null || node.classList?.contains?.('stress-chip') || node.hasAttribute?.('data-wb-altitude-btn') || node.hasAttribute?.('data-jrp-crit-btn')) {
      if (!isPressed) return { found: false, value: undefined };
    }
    const attrVal = node.getAttribute?.('data-wb-altitude-btn') ?? node.getAttribute?.('data-alt') ?? node.getAttribute?.('data-symptom') ?? node.getAttribute?.('data-jrp-crit-btn') ?? node.getAttribute?.('data-value') ?? node.value ?? node.textContent;
    if (attrVal === undefined || attrVal === null) return { found: false, value: undefined };
    return { found: true, value: fieldDef.type === 'number' ? Number(attrVal) : String(attrVal).trim() };
  }
  const raw = node.value;
  if (raw === undefined || raw === null || raw === '') return { found: false, value: undefined };
  return { found: true, value: fieldDef.type === 'number' ? Number(raw) : String(raw) };
}

export function getDomainRouteMode(domainId, pathname = '/') {
  const schema = getEngineSchema(domainId);
  if (!schema) return 'none';
  const norm = String(pathname || '/').trim() || '/';
  const matchRoute = (list) => Array.isArray(list) && list.some((r) => r === norm || (r.includes('[') && norm.startsWith(r.split('[')[0])));
  if (matchRoute(schema.interactiveRoutes)) return 'interactive';
  if (matchRoute(schema.readonlyRoutes)) return 'readonly';
  if (matchRoute(schema.routes)) return 'interactive';
  return 'none';
}

/**
 * @param {any} root
 * @param {Record<string, any>} [overrides={}]
 * @returns {Record<string, any>}
 */
export function readAllCanonicalInputs(root, overrides = {}) {
  const merged = {};
  const touchedScores = {};
  for (const schema of listAllEngineSchemas()) {
    const candidateRoots = resolveCandidateRoots(root, schema.id);
    const raw = {};
    for (const fieldDef of schema.inputsSchema) {
      const selectors = [`[data-schema-input="${schema.id}.${fieldDef.field}"]`, fieldDef.domBinding, ...(fieldDef.aliasBindings || [])].filter(Boolean);
      let captured = undefined;
      let bestPriority = -1;
      for (const scope of candidateRoots) {
        for (const sel of selectors) {
          for (const node of queryAllSafe(scope, sel)) {
            const parsed = readSingleNodeValue(node, fieldDef);
            if (!parsed.found) continue;
            const score = (node.dataset?.userTouched === 'true' ? 20 : 10) + (sel.startsWith('[data-schema-input=') ? 1 : 0);
            if (score > bestPriority) { bestPriority = score; captured = parsed.value; }
          }
        }
      }
      if (captured !== undefined) raw[fieldDef.field] = captured;
    }
    const domainValues = validateSchemaPayload(schema.id, raw).normalized;
    for (const fieldDef of schema.inputsSchema) {
      const f = fieldDef.field;
      const attrNodes = root ? queryAllSafe(root, `[data-schema-input="${schema.id}.${f}"]`) : [];
      const domNodes = (root && fieldDef.domBinding) ? queryAllSafe(root, fieldDef.domBinding) : [];
      const score = (attrNodes.some((n) => n.dataset?.userTouched === 'true') || domNodes.some((n) => n.dataset?.userTouched === 'true')) ? 3 : ((attrNodes.length > 0 || domNodes.length > 0) ? 1 : 0);
      if (!(f in merged) || score > (touchedScores[f] ?? -1)) { merged[f] = domainValues[f]; touchedScores[f] = score; }
    }
  }
  return { ...merged, ...(overrides || {}) };
}

/**
 * @param {any} root
 * @param {string} domainId
 * @param {Record<string, any>} [values={}]
 * @param {'es'|'en'} [locale='es']
 */
export function projectDomainOutputs(root, domainId, values = {}, locale = 'es') {
  const schema = getEngineSchema(domainId);
  if (!root || !schema || !values) return 0;
  let updatedCount = 0;
  for (const outDef of schema.outputsSchema) {
    if (!Object.prototype.hasOwnProperty.call(values, outDef.field)) continue;
    const rawVal = values[outDef.field];
    if (rawVal === undefined) continue;
    const formatted = formatSchemaOutputValue(domainId, outDef.field, rawVal, locale);
    const selectors = [`[data-schema-output="${domainId}.${outDef.field}"]`, outDef.domBinding, ...(outDef.aliasBindings || [])].filter(Boolean);
    const seen = new Set();
    for (const sel of selectors) {
      for (const node of queryAllSafe(root, sel)) {
        if (seen.has(node)) continue;
        seen.add(node);
        node.setAttribute?.('data-schema-value', String(rawVal));
        if (outDef.field === 'activeTrustBoundaryId') { node.classList?.toggle?.('hidden', !Boolean(rawVal)); updatedCount += 1; continue; }
        if (outDef.unit === 'url' && typeof node.setAttribute === 'function' && String(node.tagName || '').toLowerCase() === 'a') { node.setAttribute('href', String(rawVal)); updatedCount += 1; continue; }
        if (outDef.unit === 'tsv' || outDef.unit === 'dom') { node.setAttribute?.('data-schema-ready', '1'); updatedCount += 1; continue; }
        const children = node.children;
        if (children && children.length > 0) {
          const leafSpan = node.querySelector?.('[data-schema-leaf]');
          if (leafSpan) leafSpan.textContent = formatted;
          else if (children.length === 1 && (!children[0].children || children[0].children.length === 0)) children[0].textContent = formatted;
          else if (node.firstChild && node.firstChild.nodeType === 3) node.firstChild.textContent = `${formatted} `;
          else node.setAttribute?.('data-schema-display', formatted);
        } else { node.textContent = formatted; }
        updatedCount += 1;
      }
    }
  }
  return updatedCount;
}

export function bindDomainSchemaRoot(root, domainIds, onChange) {
  if (!root || typeof onChange !== 'function') return 0;
  const ids = Array.isArray(domainIds) ? domainIds : [domainIds];
  let boundCount = 0;
  for (const domainId of ids) {
    const schema = getEngineSchema(domainId);
    if (!schema) continue;
    for (const scope of resolveCandidateRoots(root, domainId)) {
      scope.setAttribute?.('data-schema-version', TWO_SORT_PARTITION_VERSION);
      for (const inp of schema.inputsSchema) {
        for (const sel of [`[data-schema-input="${domainId}.${inp.field}"]`, inp.domBinding, ...(inp.aliasBindings || [])].filter(Boolean)) {
          for (const node of queryAllSafe(scope, sel)) {
            if (!node.addEventListener || node.dataset?.schemaBoundDomains?.split(',').includes(domainId)) continue;
            if (node.dataset) {
              node.dataset.schemaBoundDomains = `${node.dataset.schemaBoundDomains ? `${node.dataset.schemaBoundDomains},` : ''}${domainId}`;
              node.dataset.schemaBound = '1';
            }
            const evts = String(node.tagName || '').toLowerCase() === 'button' ? ['click'] : ['input', 'change'];
            for (const evtName of evts) {
              node.addEventListener(evtName, (event) => {
                if (node.dataset) node.dataset.userTouched = 'true';
                onChange({ domainId, field: inp.field, node, event });
              });
            }
            boundCount += 1;
          }
        }
      }
    }
  }
  return boundCount;
}
