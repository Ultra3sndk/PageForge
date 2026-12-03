/**
 * RTF read/write: proper group/destination skipping, Windows-1252 hex escapes,
 * signed 16-bit Unicode `\uN` with `\uc` skip count, bold/italic/underline, tables.
 */

import {
  createEmptyDocument,
  type Block,
  type DocumentModel,
  type Paragraph,
  type Run,
  type Table,
  type TableCell,
  type TableRow,
} from '@pageforge/model';

/** Windows-1252 mapping for bytes 0x80–0x9F. */
const CP1252_HIGH: Record<number, string> = {
  0x80: '€',
  0x82: '‚',
  0x83: 'ƒ',
  0x84: '„',
  0x85: '…',
  0x86: '†',
  0x87: '‡',
  0x88: 'ˆ',
  0x89: '‰',
  0x8a: 'Š',
  0x8b: '‹',
  0x8c: 'Œ',
  0x8e: 'Ž',
  0x91: '‘',
  0x92: '’',
  0x93: '“',
  0x94: '”',
  0x95: '•',
  0x96: '–',
  0x97: '—',
  0x98: '˜',
  0x99: '™',
  0x9a: 'š',
  0x9b: '›',
  0x9c: 'œ',
  0x9e: 'ž',
  0x9f: 'Ÿ',
};

const SKIP_DESTINATIONS = new Set([
  'fonttbl',
  'colortbl',
  'stylesheet',
  'info',
  'pict',
  'object',
  'header',
  'footer',
  'headerl',
  'headerr',
  'headerf',
  'footerl',
  'footerr',
  'footerf',
  'listtable',
  'listoverridetable',
  'revtbl',
  'rsidtbl',
  'generator',
  'themedata',
  'colorschememapping',
  'latentstyles',
  'datastore',
  'xmlnstbl',
  'fldinst',
]);

interface RtfState {
  uc: number;
  skip: boolean;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  inTable: boolean;
}

function decodeCp1252Byte(byte: number): string {
  return CP1252_HIGH[byte] ?? String.fromCharCode(byte);
}

export function readRtf(rtf: string, title = 'Untitled'): DocumentModel {
  const doc = createEmptyDocument(title);
  const stack: RtfState[] = [];
  let state: RtfState = {
    uc: 1,
    skip: false,
    bold: false,
    italic: false,
    underline: false,
    inTable: false,
  };

  const blocks: Block[] = [];
  let currentRuns: Run[] = [];
  let pendingTableRows: TableRow[] = [];
  let currentRowCells: TableCell[] = [];
  let currentCellParas: Paragraph[] = [];

  const makePara = (): Paragraph => {
    const p: Paragraph = {
      type: 'paragraph',
      styleId: 'Normal',
      runs: currentRuns.length > 0 ? currentRuns : [{ text: '' }],
    };
    currentRuns = [];
    return p;
  };

  const flushPendingTable = (): void => {
    if (currentRowCells.length > 0) {
      pendingTableRows.push({ cells: currentRowCells });
      currentRowCells = [];
    }
    if (pendingTableRows.length > 0) {
      blocks.push({ type: 'table', rows: pendingTableRows });
      pendingTableRows = [];
    }
  };

  const pushText = (ch: string): void => {
    if (state.skip || ch.length === 0) return;
    const prev = currentRuns[currentRuns.length - 1];
    if (
      prev !== undefined &&
      Boolean(prev.bold) === state.bold &&
      Boolean(prev.italic) === state.italic &&
      Boolean(prev.underline) === state.underline
    ) {
      prev.text += ch;
    } else {
      currentRuns.push({
        text: ch,
        bold: state.bold || undefined,
        italic: state.italic || undefined,
        underline: state.underline || undefined,
      });
    }
  };

  const flushParagraph = (): void => {
    if (state.inTable || currentRowCells.length > 0 || currentCellParas.length > 0) {
      currentCellParas.push(makePara());
      return;
    }
    flushPendingTable();
    blocks.push(makePara());
  };

  let i = 0;
  let pendingSkipChars = 0;

  while (i < rtf.length) {
    const ch = rtf[i]!;
    if (ch === '{') {
      stack.push({ ...state });
      i += 1;
      continue;
    }
    if (ch === '}') {
      state = stack.pop() ?? {
        uc: 1,
        skip: false,
        bold: false,
        italic: false,
        underline: false,
        inTable: false,
      };
      pendingSkipChars = 0;
      i += 1;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      i += 1;
      continue;
    }
    if (ch === '\\') {
      const next = rtf[i + 1];
      if (next === undefined) break;
      if (next === '\\' || next === '{' || next === '}') {
        if (pendingSkipChars > 0) pendingSkipChars -= 1;
        else pushText(next);
        i += 2;
        continue;
      }
      if (next === '*') {
        // Ignorable destination group `{\*\...}`
        state.skip = true;
        i += 2;
        continue;
      }
      if (next === '~') {
        if (pendingSkipChars > 0) pendingSkipChars -= 1;
        else pushText('\u00a0');
        i += 2;
        continue;
      }
      if (next === '_') {
        if (pendingSkipChars > 0) pendingSkipChars -= 1;
        else pushText('-');
        i += 2;
        continue;
      }
      if (next === '\'') {
        const hex = rtf.slice(i + 2, i + 4);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          if (pendingSkipChars > 0) {
            pendingSkipChars -= 1;
          } else {
            pushText(decodeCp1252Byte(Number.parseInt(hex, 16)));
          }
          i += 4;
          continue;
        }
      }
      // Control word: \[a-zA-Z]+(-?\d+)?[ ]?
      const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(rtf.slice(i));
      if (m !== null) {
        const word = m[1]!.toLowerCase();
        const param = m[2] !== undefined ? Number.parseInt(m[2], 10) : undefined;
        i += m[0].length;

        if (SKIP_DESTINATIONS.has(word)) {
          state.skip = true;
          continue;
        }
        if (state.skip) continue;

        if (word === 'uc' && param !== undefined) {
          state.uc = Math.max(0, param);
        } else if (word === 'u' && param !== undefined) {
          const code = param < 0 ? param + 65536 : param;
          pushText(String.fromCharCode(code));
          pendingSkipChars = state.uc;
        } else if (word === 'trowd') {
          if (!state.inTable && currentRuns.length > 0 && currentRowCells.length === 0) {
            flushPendingTable();
            blocks.push(makePara());
          }
          state.inTable = true;
        } else if (word === 'intbl') {
          state.inTable = true;
        } else if (word === 'cell') {
          if (currentRuns.length > 0 || currentCellParas.length === 0) {
            currentCellParas.push(makePara());
          }
          currentRowCells.push({ blocks: currentCellParas });
          currentCellParas = [];
          state.inTable = true;
        } else if (word === 'row') {
          if (currentRuns.length > 0 || currentCellParas.length > 0) {
            if (currentRuns.length > 0) currentCellParas.push(makePara());
            currentRowCells.push({ blocks: currentCellParas });
            currentCellParas = [];
          }
          if (currentRowCells.length > 0) {
            pendingTableRows.push({ cells: currentRowCells });
            currentRowCells = [];
          }
          state.inTable = false;
        } else if (word === 'page') {
          if (currentRuns.length > 0) flushParagraph();
          flushPendingTable();
          blocks.push({ type: 'pageBreak' });
        } else if (word === 'par') {
          flushParagraph();
        } else if (word === 'line') {
          pushText('\n');
        } else if (word === 'tab') {
          pushText('\t');
        } else if (word === 'pard') {
          // Reset paragraph formatting — never emits a newline.
          state.bold = false;
          state.italic = false;
          state.underline = false;
          state.inTable = false;
        } else if (word === 'b') {
          state.bold = param !== 0;
        } else if (word === 'i') {
          state.italic = param !== 0;
        } else if (word === 'ul') {
          state.underline = param !== 0;
        } else if (word === 'ulnone') {
          state.underline = false;
        }
        continue;
      }
      i += 2;
      continue;
    }

    if (pendingSkipChars > 0) {
      pendingSkipChars -= 1;
    } else {
      pushText(ch);
    }
    i += 1;
  }

  if (currentCellParas.length > 0 || (state.inTable && currentRuns.length > 0)) {
    if (currentRuns.length > 0) currentCellParas.push(makePara());
    currentRowCells.push({ blocks: currentCellParas });
    currentCellParas = [];
  }
  flushPendingTable();
  if (currentRuns.length > 0 || blocks.length === 0) {
    blocks.push(makePara());
  }

  return { ...doc, body: blocks.length > 0 ? blocks : doc.body };
}

export function writeRtf(doc: DocumentModel): string {
  const chunks: string[] = [
    '{\\rtf1\\ansi\\ansicpg1252\\deff0\\uc1',
    '{\\fonttbl{\\f0 Calibri;}}',
    '\\f0\\fs22 ',
  ];
  for (const block of doc.body) {
    if (block.type === 'paragraph') {
      chunks.push(paragraphToRtf(block));
      chunks.push('\\par\n');
    } else if (block.type === 'table') {
      chunks.push(tableToRtf(block));
    } else if (block.type === 'pageBreak') {
      chunks.push('\\page ');
    }
  }
  chunks.push('}');
  return chunks.join('');
}

function paragraphToRtf(p: Paragraph): string {
  const chunks: string[] = [];
  for (const run of p.runs) {
    if (run.bold === true) chunks.push('\\b ');
    if (run.italic === true) chunks.push('\\i ');
    if (run.underline === true) chunks.push('\\ul ');
    chunks.push(escapeRtf(run.text));
    if (run.underline === true) chunks.push('\\ul0 ');
    if (run.italic === true) chunks.push('\\i0 ');
    if (run.bold === true) chunks.push('\\b0 ');
  }
  return chunks.join('');
}

function tableToRtf(table: Table): string {
  const colCount = Math.max(1, ...table.rows.map((r) => r.cells.length));
  const cellWidthTwips = 3000;
  const cellxLine = Array.from(
    { length: colCount },
    (_, i) => `\\cellx${String((i + 1) * cellWidthTwips)}`,
  ).join('');

  const chunks: string[] = [];
  for (const row of table.rows) {
    chunks.push(`\\trowd\\trleft0${cellxLine}\n`);
    for (const cell of row.cells) {
      chunks.push(`\\intbl ${paragraphsToRtfPlain(cell)}\\cell `);
    }
    for (let i = row.cells.length; i < colCount; i++) chunks.push('\\cell ');
    chunks.push('\\row\n');
  }
  return chunks.join('');
}

function paragraphsToRtfPlain(cell: TableCell): string {
  return cell.blocks
    .filter((b): b is Paragraph => b.type === 'paragraph')
    .map((p) => paragraphToRtf(p))
    .join('\\par ');
}

function escapeRtf(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    const unit = text.charCodeAt(i);
    if (ch === '\\' || ch === '{' || ch === '}') {
      out += `\\${ch}`;
    } else if (ch === '\n') {
      out += '\\line ';
    } else if (ch === '\t') {
      out += '\\tab ';
    } else if (unit > 127) {
      // RTF \uN uses signed 16-bit UTF-16 code units (-32768..32767).
      const signed = unit > 32767 ? unit - 65536 : unit;
      out += `\\u${String(signed)}?`;
    } else {
      out += ch;
    }
  }
  return out;
}
