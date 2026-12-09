# Guide développeur PageForge

> Mis à jour le 09/12/2026.

## Monorepo

```text
apps/desktop          Electron 45 (main, preload sandboxé, renderer React, IPC spell/PDF/lot/récents)
  src/main/libreoffice-pdf.ts   Export PDF (docx → soffice writer_pdf_Export)
  src/main/security.ts          PathAllowlist (fichiers + dossiers lot), classifyNavigationUrl, IPC
packages/model        DocumentModel pur, styles/thèmes, pagination multi-pages, champs IF/STYLEREF/formules, ommlToMathMl
packages/docx-io      DOM OOXML (@xmldom/xmldom) + <w:tabs> + <w:tblBorders> + validateDocxSchema (CT_SectPr) + DrawingML
packages/spell        /node = Hunspell FR/EN/DE ; /browser = thésaurus + grammaire (safe renderer)
packages/formats      txt / md (GFM) / html (anti-XSS) / rtf (tableaux) / odt (tableaux)
packages/editor-ui    Moteur ProseMirror + pont sans perte (pm/), Ribbon, Ruler, MultiPagePreview, StyleEditorDialog,
                      EquationPalette, DocumentStatsDialog, NavigationPane, CommentMargin, ChartView SVG, Panels
tools/*               Harnais Word (open-check) / LibreOffice / python-docx / égalité corpus
fixtures/corpus       25 docx de non-régression
resources/fonts       Carlito (OFL) + Noto Sans (éditeur hors-ligne)
```

## Commandes

```bash
pnpm install
pnpm setup:verify
pnpm test              # Vitest + smoke Electron (inclut LO PDF si soffice dispo)
pnpm test:unit         # Vitest seul
pnpm smoke             # Démarrage PAGEFORGE_SMOKE_OK
pnpm e2e               # 16 scénarios interactifs Electron via CDP natif
pnpm --filter @pageforge/desktop smoke:recovery
pnpm typecheck
pnpm lint              # ESLint TypeScript + contrôles CSP/packaging
pnpm dev
pnpm verify:docx
pnpm verify:libreoffice
pnpm exec vitest run tools/differential/test/corpus-equality.test.ts
```

Désactiver LO : `PAGEFORGE_VERIFY_LIBREOFFICE=0`.
Chemin soffice : `PAGEFORGE_SOFFICE=/chemin/vers/soffice` (chemin invalide = erreur immédiate, pas de repli). Verrou : `<os.tmpdir()>/pageforge-soffice.lock` (création atomique `linkSync`, attente `Atomics.wait`, PID ; orphelins nettoyés).
Word : `PAGEFORGE_VERIFY_WORD=1` (utilise `tools/word/open-check.applescript`).

## Règles d’ingénierie (1 à 9)

1. Toute vérité documentaire vit dans `DocumentModel` ; le pont ProseMirror (`packages/editor-ui/src/pm/bridge.ts`) conserve à l’identique les paragraphes/tableaux OOXML non modifiés (`bodyXml`, `pPrRawXml`, `rawRels`, `opaqueParts`).
2. Les pertes se mesurent via `CompatibilityReport` monotone (`dropped > degraded > preserved`, pas de faux `preserved`).
3. Pas de VBA. Le parseur OOXML est un vrai DOM (`packages/docx-io/src/xml.ts`, jamais de regex XML).
4. **Ne jamais** importer `@pageforge/spell` (entrée Node) dans le renderer — utiliser `@pageforge/spell/browser` + IPC `spellCheck` (vérifié par ESLint et `editor.test.tsx`).
5. **Ne jamais** `close every document` / `killall` / `pkill` Word — fermer uniquement les documents ouverts par le test, par nom exact, avec `saving no`.
6. Commits locaux uniquement vers le bare `/Volumes/X/repos/pageforge.git` (hook `post-commit`) — jamais GitHub.
7. Les tests PDF doivent appeler **`docxBytesToPdf` de `libreoffice-pdf.ts`**, pas une copie des arguments `soffice`.
8. Écrire `w:sectPr` dans l’ordre `CT_SectPr` ; valider avec `validateDocxSchema`.
9. **Interdit** de calibrer les tests PDF sur le corpus : pas d’exception / seuil / regex sur un nom de fichier. Assertions = contenu du modèle (titres, HF, PAGE/NUMPAGES, paysage, accents, équations, notes).

## Parseur OOXML & Moteur ProseMirror

- `read.ts` / `write.ts` : hyperliens, sections, styles (`basedOn` + thèmes), numbering, taquets `<w:tabs>`, tableaux imbriqués + `<w:tblBorders>`, drawings (corps + `header/footer` rels), charts `c:chart`, SDT/`w14:checkbox`, `w:ins`/`w:del` (`<w:delText>`)/`rPrChange`, `w:dstrike`, `w:shd` run, notes, commentaires, champs mixtes, OMML, vertAlign, smallCaps, sauts.
- `packages/editor-ui/src/pm/` : `schema.ts`, `bridge.ts`, `plugins.ts` (collage HTML assaini, listes imbriquées, `prosemirror-tables`, suivi temps réel, décorations orthographiques, pinceau), `ProseMirrorEditor.tsx` (NodeViews React Portal + SSR fallback).

## PDF, Correcteur & Corpus

- **PDF** : `writeDocument` → IPC `exportPdf` → `libreoffice-pdf.ts` (`docxBytesToPdf` : temp + `UserInstallation` isolé + `writer_pdf_Export`).
- **Correcteur** : dictionnaires Hunspell FR/EN/DE chargés paresseusement dans le main + dictionnaire personnel `<userData>/user-dict.txt`.
- **Corpus d’audit** : `tools/differential/test/corpus-equality.test.ts` — 43 compteurs OOXML égaux + textes paragraphes + 25/25 parités PDF LibreOffice contre le `.docx` original.
