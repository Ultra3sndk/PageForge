"""OOXML counters matching pageforge-audit/cmp.py — used by equality tests."""

from __future__ import annotations

import json
import re
import sys
import zipfile

from docx import Document


def count(pat: str, data: str) -> int:
    return len(re.findall(pat, data))


def stats(path: str) -> dict:
    s: dict = {}
    try:
        d = Document(path)
        s["open"] = "ok"
        s["paras"] = len(d.paragraphs)
        s["text"] = sum(len(x.text) for x in d.paragraphs)
        s["styles_used"] = len(
            {(x.style.name if x.style is not None else "?") for x in d.paragraphs}
        )
        s["tables"] = len(d.tables)
        s["cells"] = sum(len(t._cells) for t in d.tables)
        s["sections"] = len(d.sections)
        s["inline_imgs"] = len(d.inline_shapes)
        s["hdr"] = sum(
            1
            for sec in d.sections
            for h in (sec.header, sec.first_page_header, sec.even_page_header)
            if not h.is_linked_to_previous
            and h.paragraphs
            and any(pp.text.strip() for pp in h.paragraphs)
        )
    except Exception as e:  # noqa: BLE001
        s["open"] = "ERR " + str(e)[:80]

    with zipfile.ZipFile(path) as z:
        x = z.read("word/document.xml").decode("utf8", "ignore")

        def c(pat: str, data: str = x) -> int:
            return count(pat, data)

        s.update(
            bold=c(r'<w:b/>|<w:b\s+w:val="(?:1|true)"'),
            strike=c(r"<w:strike[\s/>]"),
            dstrike=c(r"<w:dstrike"),
            hl=c(r"<w:highlight"),
            numPr=c("<w:numPr>"),
            gridSpan=c("gridSpan"),
            vMerge=c("vMerge"),
            shd=c("<w:shd"),
            nested_tbl=c("<w:tbl>"),
            drawing=c("<w:drawing"),
            wsp=c("<wps:wsp"),
            txbx=c("txbxContent"),
            ins=c("<w:ins "),
            dele=c("<w:del "),
            cref=c("commentReference"),
            fnref=c("footnoteReference"),
            enref=c("endnoteReference"),
            fld=c("fldSimple|instrText"),
            omath=c("<m:oMath"),
            hyper=c("<w:hyperlink"),
            bookmark=c("bookmarkStart"),
            cols=c(r'<w:cols\b[^>]*w:num="[2-9]'),
            pgBorders=c("pgBorders"),
            landscape=c('orient="landscape"'),
            rprch=c("rPrChange"),
            pgnum=c("pgNumType"),
            hdrref=c("headerReference"),
            sup=c("vertAlign"),
            caps=c("smallCaps"),
            tabs=c(r"<w:tab/>"),
            pagebr=c('w:type="page"'),
            ffdata=c("ffData"),
            merge=c("MERGEFIELD"),
            sdtchk=c("w14:checkbox"),
        )
        n = z.namelist()
        s["comments"] = (
            c("<w:comment ", z.read("word/comments.xml").decode())
            if "word/comments.xml" in n
            else 0
        )
        s["footnotes"] = (
            max(0, c("<w:footnote ", z.read("word/footnotes.xml").decode()) - 2)
            if "word/footnotes.xml" in n
            else 0
        )
        s["media"] = len([m for m in n if m.startswith("word/media/")])
    return s


if __name__ == "__main__":
    print(json.dumps(stats(sys.argv[1]), ensure_ascii=False))
