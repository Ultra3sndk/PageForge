/**
 * Pure SVG chart renderer for `ChartBlock` (bar, line, area, pie).
 * Zero external charting libraries — 100% CSP-safe, SSR-safe, and print-ready.
 */

import type { ChartBlock } from '@pageforge/model';
import type { ReactElement } from 'react';

const CHART_PALETTE = [
  '#0b6e4f',
  '#c49234',
  '#2d6a9f',
  '#b93838',
  '#6d4c9c',
  '#2a8c82',
] as const;

function colorFor(index: number): string {
  return CHART_PALETTE[index % CHART_PALETTE.length] ?? '#0b6e4f';
}

export interface ChartViewProps {
  chart: ChartBlock;
}

export function ChartView({ chart }: ChartViewProps): ReactElement {
  const title = chart.title ?? chart.chartType;
  const categories = chart.categories.length > 0 ? chart.categories : ['—'];
  const series = chart.series.length > 0 ? chart.series : [{ name: 'Valeur', values: [0] }];

  return (
    <div className="pf-chart-inner" data-chart-type={chart.chartType}>
      <div className="pf-chart-header">
        <strong>
          {title} <span className="pf-chart-kind">({chart.chartType})</span>
        </strong>
      </div>
      {chart.chartType === 'pie' ? (
        <PieChartSvg title={title} categories={categories} values={series[0]?.values ?? []} />
      ) : (
        <CartesianChartSvg
          title={title}
          chartType={chart.chartType}
          categories={categories}
          series={series}
        />
      )}
    </div>
  );
}

function CartesianChartSvg(props: {
  title: string;
  chartType: 'bar' | 'line' | 'area';
  categories: readonly string[];
  series: ReadonlyArray<{ name: string; values: readonly number[] }>;
}): ReactElement {
  const { title, chartType, categories, series } = props;
  const width = 440;
  const height = 210;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const padB = 46;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const allValues = series.flatMap((s) => s.values.filter((v) => Number.isFinite(v)));
  const rawMax = allValues.length > 0 ? Math.max(...allValues, 0) : 1;
  const rawMin = allValues.length > 0 ? Math.min(...allValues, 0) : 0;
  const maxVal = rawMax === rawMin ? rawMax + 1 : rawMax;
  const minVal = Math.min(0, rawMin);
  const span = Math.max(1e-6, maxVal - minVal);
  const yOf = (val: number): number => padT + plotH - ((val - minVal) / span) * plotH;
  const zeroY = yOf(0);
  const catCount = Math.max(1, categories.length);
  const slotW = plotW / catCount;

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
    const value = minVal + span * ratio;
    return { value, y: yOf(value) };
  });

  return (
    <svg
      className="pf-chart-svg"
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      role="img"
      aria-label={`Graphique ${title}`}
    >
      <title>{title}</title>
      {ticks.map((t, idx) => (
        <g key={idx}>
          <line
            x1={padL}
            y1={t.y}
            x2={width - padR}
            y2={t.y}
            stroke="#e4dfd5"
            strokeWidth="1"
          />
          <text
            x={padL - 6}
            y={t.y + 3}
            textAnchor="end"
            fontSize="10"
            fill="#5a636d"
          >
            {Number.isInteger(t.value) ? String(t.value) : t.value.toFixed(1)}
          </text>
        </g>
      ))}
      <line x1={padL} y1={padT} x2={padL} y2={padT + plotH} stroke="#c9c1b2" strokeWidth="1" />
      <line x1={padL} y1={zeroY} x2={width - padR} y2={zeroY} stroke="#9fa7b0" strokeWidth="1" />

      {chartType === 'bar'
        ? categories.map((_, ci) => {
            const barGroupW = slotW * 0.72;
            const barW = Math.max(4, barGroupW / Math.max(1, series.length) - 2);
            const startX = padL + ci * slotW + (slotW - barGroupW) / 2;
            return (
              <g key={ci}>
                {series.map((s, si) => {
                  const val = s.values[ci] ?? 0;
                  const yVal = yOf(val);
                  const rectY = Math.min(yVal, zeroY);
                  const rectH = Math.max(1, Math.abs(zeroY - yVal));
                  const rectX = startX + si * (barW + 2);
                  return (
                    <rect
                      key={si}
                      x={rectX}
                      y={rectY}
                      width={barW}
                      height={rectH}
                      rx="2"
                      fill={colorFor(si)}
                    >
                      <title>{`${s.name} (${categories[ci] ?? ''}): ${String(val)}`}</title>
                    </rect>
                  );
                })}
              </g>
            );
          })
        : series.map((s, si) => {
            const pts = categories.map((_, ci) => {
              const x = padL + ci * slotW + slotW / 2;
              const y = yOf(s.values[ci] ?? 0);
              return { x, y, val: s.values[ci] ?? 0 };
            });
            const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
            const color = colorFor(si);
            const firstX = pts[0]?.x ?? padL;
            const lastX = pts[pts.length - 1]?.x ?? padL;
            const areaPoints = `${firstX.toFixed(1)},${zeroY.toFixed(1)} ${poly} ${lastX.toFixed(1)},${zeroY.toFixed(1)}`;
            return (
              <g key={si}>
                {chartType === 'area' ? (
                  <polygon points={areaPoints} fill={color} fillOpacity="0.18" />
                ) : null}
                <polyline
                  points={poly}
                  fill="none"
                  stroke={color}
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {pts.map((p, pi) => (
                  <circle key={pi} cx={p.x} cy={p.y} r="3.5" fill={color}>
                    <title>{`${s.name} (${categories[pi] ?? ''}): ${String(p.val)}`}</title>
                  </circle>
                ))}
              </g>
            );
          })}

      {categories.map((cat, ci) => (
        <text
          key={ci}
          x={padL + ci * slotW + slotW / 2}
          y={padT + plotH + 15}
          textAnchor="middle"
          fontSize="10.5"
          fill="#181d22"
        >
          {cat.length > 14 ? `${cat.slice(0, 13)}…` : cat}
        </text>
      ))}

      <g transform={`translate(${String(padL)}, ${String(height - 14)})`}>
        {series.map((s, si) => (
          <g key={si} transform={`translate(${String(si * 96)}, 0)`}>
            <rect x="0" y="-8" width="9" height="9" rx="2" fill={colorFor(si)} />
            <text x="13" y="0" fontSize="10" fill="#5a636d">
              {s.name.length > 12 ? `${s.name.slice(0, 11)}…` : s.name}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}

function PieChartSvg(props: {
  title: string;
  categories: readonly string[];
  values: readonly number[];
}): ReactElement {
  const { title, categories, values } = props;
  const width = 440;
  const height = 200;
  const cx = 115;
  const cy = 100;
  const radius = 76;

  const positive = categories.map((cat, i) => ({
    label: cat,
    value: Math.max(0, values[i] ?? 0),
    color: colorFor(i),
  }));
  const total = positive.reduce((sum, item) => sum + item.value, 0);

  let angle = -Math.PI / 2;
  const slices = positive.map((item) => {
    const ratio = total > 0 ? item.value / total : 1 / Math.max(1, positive.length);
    const sweep = ratio * Math.PI * 2;
    const start = angle;
    const end = angle + sweep;
    angle = end;
    return { ...item, ratio, start, end };
  });

  return (
    <svg
      className="pf-chart-svg"
      viewBox={`0 0 ${String(width)} ${String(height)}`}
      role="img"
      aria-label={`Graphique circulaire ${title}`}
    >
      <title>{title}</title>
      {slices.length === 1 ? (
        <circle cx={cx} cy={cy} r={radius} fill={slices[0]!.color} />
      ) : (
        slices.map((slice, idx) => {
          if (slice.ratio <= 0) return null;
          if (slice.ratio >= 0.9999) {
            return <circle key={idx} cx={cx} cy={cy} r={radius} fill={slice.color} />;
          }
          const x1 = cx + radius * Math.cos(slice.start);
          const y1 = cy + radius * Math.sin(slice.start);
          const x2 = cx + radius * Math.cos(slice.end);
          const y2 = cy + radius * Math.sin(slice.end);
          const largeArc = slice.end - slice.start > Math.PI ? 1 : 0;
          const d = `M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${String(radius)} ${String(radius)} 0 ${String(largeArc)} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`;
          return (
            <path key={idx} d={d} fill={slice.color} stroke="#ffffff" strokeWidth="1.5">
              <title>{`${slice.label}: ${String(slice.value)} (${String(Math.round(slice.ratio * 100))} %)`}</title>
            </path>
          );
        })
      )}

      <g transform="translate(220, 28)">
        {slices.slice(0, 8).map((slice, idx) => (
          <g key={idx} transform={`translate(0, ${String(idx * 20)})`}>
            <rect x="0" y="-9" width="10" height="10" rx="2" fill={slice.color} />
            <text x="16" y="0" fontSize="11" fill="#181d22">
              {`${slice.label} — ${String(slice.value)} (${String(Math.round(slice.ratio * 100))} %)`}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}
