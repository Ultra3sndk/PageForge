# Guide développeur PageForge

> Mis à jour le 10/12/2026 — PageForge `1.2.0` (build `3`, Parité OOXML sans perte + Palier 4 « Word Pro »).

## Monorepo

```text
apps/desktop          Electron 45 (main, preload sandboxé, renderer React, IPC spell/PDF/lot/récents/updater)
  src/main/libreoffice-pdf.ts   Export PDF prioritaire (docx → soffice writer_pdf_Export)
  src/main/fallback-pdf.ts      Moteur PDF vectoriel autonome intégré en repli (si soffice absent et PAGEFORGE_SOFFICE non défini)
  src/main/updater.ts           Auto-updater 1-clic style SwissNews (latest.json, SHA-256, codesign/TeamID, swap atomique macOS)
  src/main/security.ts          PathAllowlist (fichiers + dossiers lot), classifyNavigationUrl, IPC
packages/model        DocumentModel pur, styles/thèmes, pagination multi-pages (keepNext), numérotation 1.1.1, tri tableaux, champs IF/STYLEREF/formules, ommlToMathMl
packages/docx-io      DOM OOXML (@xmldom/xmldom) + <w:tabs> + <w:pBdr>/<w:shd>/<w:keepNext>/<w:keepLines> + <w:tblBorders>/<w:vMerge>/<w:tblHeader>/<w:cantSplit> + validateDocxSchema (CT_SectPr) + DrawingML
packages/spell        /node = Hunspell FR/EN/DE ; /browser = thésaurus + grammaire (safe renderer)
packages/formats      txt / md (GFM) / html (anti-XSS) / rtf (tableaux) / odt (tableaux)
packages/editor-ui    Moteur ProseMirror + pont sans perte (pm/), Mode Page WYSIWYG en direct, marques ¶, casse Aa, titres 1.1.1,
                      en-têtes/pieds/notes éditables sur feuille, tableaux Word Pro, Ribbon, Ruler, MultiPagePreview,
                      StyleEditorDialog, EquationPalette, DocumentStatsDialog, NavigationPane, CommentMargin, ChartView SVG, Panels
scripts/              lint.mjs, distribute.sh (signature Developer ID SHA-1 + notarisation Apple + DMG + latest.json), publish.sh (GitHub Releases)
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
pnpm e2e               # 20 scénarios interactifs Electron via CDP natif
pnpm --filter @pageforge/desktop smoke:recovery
pnpm typecheck
pnpm lint              # ESLint TypeScript + contrôles CSP/packaging
pnpm dev
pnpm build             # Bundle production (main + preload + Vite + docx-worker)
pnpm verify:docx
pnpm verify:libreoffice
pnpm exec vitest run apps/desktop/test/fallback-pdf.test.ts
pnpm exec vitest run apps/desktop/test/updater.test.ts
pnpm exec vitest run tools/differential/test/corpus-equality.test.ts
./scripts/distribute.sh   # macOS : signature Developer ID + notarisation Apple + DMG + latest.json
./scripts/publish.sh      # Publication Git + tag vX.Y.Z + GitHub Release (Ultra3sndk/PageForge)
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
6. Commits locaux vers le bare `/Volumes/X/repos/pageforge.git` (`origin`, hook `post-commit`) ; publication distante GitHub (`github` → `Ultra3sndk/PageForge`) uniquement sur demande explicite ou via `./scripts/publish.sh`. Ne jamais committer `build/notary.env` ni aucune clé `.p8`.
7. Les tests PDF doivent appeler **`docxBytesToPdf` de `libreoffice-pdf.ts`**, pas une copie des arguments `soffice`.
8. Écrire `w:sectPr` dans l’ordre `CT_SectPr` ; valider avec `validateDocxSchema`.
9. **Interdit** de calibrer les tests PDF sur le corpus : pas d’exception / seuil / regex sur un nom de fichier. Assertions = contenu du modèle (titres, HF, PAGE/NUMPAGES, paysage, accents, équations, notes).

## Parseur OOXML & Moteur ProseMirror

- `read.ts` / `write.ts` / `raw-merge.ts` : fusion DOM intelligente (`@xmldom/xmldom`, ordre ECMA-376) préservant à l’identique chaque propriété non éditée (`pPr`/`pBdr`/`rPr`/`rStyle`/`spacing`/`w`/`tblpPr`/`tcBorders`/`shd`/`vAlign`/`sectPr` `continuous`/en-têtes `first`-`even`/`w:br textWrapping clear`/U+2028/`<w:drawing>`/SmartArt `dataModelExt`/OLE `<w:object>`/VML `<w:pict>`/polices `.odttf`/`stylesWithEffects`/`customXml` tout en rejetant VBA), hyperliens, sections, styles (`basedOn` + thèmes), numbering, taquets `<w:tabs>`, tableaux imbriqués + `<w:tblBorders>` + `<w:gridSpan>` + `<w:vMerge>` + `<w:tblHeader/>` + `<w:cantSplit/>`, drawings (corps + `header/footer` rels), charts `c:chart`, SDT/`w14:checkbox`, `w:ins`/`w:del` (`<w:delText>`)/`rPrChange`, `w:dstrike`, `w:shd` run, notes, commentaires, champs mixtes, OMML, vertAlign, smallCaps, sauts.
- `packages/editor-ui/src/pm/` : `schema.ts`, `bridge.ts` (y compris conversion bidirectionnelle `<w:vMerge>` ↔ `rowspan`), `plugins.ts` (Mode Page WYSIWYG en direct `createLivePaginationPlugin`, marques de mise en forme `createInvisiblesPlugin`, numérotation hiérarchique `createHeadingNumbersPlugin`, attributs tableaux `.tableWrapper`, collage HTML assaini, listes imbriquées, `prosemirror-tables`, suivi temps réel, décorations orthographiques, pinceau), `ProseMirrorEditor.tsx` (NodeViews React Portal + mesure DOM en direct + SSR fallback).

## PDF, Auto-Updater, Correcteur & Corpus

- **PDF** : `writeDocument` → IPC `exportPdf` → `libreoffice-pdf.ts` (`docxBytesToPdf` : temp + `UserInstallation` isolé + `writer_pdf_Export`) en priorité ; si `soffice` est introuvable et `PAGEFORGE_SOFFICE` non défini, repli automatique sur `fallback-pdf.ts` (`docxBytesToFallbackPdf` : rendu HTML5 multi-pages via `paginateDocument` + fenêtre Electron sandboxée `javascript: false` `printToPDF`).
- **Auto-updater 1-clic** : `updater.ts` interroge `latest.json` sur GitHub au démarrage puis toutes les 6 h ; sous macOS, vérifie SHA-256, monte le DMG, contrôle `codesign --verify --deep --strict` + `Identifier=com.pageforge.app` + `TeamIdentifier=27UVP5RX47`, remplace `.app` atomiquement et relance.
- **Correcteur** : dictionnaires Hunspell FR/EN/DE chargés paresseusement dans le main + dictionnaire personnel `<userData>/user-dict.txt`.
- **Tests & Corpus d’audit** : 31 fichiers Vitest / 295 tests (264 actifs + 31 opt-in, dont `raw-fidelity.test.ts` 3/3) + **20 scénarios E2E Electron** ; `tools/differential/test/corpus-equality.test.ts` — 43 compteurs OOXML égaux + textes paragraphes + 25/25 parités PDF LibreOffice contre le `.docx` original ; benchmark externe 64 documents Word réels à **100,00 %** pixel et encre.
