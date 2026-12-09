/**
 * Interactive horizontal ruler graduated in centimeters aligned with the page.
 *
 * Supports:
 * - Dragging left and right page margin handles
 * - Dragging active paragraph first-line indent and left indent markers
 * - Clicking the printable ruler track to add custom tab stops (and clicking a tab marker to remove it)
 */

import type { PageSetup, TabStop } from '@pageforge/model';
import {
  useRef,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from 'react';

const TWIPS_PER_CM = 567;
const TWIPS_PER_PX = 15;

export interface RulerProps {
  pageSetup: PageSetup;
  indentLeftTwips: number;
  indentFirstLineTwips: number;
  tabs: readonly TabStop[];
  zoom: number;
  onChangeMargins: (patch: { left?: number; right?: number }) => void;
  onChangeIndent: (patch: { left?: number; firstLine?: number }) => void;
  onChangeTabs: (nextTabs: TabStop[]) => void;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function snapTwips(twips: number): number {
  const step = Math.round(TWIPS_PER_CM / 4); // 0.25 cm
  return Math.round(twips / step) * step;
}

export function Ruler(props: RulerProps): ReactElement {
  const {
    pageSetup,
    indentLeftTwips,
    indentFirstLineTwips,
    tabs,
    zoom,
    onChangeMargins,
    onChangeIndent,
    onChangeTabs,
  } = props;

  const trackRef = useRef<HTMLDivElement>(null);
  const pageWidthPx = Math.round(pageSetup.widthTwips / TWIPS_PER_PX);
  const totalCm = Math.floor(pageSetup.widthTwips / TWIPS_PER_CM);
  const leftMarginPx = pageSetup.margins.left / TWIPS_PER_PX;
  const rightMarginPx = pageSetup.margins.right / TWIPS_PER_PX;
  const contentStartPx = leftMarginPx;
  const contentEndPx = Math.max(contentStartPx + 80, pageWidthPx - rightMarginPx);

  const indentLeftPx = contentStartPx + indentLeftTwips / TWIPS_PER_PX;
  const firstLinePx = contentStartPx + (indentLeftTwips + indentFirstLineTwips) / TWIPS_PER_PX;

  const startDrag = (
    e: ReactPointerEvent<HTMLElement>,
    onMoveTwips: (deltaTwips: number) => void,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    let lastDelta = 0;
    const onMove = (ev: PointerEvent) => {
      const dxPx = (ev.clientX - startX) / Math.max(0.5, zoom);
      lastDelta = snapTwips(dxPx * TWIPS_PER_PX);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (lastDelta !== 0) onMoveTwips(lastDelta);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleTrackClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    const el = trackRef.current;
    if (el === null) return;
    if ((e.target as Element).closest('button') !== null) return;
    const rect = el.getBoundingClientRect();
    const relPx = (e.clientX - rect.left) / Math.max(0.5, zoom);
    if (relPx <= contentStartPx + 8 || relPx >= contentEndPx - 8) return;
    const posTwips = snapTwips((relPx - contentStartPx) * TWIPS_PER_PX);
    if (posTwips <= 0) return;
    const existingIdx = tabs.findIndex((t) => Math.abs(t.posTwips - posTwips) < 120);
    if (existingIdx >= 0) {
      onChangeTabs(tabs.filter((_, idx) => idx !== existingIdx));
      return;
    }
    const next: TabStop[] = [...tabs, { posTwips, align: 'left' as const }].sort(
      (a, b) => a.posTwips - b.posTwips,
    );
    onChangeTabs(next);
  };

  const ticks: Array<{ cm: number; xPx: number }> = [];
  for (let cm = 1; cm <= totalCm; cm += 1) {
    ticks.push({ cm, xPx: (cm * TWIPS_PER_CM) / TWIPS_PER_PX });
  }

  return (
    <div
      className="pf-ruler-wrap"
      style={{ width: `min(${String(pageWidthPx)}px, 100%)` }}
      aria-label="Règle graduée horizontale"
    >
      <div
        ref={trackRef}
        className="pf-ruler"
        role="region"
        aria-label="Graduations en centimètres — cliquer pour ajouter un taquet de tabulation"
        style={{ width: `${String(pageWidthPx)}px`, transform: `scaleX(${String(zoom)})` }}
        onClick={handleTrackClick}
      >
        <div className="pf-ruler-margin pf-ruler-margin-left" style={{ width: `${String(leftMarginPx)}px` }} />
        <div
          className="pf-ruler-margin pf-ruler-margin-right"
          style={{ width: `${String(rightMarginPx)}px` }}
        />

        {ticks.map((t) => (
          <div
            key={t.cm}
            className="pf-ruler-tick"
            style={{ left: `${String(t.xPx)}px` }}
            aria-hidden="true"
          >
            <span>{String(t.cm)}</span>
          </div>
        ))}

        {tabs.map((tab, idx) => {
          const xPx = contentStartPx + tab.posTwips / TWIPS_PER_PX;
          return (
            <button
              key={`${String(tab.posTwips)}-${String(idx)}`}
              type="button"
              className="pf-ruler-tab"
              style={{ left: `${String(xPx)}px` }}
              title={`Taquet à ${(tab.posTwips / TWIPS_PER_CM).toFixed(2)} cm (cliquer pour retirer)`}
              aria-label={`Retirer le taquet à ${(tab.posTwips / TWIPS_PER_CM).toFixed(1)} cm`}
              onClick={(e) => {
                e.stopPropagation();
                onChangeTabs(tabs.filter((_, i) => i !== idx));
              }}
            >
              ∟
            </button>
          );
        })}

        <button
          type="button"
          className="pf-ruler-handle pf-ruler-margin-handle"
          style={{ left: `${String(leftMarginPx)}px` }}
          title={`Marge gauche (${(pageSetup.margins.left / TWIPS_PER_CM).toFixed(2)} cm)`}
          aria-label="Ajuster la marge gauche"
          onPointerDown={(e) =>
            startDrag(e, (delta) =>
              onChangeMargins({
                left: clamp(pageSetup.margins.left + delta, 360, pageSetup.widthTwips / 2 - 720),
              }),
            )
          }
        />

        <button
          type="button"
          className="pf-ruler-handle pf-ruler-margin-handle"
          style={{ left: `${String(contentEndPx)}px` }}
          title={`Marge droite (${(pageSetup.margins.right / TWIPS_PER_CM).toFixed(2)} cm)`}
          aria-label="Ajuster la marge droite"
          onPointerDown={(e) =>
            startDrag(e, (delta) =>
              onChangeMargins({
                right: clamp(pageSetup.margins.right - delta, 360, pageSetup.widthTwips / 2 - 720),
              }),
            )
          }
        />

        <button
          type="button"
          className="pf-ruler-handle pf-ruler-firstline"
          style={{ left: `${String(clamp(firstLinePx, 8, pageWidthPx - 8))}px` }}
          title={`Retrait 1re ligne (${(indentFirstLineTwips / TWIPS_PER_CM).toFixed(2)} cm)`}
          aria-label="Retrait de première ligne"
          onPointerDown={(e) =>
            startDrag(e, (delta) =>
              onChangeIndent({
                firstLine: clamp(indentFirstLineTwips + delta, -1440, 4320),
              }),
            )
          }
        >
          ▾
        </button>

        <button
          type="button"
          className="pf-ruler-handle pf-ruler-indent"
          style={{ left: `${String(clamp(indentLeftPx, 8, pageWidthPx - 8))}px` }}
          title={`Retrait gauche (${(indentLeftTwips / TWIPS_PER_CM).toFixed(2)} cm)`}
          aria-label="Retrait gauche du paragraphe"
          onPointerDown={(e) =>
            startDrag(e, (delta) =>
              onChangeIndent({
                left: clamp(indentLeftTwips + delta, 0, 5760),
              }),
            )
          }
        >
          ▴
        </button>
      </div>
    </div>
  );
}
