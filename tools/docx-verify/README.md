# Lecteur indépendant (`python-docx`)

Relit les `.docx` produits par PageForge avec une bibliothèque tierce, pour
détecter un écriture OOXML que notre propre lecteur accepterait par
complaisance.

```bash
pnpm setup:verify          # venv + python-docx
pnpm verify:docx           # vitest → tools/docx-verify/test
```

Le script Python `python/verify_roundtrip.py` ouvre un fichier et imprime un
JSON `{ "paragraphs": [...], "ok": true }` sur stdout.
