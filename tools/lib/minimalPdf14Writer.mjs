/**
 * tools/lib/minimalPdf14Writer.mjs — Escritor binario puro PDF 1.4 bit-a-bit determinista (0 deps).
 * Emite tabla xref con offsets exactos, codificacion WinAnsi octal pura ASCII y cero fechas mutables
 * (`/CreationDate` omitida) para evitar drift en control de versiones y STALE_BUILD_ARTIFACT.
 */

const WINANSI_MAP = new Map([
  ['¡', 0xa1], ['°', 0xb0], ['µ', 0xb5], ['·', 0xb7], ['¿', 0xbf],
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

/**
 * Compila una ficha PDF 1.4 de 1 pagina Carta (612x792 pt) bit-a-bit determinista.
 * @param {{
 *   title: string,
 *   subtitle?: string,
 *   badge?: string,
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
  cmds.push(`BT /F1 9 Tf 40 742 Td (${encodeWinAnsiPdfLiteral(spec.badge || 'TECHNICAL SPECIFICATION SHEET')}) Tj ET`);

  // Titulo principal
  let y = 696;
  cmds.push('0.059 0.090 0.165 rg');
  for (const titleLine of wrapPdfTextLines(spec.title, 62).slice(0, 2)) {
    cmds.push(`BT /F2 14 Tf 40 ${y} Td (${encodeWinAnsiPdfLiteral(titleLine)}) Tj ET`);
    y -= 18;
  }
  if (spec.subtitle) {
    cmds.push('0.200 0.255 0.333 rg');
    for (const subLine of wrapPdfTextLines(spec.subtitle, 88).slice(0, 2)) {
      cmds.push(`BT /F1 9.5 Tf 40 ${y} Td (${encodeWinAnsiPdfLiteral(subLine)}) Tj ET`);
      y -= 13;
    }
  }
  y -= 6;
  cmds.push('0.796 0.835 0.882 RG 0.8 w 40 ' + y + ' m 572 ' + y + ' l S');
  y -= 20;

  // Secciones tecnicas
  for (const sec of spec.sections || []) {
    if (y < 76) break;
    cmds.push('0.047 0.290 0.431 rg');
    cmds.push(`BT /F2 10.5 Tf 40 ${y} Td (${encodeWinAnsiPdfLiteral(sec.heading)}) Tj ET`);
    y -= 14;
    cmds.push('0.059 0.090 0.165 rg');
    for (const rawLine of sec.lines || []) {
      for (const wrapped of wrapPdfTextLines(rawLine, 88)) {
        if (y < 64) break;
        cmds.push(`BT /F1 9.5 Tf 46 ${y} Td (${encodeWinAnsiPdfLiteral(wrapped)}) Tj ET`);
        y -= 12.5;
      }
    }
    y -= 8;
  }

  // Pie institucional
  cmds.push('0.796 0.835 0.882 RG 0.8 w 40 48 m 572 48 l S');
  cmds.push('0.278 0.333 0.412 rg');
  cmds.push(`BT /F1 8.5 Tf 40 32 Td (${encodeWinAnsiPdfLiteral(spec.footerLine)}) Tj ET`);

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
