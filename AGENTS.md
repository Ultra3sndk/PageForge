# Notes pour les agents IA — PageForge

> Ajouté le 13 nov 2026. Les règles de développement font foi dans [docs/developpeur/README.md](docs/developpeur/README.md) (§ Règles 1 à 9) ; architecture : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) ; exploitation : [docs/EXPLOITATION.md](docs/EXPLOITATION.md).

## Stack

TypeScript, monorepo pnpm : `apps/desktop` (Electron) ; `packages/{model,docx-io,spell,formats,editor-ui}` ; vitest ; ESLint ; LibreOffice headless pour le PDF.

## Commandes

```bash
pnpm lint && pnpm typecheck && pnpm test   # test = vitest + smoke Electron
pnpm test:unit
```

## Règles clés (résumé)

- `DocumentModel` = seule vérité ; pertes déclarées dans `CompatibilityReport`.
- Jamais de VBA ; parseur OOXML = vrai DOM (`packages/docx-io/src/xml.ts`).
- Ne jamais importer `@pageforge/spell` (Node) dans le renderer.
- Tests PDF via `docxBytesToPdf` de `libreoffice-pdf.ts`, sans calibrage sur le nom des fichiers du corpus.
- `w:sectPr` dans l'ordre CT_SectPr, validé par `validateDocxSchema`.
- Ne jamais fermer Word globalement (`killall`, `close every document`).
- Commits locaux vers `/Volumes/X/repos/pageforge.git` uniquement, jamais GitHub.

## Ne pas toucher

`fixtures/corpus` (non-régression) sans demande ; `resources/fonts` (licences OFL).
