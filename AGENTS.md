# Notes pour les agents IA — PageForge

> Mis à jour le 10/12/2026. Lire d’abord [README.md](README.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/EXPLOITATION.md](docs/EXPLOITATION.md), [docs/FORMAT-DONNEES.md](docs/FORMAT-DONNEES.md), [docs/UTILISATION.md](docs/UTILISATION.md) et [docs/TESTS.md](docs/TESTS.md). Voir aussi les guides détaillés [docs/developpeur/README.md](docs/developpeur/README.md), [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md), [docs/ROADMAP.md](docs/ROADMAP.md) et [docs/utilisateur/README.md](docs/utilisateur/README.md).

## Rôle et fonctionnement

PageForge (`pageforge@1.2.0`, build `3`) est un traitement de texte desktop multi-OS (macOS, Windows 11, Linux) basé sur Electron et React, conçu pour ouvrir, éditer et réenregistrer des fichiers `.docx` avec une fidélité OOXML sans perte mesurée (fusion DOM intelligente `raw-merge.ts`, sans macros VBA), exporter en PDF via LibreOffice headless (`writer_pdf_Export`) avec **moteur PDF autonome intégré en repli** (`fallback-pdf.ts`), corriger l’orthographe en FR/EN/DE via Hunspell dans le processus principal, importer/exporter `.odt`, `.rtf`, `.md`, `.html` et `.txt`, et se mettre à jour en un clic (style SwissNews) depuis GitHub Releases.

Toute la vérité documentaire réside dans `DocumentModel` (`@pageforge/model`). Le renderer manipule le modèle via `@pageforge/editor-ui`, lit/écrit `.docx` via `@pageforge/docx-io` (vrai DOM XML `@xmldom/xmldom` + `fflate`), délègue le disque, la récupération crash, Hunspell et la conversion PDF au processus `main` via le pont preload sandboxé `window.pageforge`.

## Stack

- **Langage & outillage** : TypeScript `6.0.3` (ESM), monorepo `pnpm` (`packageManager: pnpm@11.7.0`, Node `>= 22.19`).
- **Desktop & UI** : Electron `45.6.0`, React `19.3.1`, ProseMirror (`prosemirror-state`/`model`/`view`/`tables`/`history`/`inputrules`), Vite `8.4.1`, `esbuild` `0.28.2`, `electron-builder` `26.18.0`.
- **OOXML & formats** : `@xmldom/xmldom` `0.9.12`, `fflate` `0.8.3`.
- **Correcteur** : `nspell` `2.1.5` + `dictionary-fr`, `dictionary-en`, `dictionary-de` + dictionnaire personnel `<userData>/user-dict.txt` (processus `main` uniquement).
- **Export PDF** : LibreOffice headless (`soffice --headless --convert-to pdf:writer_pdf_Export:...`) appelé par `apps/desktop/src/main/libreoffice-pdf.ts`.
- **Qualité & tests** : ESLint `10.16.0` (`typescript-eslint` `8.74.0`), Vitest `5.1.2`, `scripts/lint.mjs`, E2E Electron CDP natif (`pnpm e2e`), Python 3 + `python-docx` + `pypdf` dans `.cache/venv`, scripts AppleScript opt-in pour Microsoft Word.

## Commandes

```bash
# Installation et environnement Python de vérification (python-docx + pypdf)
pnpm install
pnpm setup:verify

# Contrôles complets (lint ESLint/CSP/packaging + typecheck + Vitest + smoke Electron)
pnpm lint && pnpm typecheck && pnpm test

# Tests unitaires et harnais ciblés
pnpm test:unit
PAGEFORGE_VERIFY_LIBREOFFICE=0 pnpm test:unit
pnpm smoke
pnpm e2e
pnpm --filter @pageforge/desktop smoke:recovery
pnpm verify:docx
pnpm verify:libreoffice
pnpm exec vitest run apps/desktop/test/pdf.test.ts
pnpm exec vitest run tools/differential/test/corpus-equality.test.ts

# Harnais Word (macOS, opt-in uniquement)
PAGEFORGE_VERIFY_WORD=1 pnpm verify:word

# Développement, build, empaquetage et distribution signée/notarisée macOS
pnpm dev
pnpm build
pnpm package:mac     # ou package:win / package:linux (non signé par défaut)
./scripts/distribute.sh   # macOS : signature Developer ID + notarisation Apple + DMG + latest.json
./scripts/publish.sh      # push branche + tag vX.Y.Z vers remote github (Ultra3sndk/PageForge)

# Contrôle documentaire du workspace
python3 /Volumes/X/work/_standards/check_docs.py --project /Volumes/X/work/pageforge --strict
```

## Structure

- `apps/desktop/src/main/` : `main.ts` (fenêtre, IPC, `open-file`, boucle auto-update 6 h), `updater.ts` (mise à jour 1-clic style SwissNews : `latest.json`, SHA-256, `hdiutil`, vérification `codesign` + `Identifier=com.pageforge.app` + `TeamIdentifier=27UVP5RX47`, swap atomique macOS), `security.ts` (`PathAllowlist`, `classifyNavigationUrl`, validation IPC), `recent-files.ts` (`<userData>/recent-files.json`), `user-dict.ts` (`<userData>/user-dict.txt`), `files.ts` (`writeFileAtomic`), `recovery.ts` (journal crash confiné, `schemaVersion: 1`), `libreoffice-pdf.ts` (`docxBytesToPdf`, verrou `SOFFICE_LOCK_PATH`), `fallback-pdf.ts` (moteur PDF vectoriel autonome intégré en repli si LibreOffice est absent et `PAGEFORGE_SOFFICE` non défini), `menu.ts`.
- `apps/desktop/build/` : `icon.icns` / `icon.png` (icône plume saphir & or) et `entitlements.mac.plist` (Hardened Runtime).
- `scripts/` : `lint.mjs`, `distribute.sh` (signature `@electron/osx-sign` par empreinte SHA-1 + notarisation Apple `notarytool` + DMG + `latest.json`), `publish.sh` (publication GitHub).
- `apps/desktop/src/preload/preload.cts` et `apps/desktop/src/shared/ipc.cts` : pont sandboxé `window.pageforge` et types IPC partagés (compilé CJS).
- `apps/desktop/src/renderer/` : `App.tsx`, `docx-worker.ts` (sérialisation `.docx` hors thread UI pour l’autosave), `main.tsx`, `index.html` (CSP stricte avec `worker-src 'self'`), `app.css` (polices locales Carlito + Noto Sans).
- `apps/desktop/scripts/` : `dev.mjs`, `build.mjs`, `smoke.mjs`, `e2e.mjs` (E2E Electron CDP natif), `recovery-smoke.mjs`, `package.mjs`, `application.mjs`.
- `packages/model/src/` : `types.ts` (`DocumentModel`, `TabStop`), `document.ts`, `styles.ts` (héritage `basedOn`, CRUD styles, thèmes), `pagination.ts` (`paginateDocument`), `templates.ts`, `history.ts`, `search.ts`, `annotations.ts`, `drawing.ts`, `outline.ts`, `compare.ts`, `omml.ts`, `fields.ts`, `sections.ts`.
- `packages/docx-io/src/` : `read.ts`, `write.ts`, `raw-merge.ts` (fusion DOM intelligente `@xmldom/xmldom` pour `pPr`/`rPr`/`tblPr`/`trPr`/`tcPr`/`sectPr`/dessins en ordre ECMA-376), `drawing.ts`, `xml.ts` (`@xmldom/xmldom`, préservation U+2028, `OOXML_NAMESPACES`), `zip.ts`, `report.ts` (`CompatibilityReport`), `schema.ts` (`SECTPR_CHILD_ORDER`, `validateDocxSchema`), `base64.ts`.
- `packages/formats/src/` : `txt.ts`, `md.ts`, `html.ts`, `rtf.ts`, `odt.ts`.
- `packages/spell/src/` : `/node` (`node.ts`, `dictionaries.ts`, `checker.ts`) et `/browser` (`browser.ts`, `grammar.ts`, `thesaurus.ts`, `checker-types.ts`).
- `packages/editor-ui/src/` : `Editor.tsx`, `Ribbon.tsx`, `Ruler.tsx`, `MultiPagePreview.tsx`, `StyleEditorDialog.tsx`, `EquationPalette.tsx`, `DocumentStatsDialog.tsx`, `NavigationPane.tsx`, `CommentMargin.tsx`, `ChartView.tsx`, `ReviewsPanel.tsx`, `ToolsPanel.tsx`, `PromptDialog.tsx`, `CommandPalette.tsx`, `pm/{schema,bridge,plugins,ProseMirrorEditor}.ts(x)`, `styles.css`.
- `tools/` : `differential/` (`ooxml_stats.py`, égalité corpus), `docx-verify/`, `libreoffice/`, `word/`.
- `fixtures/corpus/` : 25 `.docx` de non-régression.
- `resources/fonts/` et `resources/icon/` : polices OFL et icônes.

## Conventions

- TypeScript strict sans `any` (`@typescript-eslint/no-explicit-any: error`), `eslint --max-warnings=0`, pas de bloc `catch` vide (`no-empty`).
- **Frontières d’import appliquées par `eslint.config.js`** :
  - `packages/{model,docx-io,formats}/src/` : aucun import `node:*` ni `electron`.
  - `apps/desktop/src/renderer/`, `packages/editor-ui/src/` et les fichiers browser de `packages/spell/src/` : aucun import `node:*`, `electron`, `@pageforge/spell` ni `@pageforge/spell/node` (utiliser `@pageforge/spell/browser` + IPC `spellCheck`).
- Aucun texte utilisateur localisé dans `CompatibilityReport` (`packages/docx-io/src/report.ts`) : uniquement des clés `ReportFeature`.
- Documentation rédigée en français ; fichiers obligatoires en majuscules dans `docs/` ; aucun secret dans le dépôt.
- Commits locaux vers `/Volumes/X/repos/pageforge.git` (`origin`), et publication distante GitHub vers `git@github.com:Ultra3sndk/PageForge.git` (`github`) uniquement sur demande explicite ou via `./scripts/publish.sh`. Ne jamais committer `build/notary.env` ni aucune clé `.p8`.

## Pièges et invariants

1. **`DocumentModel` unique source de vérité** : une édition DOM doit passer par `flushDomEdits()` / `updateParagraphTextPreservingRuns` afin de ne jamais effacer les champs, `rawXml`, `opaqueParts`, notes ou révisions non édités.
2. **Honnêteté `CompatibilityReport`** : monotonicité stricte `dropped > degraded > preserved` (`mark()`). Les macros VBA (`vbaProject`) doivent toujours finir dans `dropped: ['macros']`.
3. **Vrai DOM OOXML** : utiliser `packages/docx-io/src/xml.ts` (`@xmldom/xmldom`), jamais de parcours XML par regex ; une erreur XML fatale doit lever une exception.
4. **Invariants anti-gel Word** : respecter l’ordre `CT_SectPr` (`SECTPR_CHILD_ORDER`) et valider via `validateDocxSchema` ; dans `<w:del>`, toujours émettre `<w:delText>` (jamais `<w:t>`) ; émettre `word/footnotes.xml` / `word/endnotes.xml` si un `word/settings.xml` opaque déclare `footnotePr`/`endnotePr`.
5. **Champs complexes et `REF` mixtes** : ne jamais fusionner des runs du corps dans un résultat de champ (`fieldResult: true`) à travers `fldChar` ou `fldSimple`.
6. **Export PDF et tests LibreOffice** : tous les tests PDF doivent appeler **`docxBytesToPdf` de `apps/desktop/src/main/libreoffice-pdf.ts`** (pas de copie d’arguments `soffice`) ; **interdit** de calibrer ou d’excepter des tests PDF selon un nom de fichier du corpus ; `PAGEFORGE_SOFFICE` invalide doit échouer immédiatement ; le verrou `pageforge-soffice.lock` vit dans `os.tmpdir()` et nettoie les PID morts.
7. **Harnais Word (Règle 5)** : ne jamais exécuter `killall`, `pkill` ni `close every document` ; fermer uniquement les documents ouverts par le test, par nom exact, avec `saving no`.
8. **Sécurité Electron / renderer** : ne jamais appeler `window.prompt` dans `editor-ui` (utiliser `PromptDialog` — vérifié par `editor.test.tsx`) ; ne pas contourner `authorizedPaths` dans `main.ts` ; conserver la CSP stricte dans `renderer/index.html` et ne pas exclure `node_modules` dans `electron-builder.config.mjs` (requis pour `nspell` et `dictionary-*` externes).
9. **Ports réseau** : aucun port TCP d’écoute en production ; en dev Vite utilise un port libre local et ne doit jamais toucher aux ports réservés de `/Volumes/X/work/_standards/PORTS.md` (`4002`, `7462`, `8788`, `8789`, `8799`).
10. **Scripts `pnpm-workspace.yaml`** : seuls `electron` et `esbuild` sont autorisés dans `onlyBuiltDependencies` / `allowBuilds`.

## Points d’extension

- **Nouveau bloc ou attribut OOXML** : `packages/model/src/types.ts` + helper pur → `packages/docx-io/src/{read,write}.ts` (+ `schema.ts` si contrainte ECMA-376) → `packages/editor-ui/src/` → `packages/formats/src/` → tests dans `packages/*/test/` et `tools/differential/`.
- **Nouveau format de fichier** : module dans `packages/formats/src/`, export dans `index.ts`, branchement dans `apps/desktop/src/renderer/App.tsx` et filtres de dialogues dans `apps/desktop/src/main/main.ts`.
- **Nouvelle langue de correction** : `packages/spell/src/{dictionaries,grammar,thesaurus}.ts`, `apps/desktop/src/shared/ipc.cts`, `external` dans `apps/desktop/scripts/{build,dev}.mjs`, sélecteur dans `packages/editor-ui/src/Editor.tsx` et dépendance `dictionary-*` dans `packages/spell` et `apps/desktop`.
- **Nouvelle commande menu / IPC** : `apps/desktop/src/shared/ipc.cts` → `preload.cts` + `renderer/global.d.ts` → `main.ts` / `menu.ts` → `App.tsx`.

## Ne pas toucher

- `fixtures/corpus/` (25 fichiers `.docx` de non-régression) sans demande explicite.
- `fixtures/private/` (corpus privé ignoré par Git — ne jamais committer).
- `resources/fonts/` (polices Carlito et Noto Sans sous licences OFL / `CARLITO-LICENSE.txt` / `OFL.txt`).
- Fichiers `.env*` ou secrets éventuels hors dépôt (non utilisés par PageForge).

## État au 10/12/2026

- **Version** : `1.2.0` (build `3`) — **Parité visuelle 100 % Word (fusion DOM OOXML sans perte `raw-merge.ts`) + Palier 4 « Word Pro » + Release `1.2.0` signée/notarisée Apple & auto-updater 1-clic livrés** (préservation exacte `pPr`/`pBdr`/`rPr`/`rStyle`/`spacing`/`w`/`tblpPr`/`tcBorders`/`shd`/`vAlign`/`sectPr` `continuous`/en-têtes `first`-`even`/`w:br textWrapping clear`/U+2028/`<w:drawing>`/SmartArt `dataModelExt` relId/OLE `<w:object>`/VML `<w:pict>`/polices embarquées `.odttf`/`stylesWithEffects`/`customXml` tout en rejetant strictement VBA ; 31 fichiers Vitest / 295 tests + E2E Electron 20 scénarios ; benchmark 64 documents Word réels externes à 100,00 % pixel et encre).
- **Contrôles vérifiés le 10/12/2026** :
  - `pnpm lint` : vert (`eslint + packaging + CSP checks`).
  - `pnpm typecheck` : vert (6 projets workspace + `tsconfig.tools.json`).
  - `pnpm build` : vert (`main.js`, `preload.cjs`, bundle Vite avec code-splitting `react-vendor`/`prosemirror-vendor`/`ooxml-vendor` + `docx-worker.js` + polices TTF locales hors-ligne, 0 avertissement).
  - `pnpm test:unit` : Vitest **264 réussis / 31 ignorés opt-in** sur 295 (31 fichiers, incluant `packages/docx-io/test/raw-fidelity.test.ts` 3/3, `apps/desktop/test/fallback-pdf.test.ts` 3/3, `apps/desktop/test/updater.test.ts` 4/4, `packages/editor-ui/test/pm-bridge.test.ts` 5/5, `apps/desktop/test/main-security.test.ts` 5/5, `apps/desktop/test/pdf.test.ts` 8/8, et `tools/differential/test/corpus-equality.test.ts` 75/75 actifs avec 25/25 parités PDF LibreOffice vs corpus original).
  - `pnpm smoke` et `pnpm e2e` sur le binaire signé/notarisé `PageForge.app` v1.2.0 : `PAGEFORGE_SMOKE_OK` et **20/20 scénarios interactifs Electron réussis**.
  - Distribution signée & notarisée (`BUILD=3 ./scripts/distribute.sh` + `./scripts/publish.sh`) : `PageForge.app` et `PageForge-1.2.0-universal.dmg` acceptés par Gatekeeper (`spctl -a -vvv` : `source=Notarized Developer ID`, `TeamIdentifier=27UVP5RX47`, `CFBundleShortVersionString=1.2.0`, `CFBundleVersion=3`), `latest.json` et `SHA256SUMS.txt` publiés sur GitHub Releases `v1.2.0`.
  - `pnpm verify:libreoffice` (1/1), `pnpm --filter @pageforge/desktop smoke:recovery` (`recovery smoke passed`) et `pnpm audit --prod` (0 vulnérabilité) : verts.
- **Documentation** : les 7 documents obligatoires du standard v1.1 (`README.md`, `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/EXPLOITATION.md`, `docs/UTILISATION.md`, `docs/FORMAT-DONNEES.md`, `docs/TESTS.md`), les guides complémentaires et la capture d’interface `docs/apercu.png` sont à jour ; `check_docs.py --strict` renvoie `[OK]` (0 erreur).
