# Harnais LibreOffice

Utilise `soffice` pour convertir un `.docx` PageForge en un autre `.docx` (ou
PDF), puis compare le texte relu.

Chemins cherchés :

- `~/Applications/LibreOffice.app/Contents/MacOS/soffice`
- `/Applications/LibreOffice.app/Contents/MacOS/soffice`
- `soffice` sur le `PATH`

```bash
pnpm verify:libreoffice
# équivalent : PAGEFORGE_VERIFY_LIBREOFFICE=1 pnpm exec vitest run tools/libreoffice/test
```

Sans la variable, les tests sont des no-op dans `pnpm test`. Ils s'ignorent
aussi si LibreOffice n'est pas installé.
