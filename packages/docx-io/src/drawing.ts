/**
 * DrawingML writers for images, shapes, text boxes, and charts.
 */

import {
  defaultImageGeometry,
  type ChartBlock,
  type DrawingGeometry,
  type ImageBlock,
  type Paragraph,
  type ShapeBlock,
  type TextBoxBlock,
  type WrapMode,
} from '@pageforge/model';

import { escapeXml } from './xml.js';

const DEFAULT_WRAP_POLYGON =
  `<wp:wrapPolygon edited="0"><wp:start x="0" y="0"/>` +
  `<wp:lineTo x="0" y="21600"/><wp:lineTo x="21600" y="21600"/>` +
  `<wp:lineTo x="21600" y="0"/><wp:lineTo x="0" y="0"/></wp:wrapPolygon>`;

function wrapElement(wrap: WrapMode, dist: DrawingGeometry['distEmu']): string {
  const t = String(dist?.top ?? 0);
  const r = String(dist?.right ?? 0);
  const b = String(dist?.bottom ?? 0);
  const l = String(dist?.left ?? 0);
  const distAttrs = `distT="${t}" distB="${b}" distL="${l}" distR="${r}"`;
  switch (wrap) {
    case 'inline':
      return '';
    case 'square':
      return `<wp:wrapSquare wrapText="bothSides" ${distAttrs}/>`;
    case 'tight':
      return `<wp:wrapTight wrapText="bothSides" ${distAttrs}>${DEFAULT_WRAP_POLYGON}</wp:wrapTight>`;
    case 'through':
      return `<wp:wrapThrough wrapText="bothSides" ${distAttrs}>${DEFAULT_WRAP_POLYGON}</wp:wrapThrough>`;
    case 'topAndBottom':
      return `<wp:wrapTopAndBottom ${distAttrs}/>`;
    case 'behind':
    case 'inFront':
      return `<wp:wrapNone/>`;
  }
}

function extent(geo: DrawingGeometry): string {
  return `<wp:extent cx="${String(geo.widthEmu)}" cy="${String(geo.heightEmu)}"/>`;
}

function docPr(geo: DrawingGeometry, id: number): string {
  const name = escapeXml(geo.name ?? `Drawing ${String(id)}`);
  const descr = escapeXml(geo.description ?? '');
  return `<wp:docPr id="${String(id)}" name="${name}" descr="${descr}"/>`;
}

function positionH(geo: DrawingGeometry): string {
  const pos = geo.position;
  const rel = pos?.relativeFromH ?? 'column';
  const x = String(pos?.xEmu ?? 0);
  return `<wp:positionH relativeFrom="${rel}"><wp:posOffset>${x}</wp:posOffset></wp:positionH>`;
}

function positionV(geo: DrawingGeometry): string {
  const pos = geo.position;
  const rel = pos?.relativeFromV ?? 'paragraph';
  const y = String(pos?.yEmu ?? 0);
  return `<wp:positionV relativeFrom="${rel}"><wp:posOffset>${y}</wp:posOffset></wp:positionV>`;
}

function anchorOrInline(
  geo: DrawingGeometry,
  id: number,
  graphic: string,
): string {
  const behind = geo.wrap === 'behind' ? '1' : '0';
  if (geo.wrap === 'inline') {
    return (
      `<wp:inline distT="0" distB="0" distL="0" distR="0">` +
      `${extent(geo)}${docPr(geo, id)}<wp:cNvGraphicFramePr/>${graphic}</wp:inline>`
    );
  }
  return (
    `<wp:anchor distT="${String(geo.distEmu?.top ?? 0)}" distB="${String(geo.distEmu?.bottom ?? 0)}" ` +
    `distL="${String(geo.distEmu?.left ?? 0)}" distR="${String(geo.distEmu?.right ?? 0)}" ` +
    `simplePos="0" relativeHeight="251658240" behindDoc="${behind}" locked="0" layoutInCell="1" allowOverlap="1">` +
    `<wp:simplePos x="0" y="0"/>${positionH(geo)}${positionV(geo)}${extent(geo)}` +
    `<wp:effectExtent l="0" t="0" r="0" b="0"/>${wrapElement(geo.wrap, geo.distEmu)}` +
    `${docPr(geo, id)}<wp:cNvGraphicFramePr/>${graphic}</wp:anchor>`
  );
}

/** Converts a 0-based spreadsheet column index (0=A, 1=B, …, 26=AA) to Excel letters. */
function excelColName(zeroBased: number): string {
  let n = zeroBased + 1;
  let col = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    col = String.fromCharCode(65 + rem) + col;
    n = Math.floor((n - 1) / 26);
  }
  return col;
}

/** DrawingML host for an embedded chart (c:chart relationship). */
export function chartDrawingXml(block: ChartBlock, chartRid: string, id: number): string {
  const geo = defaultImageGeometry(480, 320);
  const title = escapeXml(block.title ?? block.chartType);
  const graphic =
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
    `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">` +
    `<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
    `r:id="${escapeXml(chartRid)}"/></a:graphicData></a:graphic>`;
  return (
    `<w:drawing xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
    `xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart">` +
    `${anchorOrInline({ ...geo, name: title }, id, graphic)}</w:drawing>`
  );
}

/** Chart part with categories + series when created from the UI (no imported OOXML). */
export function minimalChartPartXml(
  title?: string,
  categories: string[] = [],
  series: Array<{ name: string; values: number[] }> = [],
  chartType: ChartBlock['chartType'] = 'bar',
): string {
  const t = escapeXml(title ?? 'Chart');
  const cats =
    categories.length > 0
      ? categories
      : series[0]?.values.map((_, i) => `C${String(i + 1)}`) ?? ['A', 'B'];
  const seriesList =
    series.length > 0 ? series : [{ name: 'Série 1', values: cats.map(() => 1) }];

  const catStrCache =
    `<c:strCache><c:ptCount val="${String(cats.length)}"/>` +
    cats
      .map((c, i) => `<c:pt idx="${String(i)}"><c:v>${escapeXml(c)}</c:v></c:pt>`)
      .join('') +
    `</c:strCache>`;

  const seriesXml = seriesList
    .map((s, si) => {
      const vals = cats.map((_, i) => s.values[i] ?? 0);
      const col = excelColName(si + 1);
      const valCache =
        `<c:numCache><c:ptCount val="${String(vals.length)}"/>` +
        vals
          .map((v, i) => `<c:pt idx="${String(i)}"><c:v>${String(v)}</c:v></c:pt>`)
          .join('') +
        `</c:numCache>`;
      return (
        `<c:ser>` +
        `<c:idx val="${String(si)}"/><c:order val="${String(si)}"/>` +
        `<c:tx><c:v>${escapeXml(s.name)}</c:v></c:tx>` +
        `<c:cat><c:strRef><c:f>Sheet1!$A$1:$A$${String(cats.length)}</c:f>${catStrCache}</c:strRef></c:cat>` +
        `<c:val><c:numRef><c:f>Sheet1!$${col}$1:$${col}$${String(vals.length)}</c:f>${valCache}</c:numRef></c:val>` +
        `</c:ser>`
      );
    })
    .join('');

  const chartTag =
    chartType === 'line'
      ? 'lineChart'
      : chartType === 'pie'
        ? 'pieChart'
        : chartType === 'area'
          ? 'areaChart'
          : 'barChart';
  const grouping =
    chartTag === 'barChart'
      ? '<c:barDir val="col"/><c:grouping val="clustered"/>'
      : chartTag === 'pieChart'
        ? ''
        : '<c:grouping val="standard"/>';
  const isPie = chartTag === 'pieChart';
  const axIds = isPie ? '' : '<c:axId val="1"/><c:axId val="2"/>';
  const axes = isPie
    ? ''
    : `<c:catAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling>` +
      `<c:delete val="0"/><c:axPos val="b"/><c:crossAx val="2"/></c:catAx>` +
      `<c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/></c:scaling>` +
      `<c:delete val="0"/><c:axPos val="l"/><c:crossAx val="1"/></c:valAx>`;

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" ` +
    `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/>` +
    `<a:p><a:r><a:t>${t}</a:t></a:r></a:p></c:rich></c:tx></c:title>` +
    `<c:plotArea><c:layout/>` +
    `<c:${chartTag}>${grouping}${seriesXml}${axIds}</c:${chartTag}>` +
    `${axes}` +
    `</c:plotArea></c:chart></c:chartSpace>`
  );
}

/** DrawingML for an image blip. */
export function imageDrawingXml(block: ImageBlock, rid: string, id: number): string {
  const geo = block.geometry ?? defaultImageGeometry(block.widthPx ?? 320, block.heightPx ?? 240);
  const graphic =
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
    `<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:nvPicPr><pic:cNvPr id="${String(id)}" name="${escapeXml(geo.name ?? block.mediaId)}"/>` +
    `<pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${escapeXml(rid)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/>` +
    `<a:ext cx="${String(geo.widthEmu)}" cy="${String(geo.heightEmu)}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic>`;
  return (
    `<w:drawing xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
    `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `${anchorOrInline(geo, id, graphic)}</w:drawing>`
  );
}

const SHAPE_PRST: Record<ShapeBlock['shapeType'], string> = {
  rect: 'rect',
  ellipse: 'ellipse',
  line: 'line',
  roundRect: 'roundRect',
  triangle: 'triangle',
};

/** DrawingML for a preset shape (wps). */
export function shapeDrawingXml(
  block: ShapeBlock,
  paragraphXml: (p: Paragraph) => string,
  id: number,
): string {
  const geo = block.geometry;
  const prst = SHAPE_PRST[block.shapeType];
  const fill =
    block.fill !== undefined
      ? `<a:solidFill><a:srgbClr val="${escapeXml(block.fill)}"/></a:solidFill>`
      : `<a:noFill/>`;
  const stroke =
    block.stroke !== undefined
      ? `<a:ln w="${String(Math.round((block.strokeWidthPt ?? 1) * 12700))}">` +
        `<a:solidFill><a:srgbClr val="${escapeXml(block.stroke)}"/></a:solidFill></a:ln>`
      : '';
  const textBody =
    block.text !== undefined && block.text.length > 0
      ? `<wps:txbx><w:txbxContent>${block.text.map(paragraphXml).join('')}</w:txbxContent></wps:txbx>`
      : '';
  const graphic =
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
    `<a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">` +
    `<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">` +
    `<wps:cNvSpPr/><wps:spPr>` +
    `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${String(geo.widthEmu)}" cy="${String(geo.heightEmu)}"/></a:xfrm>` +
    `<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${fill}${stroke}</wps:spPr>${textBody}` +
    `<wps:bodyPr/></wps:wsp></a:graphicData></a:graphic>`;
  return (
    `<w:drawing xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
    `${anchorOrInline(geo, id, graphic)}</w:drawing>`
  );
}

/** DrawingML for a text box. */
export function textBoxDrawingXml(
  block: TextBoxBlock,
  blocksXml: string,
  id: number,
): string {
  const geo = block.geometry;
  const fill =
    block.fill !== undefined
      ? `<a:solidFill><a:srgbClr val="${escapeXml(block.fill)}"/></a:solidFill>`
      : `<a:noFill/>`;
  const stroke =
    block.stroke !== undefined
      ? `<a:ln><a:solidFill><a:srgbClr val="${escapeXml(block.stroke)}"/></a:solidFill></a:ln>`
      : '';
  const graphic =
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
    `<a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">` +
    `<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">` +
    `<wps:cNvSpPr txBox="1"/><wps:spPr>` +
    `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${String(geo.widthEmu)}" cy="${String(geo.heightEmu)}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill}${stroke}</wps:spPr>` +
    `<wps:txbx><w:txbxContent>${blocksXml}</w:txbxContent></wps:txbx>` +
    `<wps:bodyPr/></wps:wsp></a:graphicData></a:graphic>`;
  return (
    `<w:drawing xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
    `${anchorOrInline(geo, id, graphic)}</w:drawing>`
  );
}
