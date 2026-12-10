/**
 * True WYSIWYG multi-page sheet preview driven by `paginateDocument`.
 *
 * Renders distinct physical A4 / Letter / Portrait / Landscape sheets with
 * per-page headers & footers (honoring `titlePage` and `differentOddEven`),
 * live `PAGE` / `NUMPAGES` numbering, per-page footnotes, and watermarks.
 * Clicking any block switches straight back to live ProseMirror editing at that block.
 */

import {
  computeHeadingNumbers,
  emuToPx,
  linearToOmml,
  ommlToMathMl,
  paginateDocument,
  type Block,
  type DocumentModel,
  type MediaItem,
  type Paragraph,
} from '@pageforge/model';
import { createElement, useMemo, type CSSProperties, type ReactElement } from 'react';

import { ChartView } from './ChartView.js';

export interface MultiPagePreviewProps {
  document: DocumentModel;
  mediaById: Map<string, MediaItem>;
  zoom: number;
  onJumpToBlock: (blockIndex: number) => void;
}

const TWIPS_PER_PX = 15;

function normalizeHex(raw: string | undefined, fallback = '181D22'): string {
  if (raw === undefined) return fallback;
  const cleaned = raw.replace(/^#/, '');
  return /^[0-9a-fA-F]{6}$/.test(cleaned) ? cleaned.toUpperCase() : fallback;
}

function renderPreviewBlock(
  block: Block,
  blockIndex: number,
  mediaById: Map<string, MediaItem>,
  onJumpToBlock: (idx: number) => void,
  headingNumber?: string,
): ReactElement {
  if (block.type === 'paragraph') {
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
      marginLeft:
        block.indent?.left !== undefined ? `${String(block.indent.left / 20)}pt` : undefined,
      textIndent:
        block.indent?.firstLine !== undefined ? `${String(block.indent.firstLine / 20)}pt` : undefined,
      listStyle:
        block.list?.type === 'bullet'
          ? 'disc'
          : block.list?.type === 'number'
            ? 'decimal'
            : undefined,
      display: block.list !== undefined ? 'list-item' : undefined,
      marginInlineStart:
        block.list !== undefined ? `${String(1.5 + block.list.level * 1.4)}em` : undefined,
    };
    return createElement(
      tag,
      {
        key: blockIndex,
        'data-block': 'true',
        'data-style': block.styleId ?? 'Normal',
        'data-preview-block': blockIndex,
        style,
        onClick: () => onJumpToBlock(blockIndex),
      },
      [
        ...(headingNumber !== undefined
          ? [
              <span key="hnum" className="pf-heading-num">
                {`${headingNumber} `}
              </span>,
            ]
          : []),
        ...block.runs.map((run, ri) => {
          if (run.noteRef !== undefined) {
            return (
              <sup key={ri} className="pf-note-ref">
                [{run.noteRef.id}]
              </sup>
            );
          }
          const runStyle: CSSProperties = {
            fontWeight: run.bold === true ? 700 : undefined,
            fontStyle: run.italic === true ? 'italic' : undefined,
            textDecoration:
              run.underline === true && run.strike === true
                ? 'underline line-through'
                : run.underline === true
                  ? 'underline'
                  : run.strike === true
                    ? 'line-through'
                    : undefined,
            fontFamily: run.font,
            fontSize: run.sizePt !== undefined ? `${String(run.sizePt)}pt` : undefined,
            color: run.color !== undefined ? `#${normalizeHex(run.color)}` : undefined,
          };
          return (
            <span key={ri} style={runStyle}>
              {run.text.length > 0 ? run.text : (run.field?.result ?? '')}
            </span>
          );
        }),
      ],
    );
  }
  if (block.type === 'table') {
    const borderCls =
      block.borderStyle !== undefined ? `pf-table-border-${block.borderStyle}` : undefined;
    return (
      <table
        key={blockIndex}
        className={borderCls}
        data-border-style={block.borderStyle}
        onClick={() => onJumpToBlock(blockIndex)}
      >
        <tbody>
          {block.rows.map((row, ri) => (
            <tr key={ri}>
              {row.cells.map((cell, ci) => (
                <td
                  key={ci}
                  colSpan={cell.colSpan}
                  rowSpan={cell.rowSpan}
                  style={{
                    backgroundColor:
                      cell.shading !== undefined
                        ? `#${normalizeHex(cell.shading, 'FFFFFF')}`
                        : undefined,
                  }}
                >
                  {cell.blocks
                    .filter((b): b is Paragraph => b.type === 'paragraph')
                    .map((p, pi) => (
                      <p key={pi}>{p.runs.map((r) => r.text).join('')}</p>
                    ))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (block.type === 'chart') {
    return (
      <div key={blockIndex} className="pf-chart" onClick={() => onJumpToBlock(blockIndex)}>
        <ChartView chart={block} />
      </div>
    );
  }
  if (block.type === 'equation') {
    const omml = block.omml ?? (block.linear !== '' ? linearToOmml(block.linear) : '');
    const mathMl = omml !== '' ? ommlToMathMl(omml, 'block') : '';
    return mathMl !== '' ? (
      <div
        key={blockIndex}
        className="pf-equation"
        onClick={() => onJumpToBlock(blockIndex)}
        dangerouslySetInnerHTML={{ __html: mathMl }}
      />
    ) : (
      <div key={blockIndex} className="pf-equation" onClick={() => onJumpToBlock(blockIndex)}>
        {block.linear}
      </div>
    );
  }
  if (block.type === 'image') {
    const media = mediaById.get(block.mediaId);
    const w = block.widthPx ?? (block.geometry !== undefined ? emuToPx(block.geometry.widthEmu) : 240);
    const h = block.heightPx ?? (block.geometry !== undefined ? emuToPx(block.geometry.heightEmu) : 160);
    return (
      <figure key={blockIndex} onClick={() => onJumpToBlock(blockIndex)}>
        {media !== undefined && media.dataBase64 !== '' ? (
          <img
            src={`data:${media.contentType};base64,${media.dataBase64}`}
            alt={block.alt ?? block.mediaId}
            style={{ maxWidth: '100%', width: `${String(w)}px`, height: `${String(h)}px` }}
          />
        ) : null}
      </figure>
    );
  }
  if (block.type === 'toc') {
    return (
      <nav key={blockIndex} data-kind="toc" onClick={() => onJumpToBlock(blockIndex)}>
        <strong>Table des matières</strong>
        <ul>
          {(block.entries ?? []).map((e, i) => (
            <li key={i} style={{ marginLeft: `${String((e.level - 1) * 1.2)}rem` }}>
              {e.text}
            </li>
          ))}
        </ul>
      </nav>
    );
  }
  return <div key={blockIndex} />;
}

export function MultiPagePreview(props: MultiPagePreviewProps): ReactElement {
  const { document: doc, mediaById, zoom, onJumpToBlock } = props;
  const pages = useMemo(() => paginateDocument(doc), [doc]);
  const headingNums = useMemo(() => computeHeadingNumbers(doc), [doc]);
  const noteById = useMemo(() => new Map(doc.footnotes.map((n) => [n.id, n])), [doc.footnotes]);

  return (
    <div className="pf-multipage-stack" aria-label="Aperçu multi-pages WYSIWYG">
      {pages.map((slice) => {
        const ps = slice.pageSetup;
        const widthPx = Math.round(ps.widthTwips / TWIPS_PER_PX);
        const heightPx = Math.round(ps.heightTwips / TWIPS_PER_PX);
        const watermark =
          ps.watermark?.kind === 'text' && (ps.watermark.text ?? '').trim() !== ''
            ? ps.watermark
            : undefined;
        const colCount = ps.columns?.count ?? 1;
        const sheetStyle: CSSProperties = {
          width: `min(${String(widthPx)}px, 100%)`,
          minHeight: `${String(heightPx)}px`,
          padding: `${String(ps.margins.top / TWIPS_PER_PX)}px ${String(ps.margins.right / TWIPS_PER_PX)}px ${String(ps.margins.bottom / TWIPS_PER_PX)}px ${String(ps.margins.left / TWIPS_PER_PX)}px`,
          transform: zoom !== 1 ? `scale(${String(zoom)})` : undefined,
        };
        const bodyStyle: CSSProperties | undefined =
          colCount > 1
            ? {
                columnCount: colCount,
                columnGap: `${String((ps.columns?.spaceTwips ?? 720) / TWIPS_PER_PX)}px`,
                columnRule: ps.columns?.separator === true ? '1px solid #d5cfc4' : undefined,
              }
            : undefined;

        return (
          <article
            key={slice.pageNumber}
            className="pf-page pf-sheet"
            data-page-number={slice.pageNumber}
            data-orientation={ps.orientation}
            style={sheetStyle}
          >
            <div className="pf-sheet-badge" aria-hidden="true">
              {`Page ${String(slice.pageNumber)} / ${String(slice.totalPages)} · ${ps.orientation === 'landscape' ? 'Paysage' : 'Portrait'}`}
            </div>

            {watermark !== undefined ? (
              <div
                className="pf-watermark"
                aria-hidden="true"
                style={{
                  color: `#${normalizeHex(watermark.color, 'C0C0C0')}`,
                  opacity: watermark.opacity ?? 0.3,
                  transform: `translate(-50%, -50%) rotate(${String(watermark.rotationDeg ?? -45)}deg)`,
                  fontFamily: watermark.font,
                }}
              >
                {watermark.text}
              </div>
            ) : null}

            {slice.headerText !== '' ? (
              <header className="pf-header">{slice.headerText}</header>
            ) : null}

            <div className="pf-sheet-body" style={bodyStyle}>
              {slice.blockIndices.map((bi) => {
                const block = doc.body[bi];
                if (block === undefined) return null;
                return renderPreviewBlock(block, bi, mediaById, onJumpToBlock, headingNums.get(bi));
              })}
            </div>

            {slice.footnoteIds.length > 0 ? (
              <section className="pf-footnotes-area" aria-label="Notes de la page">
                <ol className="pf-footnotes-list">
                  {slice.footnoteIds.map((id, idx) => {
                    const note = noteById.get(id);
                    if (note === undefined) return null;
                    const txt = note.blocks
                      .filter((b): b is Paragraph => b.type === 'paragraph')
                      .map((p) => p.runs.map((r) => r.text).join(''))
                      .join(' ');
                    return (
                      <li key={id}>
                        <span className="pf-footnote-num">{`${String(idx + 1)}.`}</span> {txt}
                      </li>
                    );
                  })}
                </ol>
              </section>
            ) : null}

            <footer className="pf-footer">
              <div className="pf-pagenum">{slice.footerText}</div>
            </footer>
          </article>
        );
      })}
    </div>
  );
}
