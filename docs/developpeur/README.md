# Guide développeur PageForge

## Monorepo

```
apps/desktop          Electron (main + renderer + printToPDF + IPC spell)
  src/pdf/            pdf-lib Node + inject-outlines (hors renderer)
  scripts/print-pdf-cli.mjs   Même options printToPDF que l’app (tests)
packages/model        DocumentModel pur + ommlToMathMl
packages/docx-io      DOM OOXML (@xmldom/xmldom) + DrawingML + charts + rapport
packages/spell        /node = Hunspell ; /browser = thésaurus (safe renderer)
packages/formats      txt/md/html/rtf/odt (tableaux)
packages/editor-ui    React : éditeur, ReviewsPanel, ToolsPanel
tools/*               Harnais Word / LibreOffice / python-docx / égalité corpus
fixtures/corpus       19 docx de non-régression (audit n°4)
resources/fonts       Noto Sans (OFL) pour PDF tests pdf-lib
```

## Commandes

```bash
pnpm install
pnpm setup:verify
pnpm test              # Vitest + smoke Electron (inclut LO/printToPDF si dispo)
pnpm test:unit         # Vitest seul
pnpm smoke             # Démarrage PAGEFORGE_READY
pnpm typecheck
pnpm lint              # ESLint TypeScript + contrôles packaging
pnpm dev
pnpm verify:docx
pnpm exec vitest run tools/differential/test/corpus-equality.test.ts
```

Désactiver : `PAGEFORGE_VERIFY_LIBREOFFICE=0`, `PAGEFORGE_VERIFY_PRINT_PDF=0`.
Word : `PAGEFORGE_VERIFY_WORD=1`.

## Règles

1. Toute vérité documentaire vit dans `DocumentModel`.
2. Les pertes se mesurent via `CompatibilityReport` (pas de faux `preserved`).
3. Pas de VBA. Le parseur OOXML est un vrai DOM (`packages/docx-io/src/xml.ts`).
4. **Ne jamais** importer `@pageforge/spell` (entrée Node) dans le renderer —
   utiliser `@pageforge/spell/browser` + IPC `spellCheck`.
5. **Ne jamais** `close every document` dans les tests Word — fermer uniquement
   les documents ouverts par le test, par nom exact.
6. Commits locaux uniquement vers le bare `/Volumes/X/repos/pageforge.git`
   (hook `post-commit`) — jamais GitHub. Ne pas pousser sauf demande.
7. Les tests PDF « signets / paysage / en-têtes » doivent passer par
   `printToPDF` (Electron), pas seulement `pdf-lib-export.ts`.
8. **Ne pas** passer `pageSize: { width, height }` en microns à Electron 44
   (crash du compositeur) — utiliser `preferCSSPageSize` + `@page` CSS.

## Parseur OOXML

`read.ts` / `write.ts` : hyperliens, sections, styles, numbering, tableaux
imbriqués, drawings (corps + **header/footer rels**), charts `c:chart`,
SDT/`w14:checkbox`, `w:ins`/`w:del`/`rPrChange`, `w:dstrike`, `w:shd` run,
notes, commentaires, champs mixtes, OMML, tabs, vertAlign, smallCaps, sauts.

## PDF

`document-html.ts` → `buildPrintJob` → IPC `printToPdf` → `pdf-print.ts`
(`printToPDF` + `injectPdfOutlines`). CLI de test :
`apps/desktop/scripts/print-pdf-cli.mjs`.

## Correcteur

Dictionnaires chargés uniquement dans le main (`ensureDictionaries`). Le
renderer reçoit les résultats via IPC.

## Corpus d’audit

`tools/differential/test/corpus-equality.test.ts` : égalité des compteurs
OOXML + textes paragraphes + printToPDF (signets, MediaBox paysage, en-têtes,
notes) + pages LibreOffice (si soffice présent).
