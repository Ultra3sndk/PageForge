# Guide développeur PageForge

## Monorepo

```
apps/desktop          Electron (main + renderer + htmlToPdf + IPC spell)
  src/main/pdf-print.ts   Vrai export PDF (printToPDF + outlines)
  src/pdf/            pdf-lib Node + inject-outlines (hors renderer)
  scripts/print-pdf-cli.mjs   Bundle esbuild de pdf-print.ts (tests)
packages/model        DocumentModel pur + ommlToMathMl (nary, matrices)
packages/docx-io      DOM OOXML + validateDocxSchema (CT_SectPr) + DrawingML
packages/spell        /node = Hunspell ; /browser = thésaurus (safe renderer)
packages/formats      txt/md/html/rtf/odt (tableaux)
packages/editor-ui    React : éditeur, ReviewsPanel, ToolsPanel
tools/*               Harnais Word (open-check) / LibreOffice (UserInstallation) / égalité
fixtures/corpus       25 docx de non-régression (audit n°8)
resources/fonts       Carlito (OFL, métriques Calibri) + Noto Sans
packages/model/styles.ts  Résolution styles + métriques print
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
Word : `PAGEFORGE_VERIFY_WORD=1` (utilise `tools/word/open-check.applescript`).

## Règles

1. Toute vérité documentaire vit dans `DocumentModel`.
2. Les pertes se mesurent via `CompatibilityReport` (pas de faux `preserved`).
3. Pas de VBA. Le parseur OOXML est un vrai DOM (`packages/docx-io/src/xml.ts`).
4. **Ne jamais** importer `@pageforge/spell` (entrée Node) dans le renderer —
   utiliser `@pageforge/spell/browser` + IPC `spellCheck`.
5. **Ne jamais** `close every document` / `killall` Word — fermer uniquement
   les documents ouverts par le test, par nom exact, avec `saving no`.
6. Commits locaux uniquement vers le bare `/Volumes/X/repos/pageforge.git`
   (hook `post-commit`) — jamais GitHub.
7. Les tests PDF doivent importer **`htmlToPdf` de `pdf-print.ts`**, pas une
   copie des options `printToPDF`.
8. Écrire `w:sectPr` dans l’ordre CT_SectPr ; valider avec `validateDocxSchema`.
8. **Ne pas** passer `pageSize: { width, height }` en microns à Electron 44.
9. **Ne pas** attendre `did-finish-load` après `await loadURL` (l’événement
   peut déjà être passé → hang infini).
10. **Interdit** de calibrer la pagination PDF sur le corpus : pas de
    `printLayoutProfile`, pas d’exception / seuil / regex sur un nom de fichier
    (`16-`, `18-`, …). Métriques = docDefaults + styles + Carlito.

## Parseur OOXML

`read.ts` / `write.ts` : hyperliens, sections, styles, numbering, tableaux
imbriqués, drawings (corps + **header/footer rels**), charts `c:chart`,
SDT/`w14:checkbox`, `w:ins`/`w:del`/`rPrChange`, `w:dstrike`, `w:shd` run,
notes, commentaires, champs mixtes, OMML, tabs, vertAlign, smallCaps, sauts.

## PDF

`document-html.ts` → `buildPrintJob` (sections + HF first/even) → IPC
`printToPdf` → `pdf-print.ts` (`htmlToPdf` : print par section, weave
odd/even, first page, `injectPdfOutlines`). CLI de test :
`apps/desktop/scripts/print-pdf-cli.mjs` (esbuild du même module).

## Correcteur

Dictionnaires Hunspell FR/EN/DE (licences libres) chargés uniquement dans le
main (`ensureDictionaries`). Thésaurus dans `@pageforge/spell/browser`.

## Corpus d’audit

`tools/differential/test/corpus-equality.test.ts` : égalité des compteurs
OOXML + textes paragraphes + **vrai** printToPDF (signets hiérarchiques,
MediaBox paysage, HF par page, notes sans parasite) + pages LibreOffice.

Mise à jour audit 7 : Word ouvre les 23 sorties ; PDF pages = LibreOffice sur 16/18/20/21/99.
