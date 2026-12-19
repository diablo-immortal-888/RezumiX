import type { GoogleGenAI } from '@google/genai';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import path from 'path';
import WordExtractor from 'word-extractor';

export interface ParsedResumeDocument {
  fileName: string;
  detectedFormat: string;
  extractedText: string;
  originalCharCount: number;
  wasTruncated: boolean;
  usedAiOcr: boolean;
}

const IMAGE_MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const MAX_ZIP_ENTRIES = 400;
const MAX_ZIP_TEXT_PART_BYTES = 8 * 1024 * 1024;

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : ' ';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : ' ';
    })
    .replace(/&nbsp;/g, ' ');
}

function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function stripRtf(rtf: string): string {
  const withoutGroups = rtf
    .replace(/\{\\\*(?:[^{}]|\{[^{}]*\})*\}/g, ' ')
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict|object)(?:[^{}]|\{[^{}]*\})*\}/g, ' ');
  return normalizeExtractedText(
    withoutGroups
      .replace(/\\par[d]?/g, '\n')
      .replace(/\\line\b/g, '\n')
      .replace(/\\tab\b/g, ' ')
      .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\[a-zA-Z]+-?\d* ?/g, '')
      .replace(/[{}]/g, '')
  );
}

function stripHtml(html: string): string {
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(p|div|li|tr|h[1-6]|br|section)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return normalizeExtractedText(decodeXmlEntities(cleaned));
}

function extractBinaryStrings(buffer: Buffer): string {
  // Scan both ASCII and UTF-16LE runs inside legacy binary Office files (.ppt / .xls / fallback .doc)
  const asciiMatches = buffer.toString('latin1').match(/[\x20-\x7E\t]{4,}/g) ?? [];
  const utf16Matches: string[] = [];
  let current = '';
  for (let i = 0; i + 1 < buffer.length; i += 2) {
    const code = buffer.readUInt16LE(i);
    if ((code >= 0x20 && code <= 0x7e) || code === 0x0a || code === 0x0d || code === 0x09) {
      current += String.fromCharCode(code);
    } else {
      if (current.trim().length >= 4) {
        utf16Matches.push(current.trim());
      }
      current = '';
    }
  }
  if (current.trim().length >= 4) {
    utf16Matches.push(current.trim());
  }

  const filterNoise = (lines: string[]) =>
    lines
      .map((l) => l.trim())
      .filter((l) => l.length >= 3 && /[a-zA-Z]{2,}/.test(l))
      .filter(
        (l) =>
          !/^(Root Entry|PowerPoint Document|Workbook|Worksheet|Current User|SummaryInformation|DocumentSummaryInformation|Times New Roman|Arial|Calibri|Microsoft Office|Default Paragraph Font)$/i.test(
            l
          )
      );

  const combined = [...filterNoise(utf16Matches), ...filterNoise(asciiMatches)];
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const item of combined) {
    if (!seen.has(item)) {
      seen.add(item);
      deduped.push(item);
    }
  }
  return normalizeExtractedText(deduped.join('\n'));
}

function isEncryptedPdfBuffer(buffer: Buffer): boolean {
  const head = buffer.subarray(0, Math.min(buffer.length, 131072)).toString('latin1');
  const tailStart = Math.max(0, buffer.length - 131072);
  const tail = buffer.subarray(tailStart).toString('latin1');
  const encryptPattern = /\/Encrypt(?:\s+\d+\s+\d+\s+R|\s*<<)/;
  return encryptPattern.test(head) || encryptPattern.test(tail);
}

function isEncryptedOleOfficeBuffer(buffer: Buffer): boolean {
  const isOle =
    buffer.length >= 8 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0;
  if (!isOle) return false;
  return (
    buffer.includes(Buffer.from('E\0n\0c\0r\0y\0p\0t\0e\0d\0P\0a\0c\0k\0a\0g\0e')) ||
    buffer.includes(Buffer.from('E\0n\0c\0r\0y\0p\0t\0i\0o\0n\0I\0n\0f\0o')) ||
    buffer.includes('EncryptedPackage') ||
    buffer.includes('EncryptionInfo')
  );
}

function hasEncryptedZipEntries(buffer: Buffer): boolean {
  // Check ZIP local file header general-purpose bit flag bit 0 (0x0001 = encrypted)
  if (buffer.length >= 30 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    const flags = buffer.readUInt16LE(6);
    if ((flags & 0x0001) !== 0) {
      return true;
    }
  }
  return false;
}

async function safeLoadZip(buffer: Buffer, label: string): Promise<JSZip> {
  if (isEncryptedOleOfficeBuffer(buffer) || hasEncryptedZipEntries(buffer)) {
    throw new Error(
      `This ${label} file is password-protected or encrypted. Remove the password and re-upload, or paste your resume text below.`
    );
  }
  try {
    const zip = await JSZip.loadAsync(buffer);
    const entryNames = Object.keys(zip.files);
    if (entryNames.length === 0) {
      throw new Error(`This ${label} archive is empty.`);
    }
    if (entryNames.length > MAX_ZIP_ENTRIES) {
      throw new Error(`This ${label} file contains too many internal entries to scan safely.`);
    }
    return zip;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('too many internal') || msg.includes('empty') || msg.includes('password-protected')) {
      throw err;
    }
    throw new Error(
      `This ${label} file appears corrupted, password-protected, or unreadable. Please verify the file opens cleanly and re-upload.`
    );
  }
}

async function readZipEntryText(zip: JSZip, entryName: string): Promise<string> {
  const file = zip.files[entryName];
  if (!file || file.dir) return '';
  const buf = await file.async('nodebuffer');
  if (buf.length > MAX_ZIP_TEXT_PART_BYTES) {
    return buf.subarray(0, MAX_ZIP_TEXT_PART_BYTES).toString('utf-8');
  }
  return buf.toString('utf-8');
}

function extractXmlParagraphs(xml: string, paragraphTagRegex: RegExp): string {
  const chunks: string[] = [];
  const paragraphs = xml.match(paragraphTagRegex);
  if (paragraphs && paragraphs.length > 0) {
    for (const para of paragraphs) {
      const text = decodeXmlEntities(para.replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
      if (text) chunks.push(text);
    }
  } else {
    const flat = decodeXmlEntities(xml.replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (flat) chunks.push(flat);
  }
  return chunks.join('\n');
}

function extractDelimitedSpreadsheet(text: string, delimiter: ',' | '\t'): string {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  const lines = rows
    .slice(0, 2000)
    .map((cols) => cols.filter(Boolean).join(' | '))
    .filter(Boolean);
  return normalizeExtractedText(lines.join('\n'));
}

async function extractXlsx(buffer: Buffer): Promise<string> {
  const zip = await safeLoadZip(buffer, 'Excel (.xlsx)');

  // 1. Parse shared strings table if present
  const sharedStrings: string[] = [];
  if (zip.files['xl/sharedStrings.xml']) {
    const ssXml = await readZipEntryText(zip, 'xl/sharedStrings.xml');
    const siMatches = ssXml.match(/<si\b[\s\S]*?<\/si>/gi) ?? [];
    for (const si of siMatches.slice(0, 25000)) {
      const tMatches = si.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi) ?? [];
      if (tMatches.length > 0) {
        const joined = tMatches
          .map((t) => decodeXmlEntities(t.replace(/<[^>]+>/g, '')))
          .join('');
        sharedStrings.push(joined.trim());
      } else {
        sharedStrings.push(decodeXmlEntities(si.replace(/<[^>]+>/g, ' ')).trim());
      }
    }
  }

  // 2. Map sheet names if xl/workbook.xml & rels are available
  const sheetTitleByPath = new Map<string, string>();
  if (zip.files['xl/workbook.xml']) {
    const wbXml = await readZipEntryText(zip, 'xl/workbook.xml');
    const relsXml = zip.files['xl/_rels/workbook.xml.rels']
      ? await readZipEntryText(zip, 'xl/_rels/workbook.xml.rels')
      : '';

    const targetByRelId = new Map<string, string>();
    const relTags = relsXml.match(/<Relationship\b[^>]*>/gi) ?? [];
    for (const tag of relTags) {
      const id = tag.match(/\bId="([^"]+)"/i)?.[1];
      const target = tag.match(/\bTarget="([^"]+)"/i)?.[1];
      if (id && target) {
        const normalizedTarget = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.?\//, '')}`;
        targetByRelId.set(id, normalizedTarget);
      }
    }

    const sheetTags = wbXml.match(/<sheet\b[^>]*>/gi) ?? [];
    for (const tag of sheetTags) {
      const name = tag.match(/\bname="([^"]+)"/i)?.[1];
      const rid = tag.match(/\br:id="([^"]+)"/i)?.[1];
      if (name && rid && targetByRelId.has(rid)) {
        sheetTitleByPath.set(targetByRelId.get(rid)!, decodeXmlEntities(name));
      }
    }
  }

  // 3. Extract worksheets in numeric order
  const sheetFiles = Object.keys(zip.files)
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = parseInt(a.match(/(\d+)/)?.[1] || '0', 10);
      const numB = parseInt(b.match(/(\d+)/)?.[1] || '0', 10);
      return numA - numB;
    });

  const sheetOutputs: string[] = [];
  for (const sheetPath of sheetFiles.slice(0, 25)) {
    const xml = await readZipEntryText(zip, sheetPath);
    const rowMatches = xml.match(/<row\b[\s\S]*?<\/row>/gi) ?? [];
    const formattedRows: string[] = [];

    for (const rowXml of rowMatches.slice(0, 2000)) {
      const cellMatches = rowXml.match(/<c\b[\s\S]*?<\/c>/gi) ?? [];
      const rowCells: string[] = [];

      for (const cellXml of cellMatches.slice(0, 60)) {
        const typeAttr = cellXml.match(/\bt="([^"]+)"/i)?.[1] || '';
        let val = '';

        if (typeAttr === 'inlineStr') {
          val = decodeXmlEntities(cellXml.replace(/<[^>]+>/g, ' ')).trim();
        } else {
          const vMatch = cellXml.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i)?.[1];
          if (vMatch !== undefined) {
            if (typeAttr === 's') {
              const idx = parseInt(vMatch.trim(), 10);
              val = Number.isFinite(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
            } else {
              val = decodeXmlEntities(vMatch).trim();
            }
          }
        }

        if (val) rowCells.push(val);
      }

      if (rowCells.length > 0) {
        formattedRows.push(rowCells.join(' | '));
      }
    }

    if (formattedRows.length > 0) {
      const sheetName = sheetTitleByPath.get(sheetPath);
      const header = sheetFiles.length > 1 && sheetName ? `[Sheet: ${sheetName}]\n` : '';
      sheetOutputs.push(`${header}${formattedRows.join('\n')}`);
    }
  }

  return normalizeExtractedText(sheetOutputs.join('\n\n'));
}

async function extractOpenDocumentSpreadsheet(buffer: Buffer): Promise<string> {
  const zip = await safeLoadZip(buffer, 'OpenDocument Spreadsheet (.ods)');
  if (!zip.files['content.xml']) return '';
  const xml = await readZipEntryText(zip, 'content.xml');
  const rowMatches = xml.match(/<table:table-row\b[\s\S]*?<\/table:table-row>/gi) ?? [];
  const rows: string[] = [];
  for (const rowXml of rowMatches.slice(0, 2000)) {
    const cells = rowXml.match(/<table:table-cell\b[\s\S]*?<\/table:table-cell>/gi) ?? [];
    const cellTexts = cells
      .map((c) => decodeXmlEntities(c.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    if (cellTexts.length > 0) {
      rows.push(cellTexts.join(' | '));
    }
  }
  return normalizeExtractedText(rows.join('\n'));
}

async function extractPptx(buffer: Buffer): Promise<string> {
  const zip = await safeLoadZip(buffer, 'PowerPoint (.pptx)');
  const slideFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = parseInt(a.match(/(\d+)/)?.[1] || '0', 10);
      const numB = parseInt(b.match(/(\d+)/)?.[1] || '0', 10);
      return numA - numB;
    });

  const sections: string[] = [];
  for (const slidePath of slideFiles.slice(0, 80)) {
    const slideNum = slidePath.match(/(\d+)/)?.[1] || '';
    const xml = await readZipEntryText(zip, slidePath);
    const slideText = extractXmlParagraphs(xml, /<a:p\b[\s\S]*?<\/a:p>/gi);
    if (slideText) {
      sections.push(`[Slide ${slideNum}]\n${slideText}`);
    }
  }

  const noteFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(name))
    .sort((a, b) => {
      const numA = parseInt(a.match(/(\d+)/)?.[1] || '0', 10);
      const numB = parseInt(b.match(/(\d+)/)?.[1] || '0', 10);
      return numA - numB;
    });

  for (const notePath of noteFiles.slice(0, 80)) {
    const noteNum = notePath.match(/(\d+)/)?.[1] || '';
    const xml = await readZipEntryText(zip, notePath);
    const noteText = extractXmlParagraphs(xml, /<a:p\b[\s\S]*?<\/a:p>/gi);
    if (noteText && !/^\d+$/.test(noteText.trim())) {
      sections.push(`[Speaker Notes ${noteNum}]\n${noteText}`);
    }
  }

  return normalizeExtractedText(sections.join('\n\n'));
}

async function extractOpenDocument(buffer: Buffer): Promise<string> {
  const zip = await safeLoadZip(buffer, 'OpenDocument (.odt/.odp)');
  if (!zip.files['content.xml']) return '';
  const xml = await readZipEntryText(zip, 'content.xml');
  return normalizeExtractedText(extractXmlParagraphs(xml, /<text:(?:p|h)\b[\s\S]*?<\/text:(?:p|h)>/gi));
}

function extractDocxXmlStructured(xml: string): string {
  // Preserve multi-column table cells and floating text boxes (<w:txbxContent>) cleanly
  const normalizedXml = xml
    .replace(/<w:br\b[^>]*\/>/gi, '\n')
    .replace(/<w:tab\b[^>]*\/>/gi, ' ')
    .replace(/<\/w:tc>/gi, '\n')
    .replace(/<\/w:tr>/gi, '\n');

  const lines: string[] = [];
  const pMatches = normalizedXml.match(/<w:p\b[\s\S]*?<\/w:p>/gi) ?? [];
  for (const para of pMatches) {
    const textRuns = para.match(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gi);
    const raw =
      textRuns && textRuns.length > 0
        ? textRuns.map((r) => decodeXmlEntities(r.replace(/<[^>]+>/g, ''))).join('')
        : decodeXmlEntities(para.replace(/<[^>]+>/g, ' '));
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (cleaned) {
      lines.push(cleaned);
    }
  }
  return normalizeExtractedText(lines.join('\n'));
}

async function extractDocxWithZipFallback(buffer: Buffer): Promise<string> {
  if (isEncryptedOleOfficeBuffer(buffer) || hasEncryptedZipEntries(buffer)) {
    throw new Error(
      'This Word (.docx) file is password-protected or encrypted. Remove the password and re-upload, or paste your resume text below.'
    );
  }

  let mammothText = '';
  try {
    const res = await mammoth.extractRawText({ buffer });
    mammothText = normalizeExtractedText(res.value || '');
  } catch {
    // Fallback to direct OOXML extraction below
  }

  // Always inspect word/document.xml & headers/footers to capture multi-column floating textboxes missed by mammoth
  let structuredText = '';
  try {
    const zip = await safeLoadZip(buffer, 'Word (.docx)');
    const docParts = Object.keys(zip.files)
      .filter((name) => /^word\/(document|header\d+|footer\d+)\.xml$/i.test(name))
      .sort((a, b) => {
        if (a === 'word/document.xml') return -1;
        if (b === 'word/document.xml') return 1;
        return a.localeCompare(b);
      });

    const segments: string[] = [];
    for (const part of docParts) {
      const xml = await readZipEntryText(zip, part);
      const txt = extractDocxXmlStructured(xml);
      if (txt) segments.push(txt);
    }
    structuredText = normalizeExtractedText(segments.join('\n\n'));
  } catch (err) {
    if (!mammothText) {
      throw err;
    }
  }

  if (!mammothText) return structuredText;
  if (!structuredText) return mammothText;

  // If template uses text boxes / sidebars missed by mammoth, structured OOXML has meaningfully more content
  if (structuredText.length > mammothText.length * 1.15) {
    return structuredText;
  }
  return mammothText;
}

async function extractLegacyDoc(buffer: Buffer): Promise<string> {
  if (isEncryptedOleOfficeBuffer(buffer)) {
    throw new Error(
      'This Word (.doc) file is password-protected or encrypted. Save an unprotected copy or paste your resume text below.'
    );
  }
  try {
    const extractor = new WordExtractor();
    const doc = await extractor.extract(buffer);
    const parts = [
      doc.getHeaders({ includeFootnotes: false }),
      doc.getBody(),
      doc.getTextboxes({ includeHeadersAndFooters: false }),
      doc.getFooters(),
    ]
      .map((s) => (s || '').trim())
      .filter(Boolean);
    const combined = normalizeExtractedText(parts.join('\n\n'));
    if (combined.length >= 10) return combined;
  } catch {
    // Fallback to binary string scan if legacy .doc header varies
  }
  return extractBinaryStrings(buffer);
}

const UNREADABLE_DOC_TOKEN = '[UNREADABLE_OR_EMPTY_DOCUMENT]';

async function extractWithGeminiMultimodal(
  ai: GoogleGenAI,
  modelName: string,
  base64Data: string,
  mimeType: string,
  withRetry: <T>(fn: () => Promise<T>) => Promise<T>
): Promise<string> {
  const response = await withRetry(() =>
    ai.models.generateContent({
      model: modelName,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
          {
            text: `Extract all readable resume, CV, skills, project, education, and work experience text from this document verbatim in a clean, readable plain-text layout. Preserve section headers, bullet points, dates, metrics, and skills accurately without adding commentary. Do NOT guess or invent text if the pages are blank, blurry, or purely decorative images. If there is no readable resume/CV text, reply ONLY with ${UNREADABLE_DOC_TOKEN}.`,
          },
        ],
      },
      config: {
        systemInstruction:
          'You are an accurate document OCR and text extractor. Output only the extracted document content cleanly without commentary or markdown code fences.',
      },
    })
  );
  const raw = normalizeExtractedText(response.text ?? '');
  if (raw.includes(UNREADABLE_DOC_TOKEN)) {
    return '';
  }
  return raw;
}

async function detectZipSubType(buffer: Buffer): Promise<'docx' | 'xlsx' | 'pptx' | 'odt' | 'odp' | 'ods' | null> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    if (zip.files['word/document.xml']) return 'docx';
    if (zip.files['xl/workbook.xml']) return 'xlsx';
    if (zip.files['ppt/presentation.xml']) return 'pptx';
    if (zip.files['mimetype']) {
      const mt = (await readZipEntryText(zip, 'mimetype')).trim();
      if (mt.includes('spreadsheet')) return 'ods';
      if (mt.includes('presentation')) return 'odp';
      if (mt.includes('text')) return 'odt';
    }
  } catch {
    return null;
  }
  return null;
}

export async function parseResumeDocument(options: {
  fileName: string;
  mimeType: string;
  base64Data: string;
  ai: GoogleGenAI;
  modelName: string;
  withRetry: <T>(fn: () => Promise<T>) => Promise<T>;
  maxChars?: number;
}): Promise<ParsedResumeDocument> {
  const { fileName, mimeType, base64Data, ai, modelName, withRetry, maxChars = 4000 } = options;
  const cleanName = path.basename(fileName || 'resume');
  const ext = path.extname(cleanName).toLowerCase();
  const cleanMime = mimeType.split(';')[0].trim().toLowerCase();

  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(base64Data)) {
    throw new Error(`Invalid file encoding received for "${cleanName}". Please re-select the file.`);
  }

  const buffer = Buffer.from(base64Data, 'base64');

  if (buffer.length === 0) {
    throw new Error('The selected file appears to be empty.');
  }

  let detectedFormat = 'Document';
  let rawText = '';
  let usedAiOcr = false;

  const isPdfMagic = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const isZipMagic = buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;

  if (ext === '.pdf' || cleanMime === 'application/pdf' || isPdfMagic) {
    if (!isPdfMagic) {
      throw new Error(`"${cleanName}" does not appear to be a valid PDF file.`);
    }
    if (isEncryptedPdfBuffer(buffer)) {
      throw new Error(
        `"${cleanName}" is password-protected or encrypted. Export an unprotected PDF copy, upload an image screenshot, or paste your resume text below.`
      );
    }
    detectedFormat = 'PDF Document (.pdf)';
    usedAiOcr = true;
    rawText = await extractWithGeminiMultimodal(ai, modelName, base64Data, 'application/pdf', withRetry);
  } else if (IMAGE_MIME_BY_EXT[ext] || cleanMime.startsWith('image/')) {
    const resolvedImgMime = IMAGE_MIME_BY_EXT[ext] || cleanMime || 'image/png';
    detectedFormat = `Image Document (${ext || resolvedImgMime})`;
    usedAiOcr = true;
    rawText = await extractWithGeminiMultimodal(ai, modelName, base64Data, resolvedImgMime, withRetry);
  } else if (
    ext === '.docx' ||
    ext === '.docm' ||
    cleanMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    detectedFormat = 'Word Document (.docx)';
    rawText = await extractDocxWithZipFallback(buffer);
  } else if (ext === '.doc' || cleanMime === 'application/msword') {
    detectedFormat = 'Word Document (.doc)';
    rawText = await extractLegacyDoc(buffer);
  } else if (ext === '.csv' || cleanMime === 'text/csv') {
    detectedFormat = 'CSV Spreadsheet (.csv)';
    rawText = extractDelimitedSpreadsheet(buffer.toString('utf-8'), ',');
  } else if (ext === '.tsv' || cleanMime === 'text/tab-separated-values') {
    detectedFormat = 'TSV Spreadsheet (.tsv)';
    rawText = extractDelimitedSpreadsheet(buffer.toString('utf-8'), '\t');
  } else if (
    ext === '.xlsx' ||
    ext === '.xlsm' ||
    cleanMime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    detectedFormat = `Excel Workbook (${ext || '.xlsx'})`;
    rawText = await extractXlsx(buffer);
  } else if (ext === '.ods' || cleanMime === 'application/vnd.oasis.opendocument.spreadsheet') {
    detectedFormat = 'OpenDocument Spreadsheet (.ods)';
    rawText = await extractOpenDocumentSpreadsheet(buffer);
  } else if (
    ext === '.xls' ||
    ext === '.xlsb' ||
    cleanMime.includes('ms-excel')
  ) {
    if (isEncryptedOleOfficeBuffer(buffer)) {
      throw new Error(
        `This Excel workbook ("${cleanName}") is password-protected or encrypted. Remove protection and re-upload.`
      );
    }
    detectedFormat = `Excel Spreadsheet (${ext || '.xls'})`;
    rawText = extractBinaryStrings(buffer);
  } else if (
    ext === '.pptx' ||
    ext === '.pptm' ||
    cleanMime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ) {
    detectedFormat = 'PowerPoint Presentation (.pptx)';
    rawText = await extractPptx(buffer);
  } else if (ext === '.ppt' || cleanMime === 'application/vnd.ms-powerpoint') {
    if (isEncryptedOleOfficeBuffer(buffer)) {
      throw new Error(
        `This PowerPoint deck ("${cleanName}") is password-protected or encrypted. Remove protection and re-upload.`
      );
    }
    detectedFormat = 'PowerPoint Presentation (.ppt)';
    rawText = extractBinaryStrings(buffer);
  } else if (ext === '.odt' || ext === '.odp' || cleanMime.includes('opendocument')) {
    detectedFormat = `OpenDocument (${ext || '.odf'})`;
    rawText = await extractOpenDocument(buffer);
  } else if (ext === '.rtf' || cleanMime === 'application/rtf' || cleanMime === 'text/rtf') {
    detectedFormat = 'Rich Text Document (.rtf)';
    rawText = stripRtf(buffer.toString('utf-8'));
  } else if (ext === '.html' || ext === '.htm' || cleanMime === 'text/html') {
    detectedFormat = 'HTML Document';
    rawText = stripHtml(buffer.toString('utf-8'));
  } else if (
    ext === '.txt' ||
    ext === '.md' ||
    ext === '.json' ||
    cleanMime.startsWith('text/') ||
    cleanMime === 'application/json'
  ) {
    detectedFormat = ext ? `Text Document (${ext})` : 'Text Document';
    rawText = normalizeExtractedText(buffer.toString('utf-8'));
  } else if (isEncryptedOleOfficeBuffer(buffer)) {
    throw new Error(
      `"${cleanName}" is a password-protected or encrypted Office file. Remove the password and re-upload, or paste your resume text below.`
    );
  } else if (isZipMagic) {
    const subType = await detectZipSubType(buffer);
    if (subType === 'docx') {
      detectedFormat = 'Word Document (.docx)';
      rawText = await extractDocxWithZipFallback(buffer);
    } else if (subType === 'xlsx') {
      detectedFormat = 'Excel Workbook (.xlsx)';
      rawText = await extractXlsx(buffer);
    } else if (subType === 'ods') {
      detectedFormat = 'OpenDocument Spreadsheet (.ods)';
      rawText = await extractOpenDocumentSpreadsheet(buffer);
    } else if (subType === 'pptx') {
      detectedFormat = 'PowerPoint Presentation (.pptx)';
      rawText = await extractPptx(buffer);
    } else if (subType === 'odt' || subType === 'odp') {
      detectedFormat = `OpenDocument (.${subType})`;
      rawText = await extractOpenDocument(buffer);
    } else {
      throw new Error(
        `This ZIP-based file ("${cleanName}") could not be matched to a supported resume format (.docx, .xlsx, .pptx, .odt, .ods, .odp).`
      );
    }
  } else {
    // Attempt plain UTF-8 fallback only for readable plain-text files
    const utf8 = normalizeExtractedText(buffer.toString('utf-8'));
    const replacementRatio = (utf8.match(/\uFFFD/g)?.length || 0) / Math.max(1, utf8.length);
    if (replacementRatio < 0.05 && utf8.length >= 20) {
      detectedFormat = ext ? `Document (${ext})` : 'Document';
      rawText = utf8;
    } else {
      throw new Error(
        `Unsupported file format "${ext || cleanMime || cleanName}". Please upload PDF, Word (.doc/.docx), Excel (.xls/.xlsx/.csv), PowerPoint (.ppt/.pptx), RTF, OpenDocument, TXT, or an image.`
      );
    }
  }

  const normalized = normalizeExtractedText(rawText);
  const alphaCharCount = (normalized.match(/[a-zA-Z0-9]/g) ?? []).length;
  const wordCount = normalized.split(/\s+/).filter((w) => w.length >= 2).length;
  const isPdfDoc = ext === '.pdf' || cleanMime === 'application/pdf' || isPdfMagic;

  if (normalized.length < (isPdfDoc ? 50 : 15) || alphaCharCount < (isPdfDoc ? 35 : 10) || wordCount < (isPdfDoc ? 8 : 3)) {
    if (isPdfDoc) {
      throw new Error(
        `Scanned or image-only PDF detected: "${cleanName}" yielded very little selectable or legible text (${wordCount} words). Please upload a text-based PDF, export pages as a high-resolution PNG/JPG image, or paste your resume text directly below.`
      );
    }
    throw new Error(
      `Could not extract readable resume text from "${cleanName}". Make sure the document is not empty, password-protected, or blank.`
    );
  }

  const originalCharCount = normalized.length;
  const wasTruncated = originalCharCount > maxChars;
  const extractedText = wasTruncated ? normalized.slice(0, maxChars).trim() : normalized;

  return {
    fileName: cleanName,
    detectedFormat,
    extractedText,
    originalCharCount,
    wasTruncated,
    usedAiOcr,
  };
}

