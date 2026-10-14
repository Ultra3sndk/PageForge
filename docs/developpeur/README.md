# Guide développeur PageForge

## Monorepo

```
apps/desktop          Electron (main + renderer + PDF)
packages/model        DocumentModel pur (pas de DOM navigateur)
packages/docx-io      DOM OOXML (@xmldom/xmldom) + DrawingML + rapport
packages/spell        nspell + dictionary-fr/en/de + thésaurus
packages/formats      txt/md/html/rtf/odt (tableaux)
packages/editor-ui    React : éditeur, ReviewsPanel, ToolsPanel
tools/*               Harnais Word / LibreOffice / python-docx / corpus audit
fixtures/corpus       11 docx Word de non-régression (audit 14 oct. 2026)
```

## Commandes

```bash
pnpm install
pnpm setup:verify
pnpm test              # Vitest workspace (inclut corpus always)
pnpm typecheck
pnpm lint              # ESLint TypeScript + contrôles packaging
pnpm dev
pnpm verify:docx
PAGEFORGE_VERIFY_LIBREOFFICE=1 pnpm exec vitest run tools/differential/test/audit-corpus.test.ts -t LibreOffice
PAGEFORGE_VERIFY_WORD=1 pnpm exec vitest run tools/differential/test/audit-corpus.test.ts -t Word
```

## Règles

1. Toute vérité documentaire vit dans `DocumentModel`.
2. Les pertes se mesurent via `CompatibilityReport` (pas de double marquage
   preserved/degraded).
3. Pas de VBA. Le parseur OOXML est un vrai DOM (`packages/docx-io/src/xml.ts`).
4. Commits locaux uniquement vers le bare `/Volumes/X/repos/pageforge.git`
   (hook `post-commit`) — jamais GitHub. Ne pas pousser sauf demande.

## Parseur OOXML

`read.ts` / `write.ts` parcourent le DOM WordprocessingML : hyperliens,
sections multiples (`sectPr` dans `pPr`), styles avec héritage, numbering.xml,
tableaux (gridSpan/vMerge/imbriqués), drawings inline, `w:ins`/`w:del`,
appels de notes/commentaires, champs, OMML.

## Correcteur

Dictionnaires Hunspell réels via paquets npm `dictionary-*` + `nspell`.
Thésaurus dans `packages/spell/src/thesaurus.ts`.

## Corpus d’audit

`tools/differential/test/audit-corpus.test.ts` : aller-retour + python-docx +
PDF toujours ; Word (`open -a`) et LibreOffice (pages PDF ±2) en opt-in.
