#!/usr/bin/env python3
"""Relecture indépendante d'un .docx via python-docx."""

from __future__ import annotations

import json
import sys

try:
    from docx import Document
except ImportError:
    print(json.dumps({"ok": False, "error": "python-docx not installed"}))
    sys.exit(2)


def main() -> int:
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "usage: verify_roundtrip.py <file.docx>"}))
        return 2
    path = sys.argv[1]
    document = Document(path)
    paragraphs = [p.text for p in document.paragraphs]
    print(json.dumps({"ok": True, "paragraphs": paragraphs, "count": len(paragraphs)}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
