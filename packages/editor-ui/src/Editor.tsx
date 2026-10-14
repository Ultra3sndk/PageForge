/**
 * Document editor driven by DocumentModel.
 *
 * The model is the source of truth. The page is contentEditable for caret and
 * typing; structural commands (styles, lists, undo) go through model mutators
 * so OOXML export never depends on scraping the DOM.
 */

import {
  canRedo,
  canUndo,
  createEmptyDocument,
  createHistory,
  documentPlainText,
  ensureHeaderFooter,
  findInDocument,
  formatParagraphRuns,
  insertBlock,
  insertImage,
  insertShape,
  insertTextBox,
  insertToc,
  pushHistory,
  redo,
  replaceAllInDocument,
  setParagraphAlign,
  setParagraphRuns,
  setParagraphStyle,
  undo,
  updateTableOfContents,
  type Align,
  type Block,
  type DocumentModel,
  type HistoryState,
  type Paragraph,
  type Run,
  type StyleId,
} from '@pageforge/model';
import { lookupSynonyms, type SpellLocale } from '@pageforge/spell/browser';
import {
  createElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
} from 'react';

import { ReviewsPanel } from './ReviewsPanel.js';
import { ToolsPanel } from './ToolsPanel.js';

/** Hunspell runs in the main process; the renderer only receives results. */
export interface SpellCheckResult {
  spelling: Array<{ word: string; suggestions: string[] }>;
  grammar: Array<{ message: string }>;
}

export interface SpellApi {
  checkDocument: (
    doc: DocumentModel,
    locale: SpellLocale,
  ) => SpellCheckResult | Promise<SpellCheckResult>;
}

export interface EditorProps {
  document: DocumentModel;
  onChange: (doc: DocumentModel) => void;
  zoom?: number;
  compatibilitySummary?: string;
  dirty?: boolean;
  fileName?: string;
  /** Optional spell API (IPC from Electron main). Thesaurus stays local. */
  spell?: SpellApi;
}

const FONTS = ['Calibri', 'Cambria', 'Georgia', 'Times New Roman', 'Arial', 'Courier New'];
const SIZES = [9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36];

export function Editor(props: EditorProps): ReactElement {
  const { document: doc, onChange, zoom = 1, compatibilitySummary, dirty, fileName, spell } = props;
  const [history, setHistory] = useState<HistoryState>(() => createHistory(doc));
  const [selected, setSelected] = useState(0);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [matchCount, setMatchCount] = useState(0);
  const [spellHint, setSpellHint] = useState('');
  const [showReviews, setShowReviews] = useState(false);
  const [showTools, setShowTools] = useState(false);
  const [compareBaseline, setCompareBaseline] = useState<DocumentModel | null>(null);
  const [spellLocale, setSpellLocale] = useState<SpellLocale>('fr');
  const [syncKey, setSyncKey] = useState(0);
  const pageRef = useRef<HTMLDivElement>(null);
  const findId = useId();
  const lastExternal = useRef(doc);

  useEffect(() => {
    if (doc !== lastExternal.current) {
      lastExternal.current = doc;
      setHistory(createHistory(doc));
      setSelected(0);
      setSyncKey((k) => k + 1);
    }
  }, [doc]);

  const commit = useCallback(
    (next: DocumentModel) => {
      setHistory((h) => pushHistory(h, next));
      lastExternal.current = next;
      onChange(next);
    },
    [onChange],
  );

  const present = history.present;

  const applyStyle = (styleId: StyleId) => {
    commit(setParagraphStyle(present, selected, styleId));
  };

  const applyAlign = (align: Align) => {
    commit(setParagraphAlign(present, selected, align));
  };

  const applyRunPatch = (patch: Omit<Run, 'text'>) => {
    commit(formatParagraphRuns(present, selected, patch));
  };

  const toggleList = (type: 'bullet' | 'number') => {
    const block = present.body[selected];
    if (block === undefined || block.type !== 'paragraph') return;
    const nextList = block.list?.type === type ? undefined : ({ type, level: 0 } as const);
    const nextBody = [...present.body];
    nextBody[selected] = { ...block, list: nextList };
    commit({ ...present, body: nextBody });
  };

  const doUndo = () => {
    setHistory((h) => {
      const next = undo(h);
      lastExternal.current = next.present;
      onChange(next.present);
      return next;
    });
  };

  const doRedo = () => {
    setHistory((h) => {
      const next = redo(h);
      lastExternal.current = next.present;
      onChange(next.present);
      return next;
    });
  };

  const onFind = () => {
    const matches = findInDocument(present, findQuery, { caseSensitive: false });
    setMatchCount(matches.length);
    const first = matches[0];
    if (first !== undefined) setSelected(first.blockIndex);
  };

  const onReplaceAll = () => {
    const result = replaceAllInDocument(present, findQuery, replaceQuery, {
      caseSensitive: false,
    });
    commit(result.document);
    setMatchCount(result.count);
  };

  const insertTable = () => {
    const table: Block = {
      type: 'table',
      rows: [
        {
          cells: [
            { blocks: [{ type: 'paragraph', runs: [{ text: '' }] }] },
            { blocks: [{ type: 'paragraph', runs: [{ text: '' }] }] },
          ],
        },
        {
          cells: [
            { blocks: [{ type: 'paragraph', runs: [{ text: '' }] }] },
            { blocks: [{ type: 'paragraph', runs: [{ text: '' }] }] },
          ],
        },
      ],
    };
    commit(insertBlock(present, selected + 1, table));
  };

  const insertPageBreak = () => {
    commit(insertBlock(present, selected + 1, { type: 'pageBreak' }));
  };

  const insertTocBlock = () => {
    commit(updateTableOfContents(insertToc(present, selected + 1, 3)));
  };

  const insertLink = () => {
    const href = window.prompt('URL du lien', 'https://');
    if (href === null || href === '') return;
    applyRunPatch({ link: href });
  };

  const checkSpelling = () => {
    void (async () => {
      const parts: string[] = [];
      if (spell === undefined) {
        parts.push('Correcteur indisponible (hors process main)');
      } else {
        const result = await spell.checkDocument(present, spellLocale);
        if (result.spelling.length === 0 && result.grammar.length === 0) {
          parts.push(`Correcteur (${spellLocale}) : OK`);
        } else {
          parts.push(
            `Ortho ${String(result.spelling.length)} · Gram ${String(result.grammar.length)}`,
          );
          const first = result.spelling[0];
          if (first !== undefined) {
            parts.push(`${first.word} → ${first.suggestions.slice(0, 3).join(', ') || '—'}`);
          }
        }
      }
      const syn = lookupSynonyms(selectedParagraphWord(present, selected), spellLocale);
      if (syn.length > 0) parts.push(`Syn: ${syn.slice(0, 4).join(', ')}`);
      setSpellHint(parts.join(' — '));
    })();
  };

  const selectedBlock = present.body[selected];
  const selectedParagraph = selectedBlock?.type === 'paragraph' ? selectedBlock : undefined;

  const pageSetup = present.sections[0]?.pageSetup;
  const padStyle: CSSProperties = {
    ['--pf-pad-top' as string]: `${String((pageSetup?.margins.top ?? 1440) / 15)}px`,
    ['--pf-pad-right' as string]: `${String((pageSetup?.margins.right ?? 1440) / 15)}px`,
    ['--pf-pad-bottom' as string]: `${String((pageSetup?.margins.bottom ?? 1440) / 15)}px`,
    ['--pf-pad-left' as string]: `${String((pageSetup?.margins.left ?? 1440) / 15)}px`,
    transform: `scale(${String(zoom)})`,
  };

  return (
    <div className="pf-shell">
      <div className="pf-toolbar" role="toolbar" aria-label="Mise en forme">
        <button type="button" disabled={!canUndo(history)} onClick={doUndo} title="Annuler">
          Annuler
        </button>
        <button type="button" disabled={!canRedo(history)} onClick={doRedo} title="Rétablir">
          Rétablir
        </button>
        <span className="pf-sep" />
        <select
          aria-label="Style"
          value={selectedParagraph?.styleId ?? 'Normal'}
          onChange={(e) => applyStyle(e.target.value)}
        >
          <option value="Normal">Normal</option>
          <option value="Heading1">Titre 1</option>
          <option value="Heading2">Titre 2</option>
          <option value="Heading3">Titre 3</option>
        </select>
        <select
          aria-label="Police"
          value={selectedParagraph?.runs[0]?.font ?? 'Calibri'}
          onChange={(e) => applyRunPatch({ font: e.target.value })}
        >
          {FONTS.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>
        <select
          aria-label="Taille"
          value={String(selectedParagraph?.runs[0]?.sizePt ?? 11)}
          onChange={(e) => applyRunPatch({ sizePt: Number(e.target.value) })}
        >
          {SIZES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <input
          type="color"
          aria-label="Couleur"
          value={`#${selectedParagraph?.runs[0]?.color ?? '1a1f24'}`}
          onChange={(e) => applyRunPatch({ color: e.target.value.slice(1).toUpperCase() })}
        />
        <span className="pf-sep" />
        <button
          type="button"
          className={selectedParagraph?.runs[0]?.bold === true ? 'active' : ''}
          onClick={() => applyRunPatch({ bold: !(selectedParagraph?.runs[0]?.bold === true) })}
        >
          G
        </button>
        <button
          type="button"
          className={selectedParagraph?.runs[0]?.italic === true ? 'active' : ''}
          onClick={() => applyRunPatch({ italic: !(selectedParagraph?.runs[0]?.italic === true) })}
        >
          I
        </button>
        <button
          type="button"
          className={selectedParagraph?.runs[0]?.underline === true ? 'active' : ''}
          onClick={() =>
            applyRunPatch({ underline: !(selectedParagraph?.runs[0]?.underline === true) })
          }
        >
          S
        </button>
        <span className="pf-sep" />
        <button type="button" onClick={() => applyAlign('left')}>
          Gauche
        </button>
        <button type="button" onClick={() => applyAlign('center')}>
          Centre
        </button>
        <button type="button" onClick={() => applyAlign('right')}>
          Droite
        </button>
        <button type="button" onClick={() => applyAlign('justify')}>
          Justifier
        </button>
        <span className="pf-sep" />
        <button type="button" onClick={() => toggleList('bullet')}>
          Puces
        </button>
        <button type="button" onClick={() => toggleList('number')}>
          Numéros
        </button>
        <button
          type="button"
          onClick={() => {
            const block = present.body[selected];
            if (block?.type !== 'paragraph') return;
            const indent = { ...(block.indent ?? {}), left: (block.indent?.left ?? 0) + 720 };
            const nextBody = [...present.body];
            nextBody[selected] = { ...block, indent };
            commit({ ...present, body: nextBody });
          }}
        >
          Retrait+
        </button>
        <button
          type="button"
          onClick={() => {
            const block = present.body[selected];
            if (block?.type !== 'paragraph') return;
            const nextBody = [...present.body];
            nextBody[selected] = {
              ...block,
              spacing: { ...(block.spacing ?? {}), line: 480, lineRule: 'auto' },
            };
            commit({ ...present, body: nextBody });
          }}
        >
          Interligne
        </button>
        <span className="pf-sep" />
        <button type="button" onClick={insertTable}>
          Tableau
        </button>
        <button type="button" onClick={insertLink}>
          Lien
        </button>
        <button type="button" onClick={insertPageBreak}>
          Saut de page
        </button>
        <button type="button" onClick={insertTocBlock}>
          TdM
        </button>
        <button
          type="button"
          onClick={() =>
            commit(
              insertImage(present, {
                at: selected + 1,
                alt: 'Image',
              }),
            )
          }
        >
          Image
        </button>
        <button
          type="button"
          onClick={() => commit(insertShape(present, { at: selected + 1 }))}
        >
          Forme
        </button>
        <button
          type="button"
          onClick={() => commit(insertTextBox(present, { at: selected + 1, text: 'Zone' }))}
        >
          Zone
        </button>
        <button type="button" onClick={() => commit(ensureHeaderFooter(present))}>
          En-tête
        </button>
        <select
          aria-label="Langue correcteur"
          value={spellLocale}
          onChange={(e) => setSpellLocale(e.target.value as SpellLocale)}
        >
          <option value="fr">FR</option>
          <option value="en">EN</option>
          <option value="de">DE</option>
        </select>
        <button type="button" onClick={checkSpelling}>
          Orthographe
        </button>
        <button
          type="button"
          className={showReviews ? 'active' : ''}
          onClick={() => setShowReviews((v) => !v)}
        >
          Révisions
        </button>
        <button
          type="button"
          className={showTools ? 'active' : ''}
          onClick={() => setShowTools((v) => !v)}
        >
          Outils
        </button>
        <span className="pf-sep" />
        <div className="pf-find">
          <label htmlFor={findId}>Rechercher</label>
          <input
            id={findId}
            type="text"
            placeholder="Rechercher"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
          />
          <input
            type="text"
            placeholder="Remplacer"
            value={replaceQuery}
            onChange={(e) => setReplaceQuery(e.target.value)}
          />
          <button type="button" onClick={onFind}>
            Chercher
          </button>
          <button type="button" onClick={onReplaceAll}>
            Remplacer tout
          </button>
          {matchCount > 0 ? <span>{matchCount}</span> : null}
        </div>
      </div>
      <div className="pf-status">
        <span>
          {fileName ?? 'Sans titre'}
          {dirty === true ? ' •' : ''}
          {spellHint !== '' ? ` — ${spellHint}` : ''}
        </span>
        <span className={compatibilitySummary !== undefined ? 'pf-report' : undefined}>
          {compatibilitySummary ?? `Zoom ${String(Math.round(zoom * 100))} %`}
        </span>
      </div>
      <div className="pf-workspace">
        <div className="pf-canvas">
          <div
            key={syncKey}
            className="pf-page"
            ref={pageRef}
            style={padStyle}
            contentEditable
            suppressContentEditableWarning
            spellCheck
            role="textbox"
            aria-multiline="true"
            aria-label="Document"
            onMouseUp={() => {
              const sel = window.getSelection();
              const node = sel?.anchorNode;
              const el =
                node instanceof Element
                  ? node
                  : node?.parentElement !== undefined
                    ? node.parentElement
                    : null;
              const blockEl = el?.closest?.('[data-index]');
              if (blockEl instanceof HTMLElement) {
                const idx = Number.parseInt(blockEl.dataset.index ?? '0', 10);
                if (Number.isFinite(idx) && idx >= 0) setSelected(idx);
              }
            }}
            onBlur={() => {
              const root = pageRef.current;
              if (root === null) return;
              let next = present;
              root
                .querySelectorAll<HTMLElement>('[data-index][data-kind="paragraph"]')
                .forEach((el) => {
                  const idx = Number.parseInt(el.dataset.index ?? '-1', 10);
                  const block = next.body[idx];
                  if (block === undefined || block.type !== 'paragraph') return;
                  const text = el.innerText.replace(/\n$/, '');
                  const base = block.runs[0] ?? { text: '' };
                  const { text: _t, ...fmt } = base;
                  next = setParagraphRuns(next, idx, [{ ...fmt, text }]);
                });
              if (documentPlainText(next) !== documentPlainText(present)) {
                commit(next);
              }
            }}
          >
            {present.sections[0]?.header !== undefined ? (
              <header className="pf-header" contentEditable={false}>
                {present.sections[0].header.blocks
                  .filter((b): b is Paragraph => b.type === 'paragraph')
                  .map((p, i) => (
                    <div key={i}>{p.runs.map((r) => r.field?.result ?? r.text).join('')}</div>
                  ))}
              </header>
            ) : null}
            {renderBlocks(present.body, setSelected, selected)}
            <footer className="pf-footer" contentEditable={false}>
              <div className="pf-pagenum">
                {present.sections[0]?.footer?.blocks
                  .filter((b): b is Paragraph => b.type === 'paragraph')
                  .map((p) => p.runs.map((r) => r.field?.result ?? r.text).join(''))
                  .join(' ') || 'Page 1'}
              </div>
            </footer>
          </div>
        </div>
        {showReviews ? (
          <ReviewsPanel document={present} onChange={commit} selectedBlock={selected} />
        ) : null}
        {showTools ? (
          <ToolsPanel
            document={present}
            onChange={commit}
            selectedBlock={selected}
            compareBaseline={compareBaseline}
            onSetBaseline={setCompareBaseline}
          />
        ) : null}
      </div>
    </div>
  );
}

function selectedParagraphWord(doc: DocumentModel, index: number): string {
  const block = doc.body[index];
  if (block?.type !== 'paragraph') return '';
  const text = block.runs.map((r) => r.text).join('');
  return text.trim().split(/\s+/)[0] ?? '';
}

function renderBlocks(
  blocks: Block[],
  onSelect: (i: number) => void,
  selected: number,
): ReactElement[] {
  return blocks.map((block, index) => {
    if (block.type === 'paragraph') {
      return (
        <ParagraphView
          key={`b-${String(index)}`}
          block={block}
          index={index}
          selected={selected === index}
          onSelect={onSelect}
        />
      );
    }
    if (block.type === 'table') {
      return (
        <table
          key={`b-${String(index)}`}
          data-index={index}
          data-kind="table"
          onClick={() => onSelect(index)}
        >
          <tbody>
            {block.rows.map((row, ri) => (
              <tr key={ri}>
                {row.cells.map((cell, ci) => (
                  <td key={ci}>
                    {cell.blocks
                      .filter((b): b is Paragraph => b.type === 'paragraph')
                      .map((p, pi) => (
                        <div key={pi}>{p.runs.map((r) => r.text).join('')}</div>
                      ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    }
    if (block.type === 'pageBreak') {
      return <hr key={`b-${String(index)}`} className="pf-pagebreak" data-index={index} />;
    }
    if (block.type === 'toc') {
      return (
        <nav key={`b-${String(index)}`} data-index={index} data-kind="toc">
          <strong>Table des matières</strong>
          <ul>
            {(block.entries ?? []).map((e, i) => (
              <li key={i} style={{ marginLeft: `${String((e.level - 1) * 1.2)}rem` }}>
                {e.text}
                {e.page !== undefined ? ` …… ${String(e.page)}` : ''}
              </li>
            ))}
          </ul>
        </nav>
      );
    }
    if (block.type === 'equation') {
      return (
        <div key={`b-${String(index)}`} data-index={index} data-kind="equation" className="pf-equation">
          {block.linear}
        </div>
      );
    }
    if (block.type === 'chart') {
      return (
        <div key={`b-${String(index)}`} data-index={index} data-kind="chart" className="pf-chart">
          <strong>{block.title ?? block.chartType}</strong>
          <ul>
            {block.categories.map((c, i) => (
              <li key={i}>
                {c}: {block.series.map((s) => `${s.name}=${String(s.values[i] ?? 0)}`).join(', ')}
              </li>
            ))}
          </ul>
        </div>
      );
    }
    if (block.type === 'formField') {
      return (
        <div key={`b-${String(index)}`} data-index={index} data-kind="form" className="pf-form">
          [{block.kind}:{block.name}={String(block.value ?? '')}]
        </div>
      );
    }
    if (block.type === 'crossRef') {
      return (
        <span key={`b-${String(index)}`} data-index={index} data-kind="xref">
          {block.result ?? block.target}
        </span>
      );
    }
    if (block.type === 'image') {
      return (
        <figure
          key={`b-${String(index)}`}
          data-index={index}
          data-kind="image"
          className={`pf-wrap-${block.geometry?.wrap ?? 'inline'}`}
        >
          <figcaption>
            Image · {block.alt ?? block.mediaId} · {block.geometry?.wrap ?? 'inline'}
          </figcaption>
        </figure>
      );
    }
    if (block.type === 'shape') {
      return (
        <div
          key={`b-${String(index)}`}
          data-index={index}
          data-kind="shape"
          className={`pf-shape pf-wrap-${block.geometry.wrap}`}
          style={{
            width: `${String((block.geometry.widthEmu / 9525) | 0)}px`,
            height: `${String((block.geometry.heightEmu / 9525) | 0)}px`,
            background: block.fill !== undefined ? `#${block.fill}` : undefined,
            border:
              block.stroke !== undefined ? `1px solid #${block.stroke}` : '1px solid #1a1f24',
            borderRadius: block.shapeType === 'ellipse' ? '50%' : undefined,
          }}
        />
      );
    }
    if (block.type === 'textBox') {
      return (
        <aside
          key={`b-${String(index)}`}
          data-index={index}
          data-kind="textbox"
          className={`pf-textbox pf-wrap-${block.geometry.wrap}`}
        >
          {block.blocks
            .filter((b): b is Paragraph => b.type === 'paragraph')
            .map((p, i) => (
              <p key={i}>{p.runs.map((r) => r.text).join('')}</p>
            ))}
        </aside>
      );
    }
    return <div key={`b-${String(index)}`} />;
  });
}

function ParagraphView(props: {
  block: Paragraph;
  index: number;
  selected: boolean;
  onSelect: (i: number) => void;
}): ReactElement {
  const { block, index, selected, onSelect } = props;
  const tag =
    block.styleId === 'Heading1'
      ? 'h1'
      : block.styleId === 'Heading2'
        ? 'h2'
        : block.styleId === 'Heading3'
          ? 'h3'
          : 'p';
  const style: CSSProperties = {
    textAlign: block.align,
    marginLeft: block.indent?.left !== undefined ? block.indent.left / 20 : undefined,
    lineHeight:
      block.spacing?.line !== undefined && block.spacing.lineRule === 'auto'
        ? block.spacing.line / 240
        : undefined,
    listStyle:
      block.list?.type === 'bullet' ? 'disc' : block.list?.type === 'number' ? 'decimal' : undefined,
    display: block.list !== undefined ? 'list-item' : undefined,
    marginInlineStart: block.list !== undefined ? '1.5em' : undefined,
    outline: selected ? '1px solid color-mix(in srgb, #0b6e4f 35%, transparent)' : undefined,
  };
  const children = block.runs.map((run, ri) => {
    const runStyle: CSSProperties = {
      fontWeight: run.bold === true ? 700 : undefined,
      fontStyle: run.italic === true ? 'italic' : undefined,
      textDecoration: run.underline === true ? 'underline' : undefined,
      fontFamily: run.font,
      fontSize: run.sizePt !== undefined ? `${String(run.sizePt)}pt` : undefined,
      color: run.color !== undefined ? `#${run.color}` : undefined,
    };
    if (run.link !== undefined) {
      return createElement(
        'a',
        {
          key: ri,
          href: run.link,
          style: runStyle,
          onClick: (e: ReactMouseEvent) => e.preventDefault(),
        },
        run.text,
      );
    }
    return createElement('span', { key: ri, style: runStyle }, run.text);
  });
  return createElement(
    tag,
    {
      'data-block': true,
      'data-index': index,
      'data-kind': 'paragraph',
      'data-style': block.styleId ?? 'Normal',
      style,
      onMouseDown: () => onSelect(index),
    },
    children,
  );
}

/** Convenience empty document for the shell. */
export function newDocument(title?: string): DocumentModel {
  return createEmptyDocument(title);
}
