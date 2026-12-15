/**
 * tools/lib/minimalPdf14Writer.mjs — Escritor binario puro PDF 1.4 bit-a-bit determinista (0 deps).
 * Emite tabla xref con offsets exactos, codificacion WinAnsi octal pura ASCII y cero fechas mutables
 * (`/CreationDate` omitida) para evitar drift en control de versiones y STALE_BUILD_ARTIFACT.
 */

const WINANSI_MAP = new Map([
  ['¡', 0xa1], ['°', 0xb0], ['±', 0xb1], ['µ', 0xb5], ['·', 0xb7], ['¿', 0xbf],
  ['Á', 0xc1], ['É', 0xc9], ['Í', 0xcd], ['Ñ', 0xd1], ['Ó', 0xd3],
  ['×', 0xd7], ['Ø', 0xd8], ['Ú', 0xda], ['Ü', 0xdc],
  ['á', 0xe1], ['é', 0xe9], ['í', 0xed], ['ñ', 0xf1], ['ó', 0xf3],
  ['ú', 0xfa], ['ü', 0xfc],
  ['•', 0x95], ['–', 0x96], ['—', 0x97],
]);

/**
 * Codifica texto Unicode a literal seguro PDF WinAnsi en ASCII puro (octal para bytes >= 0x80).
 * @param {string} input
 * @returns {string}
 */
export function encodeWinAnsiPdfLiteral(input) {
  const normalized = String(input || '')
    .replace(/[≥]/g, '>=')
    .replace(/[≤]/g, '<=')
    .replace(/[σ]/g, 'sigma')
    .replace(/[α]/g, 'alfa')
    .replace(/[β]/g, 'beta')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[→]/g, '->');
  let out = '';
  for (const ch of normalized) {
    if (ch === '\\') out += '\\\\';
    else if (ch === '(') out += '\\(';
    else if (ch === ')') out += '\\)';
    else if (WINANSI_MAP.has(ch)) {
      out += '\\' + WINANSI_MAP.get(ch).toString(8).padStart(3, '0');
    } else {
      const code = ch.charCodeAt(0);
      if (code >= 0x20 && code <= 0x7e) {
        out += ch;
      } else if (code >= 0xa0 && code <= 0xff) {
        out += '\\' + code.toString(8).padStart(3, '0');
      } else {
        out += ' ';
      }
    }
  }
  return out;
}

/**
 * Envuelve texto en lineas de ancho maximo sin partir palabras cuando sea posible.
 * @param {string} text
 * @param {number} [maxChars]
 * @returns {string[]}
 */
export function wrapPdfTextLines(text, maxChars = 84) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (words.length === 0) return [];
  const lines = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word.length > maxChars ? word.slice(0, maxChars) : word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function pdfCircleStroke(cx, cy, r) {
  const k = +(r * 0.5522847).toFixed(2);
  const rx = (v) => +v.toFixed(2);
  return [
    `${rx(cx + r)} ${rx(cy)} m`,
    `${rx(cx + r)} ${rx(cy + k)} ${rx(cx + k)} ${rx(cy + r)} ${rx(cx)} ${rx(cy + r)} c`,
    `${rx(cx - k)} ${rx(cy + r)} ${rx(cx - r)} ${rx(cy + k)} ${rx(cx - r)} ${rx(cy)} c`,
    `${rx(cx - r)} ${rx(cy - k)} ${rx(cx - k)} ${rx(cy - r)} ${rx(cx)} ${rx(cy - r)} c`,
    `${rx(cx + k)} ${rx(cy - r)} ${rx(cx + r)} ${rx(cy - k)} ${rx(cx + r)} ${rx(cy)} c S`,
  ].join(' ');
}

function buildCadSchematicCommands(kind, diagramCaption) {
  // Recuadro CAD superior derecho: x=402..572 (w=170), y=566..706 (h=140)
  const cmds = [];
  const bx = 402;
  const by = 566;
  const bw = 170;
  const bh = 140;
  const cx = bx + bw / 2; // 487
  const cy = by + bh / 2 + 6; // 642

  cmds.push('0.973 0.980 0.988 rg');
  cmds.push(`${bx} ${by} ${bw} ${bh} re f`);
  cmds.push('0.796 0.835 0.882 RG 0.8 w');
  cmds.push(`${bx} ${by} ${bw} ${bh} re S`);

  // Ejes de centro tenues estilo plano
  cmds.push('0.820 0.860 0.900 RG 0.5 w [3 2] 0 d');
  cmds.push(`${bx + 12} ${cy} m ${bx + bw - 12} ${cy} l S`);
  cmds.push(`${cx} ${by + 20} m ${cx} ${by + bh - 10} l S`);
  cmds.push('[] 0 d');

  // Trazo principal CAD (#0c4a6e)
  cmds.push('0.047 0.290 0.431 RG 1.3 w');
  switch (kind) {
    case 'pump': {
      // Corte de voluta + ojo de succion + alabes curvos
      cmds.push(pdfCircleStroke(cx, cy, 38));
      cmds.push(pdfCircleStroke(cx, cy, 16));
      cmds.push('0.851 0.467 0.024 RG 1.1 w');
      cmds.push(pdfCircleStroke(cx, cy, 7));
      for (let i = 0; i < 5; i += 1) {
        const a1 = (i * 2 * Math.PI) / 5;
        const a2 = a1 + 0.55;
        const x1 = +(cx + 16 * Math.cos(a1)).toFixed(1);
        const y1 = +(cy + 16 * Math.sin(a1)).toFixed(1);
        const x2 = +(cx + 36 * Math.cos(a2)).toFixed(1);
        const y2 = +(cy + 36 * Math.sin(a2)).toFixed(1);
        cmds.push(`${x1} ${y1} m ${x2} ${y2} l S`);
      }
      // Boquilla tangencial de descarga
      cmds.push('0.047 0.290 0.431 RG 1.3 w');
      cmds.push(`${cx + 30} ${cy + 20} m ${cx + 52} ${cy + 20} l ${cx + 52} ${cy + 40} l ${cx + 14} ${cy + 40} l S`);
      break;
    }
    case 'bearing': {
      // Cartucho cilindrico escalonado + eje + rodamientos
      cmds.push(`${cx - 56} ${cy - 6} 112 12 re S`);
      cmds.push(`${cx - 38} ${cy - 22} 76 44 re S`);
      cmds.push('0.851 0.467 0.024 RG 1.1 w');
      cmds.push(`${cx - 32} ${cy - 18} 14 12 re S`);
      cmds.push(`${cx + 18} ${cy - 18} 14 12 re S`);
      cmds.push(`${cx - 32} ${cy + 6} 14 12 re S`);
      cmds.push(`${cx + 18} ${cy + 6} 14 12 re S`);
      break;
    }
    case 'cyclone': {
      // Cabeza cilindrica + cono + boquilla apex inferior
      cmds.push(`${cx - 30} ${cy + 14} 60 22 re S`);
      cmds.push(`${cx - 30} ${cy + 14} m ${cx - 8} ${cy - 34} l ${cx + 8} ${cy - 34} l ${cx + 30} ${cy + 14} l S`);
      cmds.push('0.851 0.467 0.024 RG 1.1 w');
      cmds.push(`${cx - 10} ${cy + 36} 20 12 re S`);
      cmds.push(`${cx - 6} ${cy - 44} 12 10 re S`);
      break;
    }
    case 'screen': {
      // Bastidor modular con rejilla fina
      cmds.push(`${cx - 48} ${cy - 30} 96 60 re S`);
      cmds.push('0.851 0.467 0.024 RG 0.9 w');
      for (let gx = -32; gx <= 32; gx += 16) {
        cmds.push(`${cx + gx} ${cy - 26} m ${cx + gx} ${cy + 26} l S`);
      }
      for (let gy = -15; gy <= 15; gy += 15) {
        cmds.push(`${cx - 44} ${cy + gy} m ${cx + 44} ${cy + gy} l S`);
      }
      break;
    }
    case 'filter': {
      // Paquete de placas prensadas 16 bar + bastidor
      cmds.push(`${cx - 54} ${cy - 28} 10 56 re S`);
      cmds.push(`${cx + 44} ${cy - 28} 10 56 re S`);
      cmds.push(`${cx - 44} ${cy + 18} m ${cx + 44} ${cy + 18} l S`);
      cmds.push(`${cx - 44} ${cy - 18} m ${cx + 44} ${cy - 18} l S`);
      cmds.push('0.851 0.467 0.024 RG 1.1 w');
      for (let px = -34; px <= 26; px += 12) {
        cmds.push(`${cx + px} ${cy - 24} 8 48 re S`);
      }
      break;
    }
    case 'flotation': {
      // Puente superior + flecha suspendida + rotor-estator
      cmds.push(`${cx - 50} ${cy + 28} 100 10 re S`);
      cmds.push(`${cx - 5} ${cy - 18} 10 46 re S`);
      cmds.push('0.851 0.467 0.024 RG 1.1 w');
      cmds.push(`${cx - 26} ${cy - 36} 52 18 re S`);
      cmds.push(`${cx - 18} ${cy - 36} m ${cx - 18} ${cy - 18} l S`);
      cmds.push(`${cx + 18} ${cy - 36} m ${cx + 18} ${cy - 18} l S`);
      break;
    }
    case 'marcy': {
      // Caratula circular Marcy + gancho + vaso 1000 ml
      cmds.push(pdfCircleStroke(cx, cy + 16, 24));
      cmds.push(pdfCircleStroke(cx, cy + 16, 17));
      cmds.push('0.851 0.467 0.024 RG 1.1 w');
      cmds.push(`${cx} ${cy + 16} m ${cx + 12} ${cy + 26} l S`);
      cmds.push(`${cx} ${cy - 8} m ${cx} ${cy - 18} l S`);
      cmds.push(`${cx - 14} ${cy - 42} 28 24 re S`);
      break;
    }
    default: {
      // 'crusher' / 'mill': tambor / camara con placas de desgaste
      cmds.push(pdfCircleStroke(cx, cy, 38));
      cmds.push('0.851 0.467 0.024 RG 1.1 w');
      cmds.push(pdfCircleStroke(cx, cy, 29));
      for (let i = 0; i < 8; i += 1) {
        const a = (i * Math.PI) / 4;
        const x1 = +(cx + 29 * Math.cos(a)).toFixed(1);
        const y1 = +(cy + 29 * Math.sin(a)).toFixed(1);
        const x2 = +(cx + 38 * Math.cos(a)).toFixed(1);
        const y2 = +(cy + 38 * Math.sin(a)).toFixed(1);
        cmds.push(`${x1} ${y1} m ${x2} ${y2} l S`);
      }
      break;
    }
  }

  // Cotas simbolicas A / B / C y leyenda inferior
  cmds.push('0.278 0.333 0.412 rg');
  cmds.push(`BT /F2 7.5 Tf ${bx + 8} ${by + bh - 12} Td (${encodeWinAnsiPdfLiteral('ESQUEMA DE REFERENCIA')}) Tj ET`);
  cmds.push(`BT /F1 7.5 Tf ${bx + 8} ${by + 6} Td (${encodeWinAnsiPdfLiteral(diagramCaption || 'Envolvente A-B-C')}) Tj ET`);

  return cmds;
}

/**
 * Compila una ficha PDF 1.4 de 1 pagina Carta (612x792 pt) bit-a-bit determinista.
 * @param {{
 *   title: string,
 *   subtitle?: string,
 *   badge?: string,
 *   diagramKind?: string,
 *   diagramCaption?: string,
 *   abcCallout?: string,
 *   specRows?: Array<{ label: string, value: string }>,
 *   specHeading?: string,
 *   sections: Array<{ heading: string, lines: string[] }>,
 *   footerLine: string,
 * }} spec
 * @returns {Buffer}
 */
export function buildDeterministicPdf14(spec) {
  const cmds = [];
  // Barra superior corporativa oscura (#0f172a)
  cmds.push('0.059 0.090 0.165 rg');
  cmds.push('0 726 612 66 re f');
  cmds.push('0.851 0.467 0.024 rg');
  cmds.push('0 723 612 3 re f');

  // Encabezado blanco sobre barra
  cmds.push('1 1 1 rg');
  cmds.push(`BT /F2 13 Tf 40 762 Td (${encodeWinAnsiPdfLiteral('SMAT MINERALS  |  DURANGO, MEXICO')}) Tj ET`);
  cmds.push(`BT /F1 8.5 Tf 40 742 Td (${encodeWinAnsiPdfLiteral(spec.badge || 'TECHNICAL SPECIFICATION SHEET')}) Tj ET`);

  const hasDiagram = Boolean(spec.diagramKind);
  const titleWrapChars = hasDiagram ? 45 : 62;
  const titleFontSize = hasDiagram ? 12.5 : 14;
  const subWrapChars = hasDiagram ? 62 : 88;

  if (hasDiagram) {
    cmds.push(...buildCadSchematicCommands(spec.diagramKind, spec.diagramCaption));
  }

  // Titulo y resumen en columna izquierda
  let y = 696;
  cmds.push('0.059 0.090 0.165 rg');
  for (const titleLine of wrapPdfTextLines(spec.title, titleWrapChars).slice(0, 3)) {
    cmds.push(`BT /F2 ${titleFontSize} Tf 40 ${y} Td (${encodeWinAnsiPdfLiteral(titleLine)}) Tj ET`);
    y -= 16;
  }
  if (spec.subtitle) {
    cmds.push('0.200 0.255 0.333 rg');
    for (const subLine of wrapPdfTextLines(spec.subtitle, subWrapChars).slice(0, 3)) {
      cmds.push(`BT /F1 9.5 Tf 40 ${y} Td (${encodeWinAnsiPdfLiteral(subLine)}) Tj ET`);
      y -= 13;
    }
  }
  if (spec.abcCallout) {
    y -= 6;
    cmds.push('0.945 0.961 0.976 rg');
    cmds.push(`40 ${y - 16} 348 22 re f`);
    cmds.push('0.796 0.835 0.882 RG 0.7 w');
    cmds.push(`40 ${y - 16} 348 22 re S`);
    cmds.push('0.047 0.290 0.431 rg');
    cmds.push(`BT /F2 8.5 Tf 48 ${y - 9} Td (${encodeWinAnsiPdfLiteral(spec.abcCallout)}) Tj ET`);
    y -= 26;
  }

  if (hasDiagram && y > 550) {
    y = 550;
  } else {
    y -= 6;
  }
  cmds.push('0.796 0.835 0.882 RG 0.8 w 40 ' + y + ' m 572 ' + y + ' l S');
  y -= 18;

  // Tabla tecnica estructurada opcional (Seccion 1)
  if (Array.isArray(spec.specRows) && spec.specRows.length > 0) {
    cmds.push('0.047 0.290 0.431 rg');
    cmds.push(`BT /F2 10.5 Tf 40 ${y} Td (${encodeWinAnsiPdfLiteral(spec.specHeading || '1. TECHNICAL SPECIFICATION')}) Tj ET`);
    y -= 12;

    for (let idx = 0; idx < spec.specRows.length; idx += 1) {
      const row = spec.specRows[idx];
      const valLines = wrapPdfTextLines(row.value, 72).slice(0, 3);
      const rowH = Math.max(18, valLines.length * 11 + 6);
      if (y - rowH < 90) break;

      if (idx % 2 === 0) {
        cmds.push('0.973 0.980 0.988 rg');
        cmds.push(`40 ${y - rowH} 532 ${rowH} re f`);
      }
      cmds.push('0.855 0.886 0.922 RG 0.5 w');
      cmds.push(`40 ${y - rowH} 532 ${rowH} re S`);
      cmds.push(`198 ${y - rowH} m 198 ${y} l S`);

      cmds.push('0.059 0.090 0.165 rg');
      cmds.push(`BT /F2 8.5 Tf 46 ${y - 12} Td (${encodeWinAnsiPdfLiteral(row.label)}) Tj ET`);
      let vy = y - 12;
      for (const vl of valLines) {
        cmds.push(`BT /F1 8.5 Tf 206 ${vy} Td (${encodeWinAnsiPdfLiteral(vl)}) Tj ET`);
        vy -= 11.5;
      }
      y -= rowH;
    }
    y -= 18;
  }

  // Secciones tecnicas adicionales
  for (const sec of spec.sections || []) {
    if (y < 76) break;
    cmds.push('0.047 0.290 0.431 rg');
    cmds.push(`BT /F2 10.5 Tf 40 ${y} Td (${encodeWinAnsiPdfLiteral(sec.heading)}) Tj ET`);
    y -= 14;
    cmds.push('0.059 0.090 0.165 rg');
    for (const rawLine of sec.lines || []) {
      for (const wrapped of wrapPdfTextLines(rawLine, 88)) {
        if (y < 60) break;
        cmds.push(`BT /F1 9 Tf 46 ${y} Td (${encodeWinAnsiPdfLiteral(wrapped)}) Tj ET`);
        y -= 12.5;
      }
    }
    y -= 8;
  }

  // Pie institucional
  cmds.push('0.796 0.835 0.882 RG 0.8 w 40 46 m 572 46 l S');
  cmds.push('0.278 0.333 0.412 rg');
  cmds.push(`BT /F1 7.5 Tf 40 31 Td (${encodeWinAnsiPdfLiteral(spec.footerLine)}) Tj ET`);

  const streamContent = cmds.join('\n') + '\n';
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
    `6 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'ascii')} >>\nstream\n${streamContent}endstream\nendobj\n`,
    `7 0 obj\n<< /Title (${encodeWinAnsiPdfLiteral(spec.title)}) /Author (SMAT Minerals) /Subject (${encodeWinAnsiPdfLiteral(spec.subtitle || 'Mining Wear Spares')}) /Producer (SMAT MinimalPdf14 v20.0) >>\nendobj\n`,
  ];

  const chunks = ['%PDF-1.4\n'];
  const offsets = [0];
  let byteOffset = Buffer.byteLength(chunks[0], 'ascii');

  for (const obj of objects) {
    offsets.push(byteOffset);
    chunks.push(obj);
    byteOffset += Buffer.byteLength(obj, 'ascii');
  }

  const xrefOffset = byteOffset;
  chunks.push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= objects.length; i += 1) {
    chunks.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  chunks.push(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  return Buffer.from(chunks.join(''), 'ascii');
}
