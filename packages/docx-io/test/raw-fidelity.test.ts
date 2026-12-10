import { describe, expect, it } from 'vitest';

import { readDocument, validateDocxSchema, writeDocument } from '../src/index.js';
import { readText, unzip, writeText, zip } from '../src/zip.js';

function buildMinimalZip(parts: Record<string, string | Uint8Array>): Uint8Array {
  const entries: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(parts)) {
    if (typeof v === 'string') writeText(entries, k, v);
    else entries[k] = v;
  }
  return zip(entries);
}

const BASE_CONTENT_TYPES =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
  `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
  `<Default Extension="xml" ContentType="application/xml"/>` +
  `<Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>` +
  `<Default Extension="emf" ContentType="image/x-emf"/>` +
  `<Default Extension="bin" ContentType="application/vnd.openxmlformats-officedocument.oleObject"/>` +
  `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
  `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
  `<Override PartName="/word/stylesWithEffects.xml" ContentType="application/vnd.ms-word.stylesWithEffects+xml"/>` +
  `<Override PartName="/word/fontTable.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.fontTable+xml"/>` +
  `<Override PartName="/word/diagrams/data1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.diagramData+xml"/>` +
  `<Override PartName="/word/diagrams/drawing1.xml" ContentType="application/vnd.ms-office.drawingml.diagramDrawing+xml"/>` +
  `<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/>` +
  `</Types>`;

const BASE_ROOT_RELS =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
  `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
  `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/>` +
  `</Relationships>`;

describe('OOXML lossless fidelity round-trip (Word parity)', () => {
  it('preserves exact pBdr, rPr (rStyle/spacing/w/b=0), textWrapping clear break, and U+2028 unless explicitly edited', () => {
    const docXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
      `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<w:body>` +
      `<w:p>` +
      `<w:pPr>` +
      `<w:pBdr><w:top w:val="dashed" w:sz="18" w:space="1" w:color="000000"/><w:left w:val="dashed" w:sz="18" w:space="4" w:color="000000"/><w:bottom w:val="dashed" w:sz="18" w:space="1" w:color="000000"/><w:right w:val="dashed" w:sz="18" w:space="4" w:color="000000"/></w:pBdr>` +
      `<w:autoSpaceDE w:val="0"/><w:adjustRightInd w:val="0"/><w:contextualSpacing/>` +
      `<w:spacing w:before="0" w:beforeAutospacing="0" w:after="200" w:afterAutospacing="0"/>` +
      `</w:pPr>` +
      `<w:r><w:rPr><w:rStyle w:val="Hyperlink"/><w:b w:val="0"/><w:spacing w:val="-2"/><w:w w:val="102"/><w:lang w:val="fr-CH"/></w:rPr>` +
      `<w:t>Ligne1\u2028Ligne2</w:t><w:br w:type="textWrapping" w:clear="all"/></w:r>` +
      `</w:p>` +
      `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>` +
      `</w:body></w:document>`;

    const input = buildMinimalZip({
      '[Content_Types].xml': BASE_CONTENT_TYPES,
      '_rels/.rels': BASE_ROOT_RELS,
      'word/document.xml': docXml,
      'word/styles.xml': `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>`,
      'word/_rels/document.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    });

    const { document: doc } = readDocument(input);
    const { bytes: out } = writeDocument(doc);
    expect(validateDocxSchema(out).ok).toBe(true);

    const outXml = readText(unzip(out), 'word/document.xml') ?? '';
    expect(outXml).toContain('w:val="dashed"');
    expect(outXml).toContain('w:color="000000"');
    expect(outXml).toContain('<w:autoSpaceDE w:val="0"/>');
    expect(outXml).toContain('<w:contextualSpacing/>');
    expect(outXml).toContain('w:beforeAutospacing="0"');
    expect(outXml).toContain('<w:rStyle w:val="Hyperlink"/>');
    expect(outXml).toContain('<w:b w:val="0"/>');
    expect(outXml).toContain('<w:spacing w:val="-2"/>');
    expect(outXml).toContain('<w:w w:val="102"/>');
    expect(outXml).toContain('w:type="textWrapping" w:clear="all"');
    expect(outXml).toContain('Ligne1&#x2028;Ligne2');

    // Editing border & bold in the model overrides ONLY those elements while preserving untouched attributes.
    const para = doc.body[0];
    expect(para?.type).toBe('paragraph');
    if (para?.type === 'paragraph') {
      para.border = 'left-accent';
      const firstRun = para.runs[0];
      if (firstRun !== undefined) firstRun.bold = true;
    }
    const { bytes: editedOut } = writeDocument(doc);
    const editedXml = readText(unzip(editedOut), 'word/document.xml') ?? '';
    expect(editedXml).toContain('w:color="1D4ED8"');
    expect(editedXml).not.toContain('w:val="dashed"');
    expect(editedXml).toContain('<w:autoSpaceDE w:val="0"/>');
    expect(editedXml).toContain('<w:b/>');
    expect(editedXml).toContain('<w:rStyle w:val="Hyperlink"/>');
  });

  it('preserves floating table tblpPr, tcBorders, tcPr/shd themeFill, vAlign, continuous sectPr, and first header without titlePg', () => {
    const docXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
      `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<w:body>` +
      `<w:tbl>` +
      `<w:tblPr>` +
      `<w:tblpPr w:leftFromText="181" w:rightFromText="181" w:vertAnchor="text" w:tblpXSpec="right" w:tblpY="1"/>` +
      `<w:tblW w:w="5000" w:type="pct"/>` +
      `<w:tblCellMar><w:top w:w="60" w:type="dxa"/></w:tblCellMar>` +
      `<w:tblLook w:val="04A0" w:firstRow="1"/>` +
      `</w:tblPr>` +
      `<w:tblGrid><w:gridCol w:w="4000"/></w:tblGrid>` +
      `<w:tr><w:trPr><w:trHeight w:val="400" w:hRule="exact"/><w:jc w:val="center"/></w:trPr>` +
      `<w:tc><w:tcPr><w:tcW w:w="5000" w:type="pct"/>` +
      `<w:tcBorders><w:bottom w:val="double" w:sz="6" w:space="0" w:color="112233"/></w:tcBorders>` +
      `<w:shd w:val="clear" w:color="auto" w:fill="auto" w:themeFill="accent1" w:themeFillTint="33"/>` +
      `<w:vAlign w:val="center"/></w:tcPr>` +
      `<w:p><w:r><w:t>Cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>` +
      `<w:p><w:pPr><w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:headerReference w:type="first" r:id="rId3"/><w:type w:val="continuous"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:pPr><w:r><w:t>Sec1</w:t></w:r></w:p>` +
      `<w:p><w:r><w:t>Sec2</w:t></w:r></w:p>` +
      `<w:sectPr><w:type w:val="continuous"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>` +
      `</w:body></w:document>`;

    const input = buildMinimalZip({
      '[Content_Types].xml': BASE_CONTENT_TYPES,
      '_rels/.rels': BASE_ROOT_RELS,
      'word/document.xml': docXml,
      'word/styles.xml': `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>`,
      'word/header1.xml': `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>DefaultHdr</w:t></w:r></w:p></w:hdr>`,
      'word/header2.xml': `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p/></w:hdr>`,
      'word/_rels/document.xml.rels':
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>` +
        `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header2.xml"/>` +
        `</Relationships>`,
    });

    const { document: doc } = readDocument(input);
    const { bytes: out } = writeDocument(doc);
    expect(validateDocxSchema(out).ok).toBe(true);

    const outXml = readText(unzip(out), 'word/document.xml') ?? '';
    expect(outXml).toContain('<w:tblpPr ');
    expect(outXml).toContain('w:type="pct"');
    expect(outXml).toContain('<w:tblCellMar>');
    expect(outXml).toContain('<w:tblLook ');
    expect(outXml).toContain('w:hRule="exact"');
    expect(outXml).toContain('w:val="double"');
    expect(outXml).toContain('w:themeFill="accent1"');
    expect(outXml).toContain('<w:vAlign w:val="center"/>');
    expect(outXml).toContain('<w:type w:val="continuous"/>');
    expect(outXml).toContain('w:type="first"');
  });

  it('preserves OLE w:object, SmartArt dataModelExt relId remapping, embedded .odttf fonts, stylesWithEffects, while strictly dropping vbaProject', () => {
    const docXml =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ` +
      `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" ` +
      `xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" ` +
      `xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ` +
      `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ` +
      `xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram">` +
      `<w:body>` +
      `<w:p><w:r><w:object><v:shape id="_x0000_i1"><v:imagedata r:id="rId10"/></v:shape><o:OLEObject r:id="rId11"/></w:object></w:r></w:p>` +
      `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="1000000" cy="500000"/><wp:docPr id="1" name="Dgm"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/diagram"><dgm:relIds r:dm="rId20"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>` +
      `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>` +
      `</w:body></w:document>`;

    const diagramData =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<dgm:dataModel xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
      `<dgm:extLst><a:ext uri="u"><dsp:dataModelExt xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram" relId="rId21"/></a:ext></dgm:extLst>` +
      `</dgm:dataModel>`;

    const input = buildMinimalZip({
      '[Content_Types].xml': BASE_CONTENT_TYPES,
      '_rels/.rels': BASE_ROOT_RELS,
      'word/document.xml': docXml,
      'word/styles.xml': `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>`,
      'word/stylesWithEffects.xml': `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>`,
      'word/fontTable.xml': `<w:fonts xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>`,
      'word/_rels/fontTable.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/font" Target="fonts/font1.odttf"/></Relationships>`,
      'word/fonts/font1.odttf': new Uint8Array([1, 2, 3, 4]),
      'word/media/image1.emf': new Uint8Array([5, 6, 7, 8]),
      'word/embeddings/oleObject1.bin': new Uint8Array([9, 10, 11, 12]),
      'word/diagrams/data1.xml': diagramData,
      'word/diagrams/drawing1.xml': `<dsp:drawing xmlns:dsp="http://schemas.microsoft.com/office/drawing/2008/diagram"/>`,
      'docProps/custom.xml': `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"/>`,
      'word/vbaProject.bin': new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]),
      'word/_rels/document.xml.rels':
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        `<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.emf"/>` +
        `<Relationship Id="rId11" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject" Target="embeddings/oleObject1.bin"/>` +
        `<Relationship Id="rId20" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagramData" Target="diagrams/data1.xml"/>` +
        `<Relationship Id="rId21" Type="http://schemas.microsoft.com/office/2007/relationships/diagramDrawing" Target="diagrams/drawing1.xml"/>` +
        `<Relationship Id="rId30" Type="http://schemas.microsoft.com/office/2007/relationships/stylesWithEffects" Target="stylesWithEffects.xml"/>` +
        `<Relationship Id="rId31" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable" Target="fontTable.xml"/>` +
        `</Relationships>`,
    });

    const { document: doc, report } = readDocument(input);
    expect(report.dropped).toContain('macros');

    const { bytes: out } = writeDocument(doc);
    const outEntries = unzip(out);

    // VBA macros MUST remain strictly dropped
    expect(outEntries['word/vbaProject.bin']).toBeUndefined();

    // Preserved fidelity parts
    expect(outEntries['word/fonts/font1.odttf']).toBeDefined();
    expect(outEntries['word/_rels/fontTable.xml.rels']).toBeDefined();
    expect(outEntries['word/stylesWithEffects.xml']).toBeDefined();
    expect(outEntries['word/embeddings/oleObject1.bin']).toBeDefined();
    expect(outEntries['word/diagrams/data1.xml']).toBeDefined();
    expect(outEntries['word/diagrams/drawing1.xml']).toBeDefined();
    expect(outEntries['docProps/custom.xml']).toBeDefined();
    expect(Object.keys(outEntries).some((k) => k.startsWith('word/media/') && k.endsWith('.emf'))).toBe(true);

    // SmartArt dataModelExt relId MUST point to the live diagramDrawing rId in document.xml.rels
    const outRels = readText(outEntries, 'word/_rels/document.xml.rels') ?? '';
    const dgmDrawingMatch = /Id="(rId\d+)"[^>]*Target="diagrams\/drawing1\.xml"/.exec(outRels);
    expect(dgmDrawingMatch?.[1]).toBeDefined();
    const outDataXml = readText(outEntries, 'word/diagrams/data1.xml') ?? '';
    expect(outDataXml).toContain(`relId="${dgmDrawingMatch![1]}"`);
  });
});
