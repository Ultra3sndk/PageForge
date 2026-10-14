# Guide développeur PageForge

## Monorepo

```
apps/desktop          Electron (main + renderer + printToPDF + IPC spell)
packages/model        DocumentModel pur (pas de DOM navigateur)
packages/docx-io      DOM OOXML (@xmldom/xmldom) + DrawingML + charts + rapport
packages/spell        /node = Hunspell ; /browser = thésaurus (safe renderer)
packages/formats      txt/md/html/rtf/odt (tableaux imbriqués)
packages/editor-ui    React : éditeur, ReviewsPanel, ToolsPanel
tools/*               Harnais Word / LibreOffice / python-docx / égalité corpus
fixtures/corpus       15 docx Word de non-régression (audit n°2)
resources/fonts       Noto Sans (OFL) pour PDF tests pdf-lib
```

## Commandes

```bash
pnpm install
pnpm setup:verify
pnpm test              # Vitest + smoke Electron
pnpm test:unit         # Vitest seul
pnpm smoke             # Démarrage PAGEFORGE_READY
pnpm typecheck
pnpm lint              # ESLint TypeScript + contrôles packaging
pnpm dev
pnpm verify:docx
PAGEFORGE_VERIFY_LIBREOFFICE=1 PAGEFORGE_VERIFY_WORD=1 \
  pnpm exec vitest run tools/differential/test/corpus-equality.test.ts
```

## Règles

1. Toute vérité documentaire vit dans `DocumentModel`.
2. Les pertes se mesurent via `CompatibilityReport` (pas de faux `preserved`).
3. Pas de VBA. Le parseur OOXML est un vrai DOM (`packages/docx-io/src/xml.ts`).
4. **Ne jamais** importer `@pageforge/spell` (entrée Node) dans le renderer —
   utiliser `@pageforge/spell/browser` + IPC `spellCheck`.
5. Commits locaux uniquement vers le bare `/Volumes/X/repos/pageforge.git`
   (hook `post-commit`) — jamais GitHub. Ne pas pousser sauf demande.

## Parseur OOXML

`read.ts` / `write.ts` : hyperliens, sections, styles, numbering, tableaux
imbriqués, drawings, charts `c:chart`, `w:ins`/`w:del`/`rPrChange`, notes,
commentaires, champs mixtes, OMML, tabs, vertAlign, smallCaps, sauts de page.

## Correcteur

Dictionnaires chargés uniquement dans le main (`ensureDictionaries`). Le
renderer reçoit les résultats via IPC.

## Corpus d’audit

`tools/differential/test/corpus-equality.test.ts` : **égalité** des compteurs
OOXML (pas seulement « ≥ 1 ») ; PDF Unicode ; Word et LibreOffice (pages
strictement égales) en opt-in. Fermer les documents Word après les tests.
