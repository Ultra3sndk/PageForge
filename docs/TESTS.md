# Tests — PageForge

> Mis à jour le 10/12/2026. Voir aussi [README](../README.md), [ARCHITECTURE](ARCHITECTURE.md), [EXPLOITATION](EXPLOITATION.md), [FORMAT-DONNEES](FORMAT-DONNEES.md), [COMPATIBILITY](COMPATIBILITY.md) et [UTILISATION](UTILISATION.md).

## Principe

La stratégie de vérification de PageForge combine cinq niveaux complémentaires afin de garantir la fidélité `.docx`, la parité PDF et la stabilité de la coque Electron :

1. **Contrôles statiques** (`pnpm lint`, `pnpm typecheck`) : ESLint TypeScript sans avertissement toléré (`--max-warnings=0`), règles d’isolation des couches (interdiction de `node:*`, `electron` et `@pageforge/spell` côté renderer/paquets purs), vérifications CSP et packaging `electron-builder`, et compilation stricte `tsc` sur l’ensemble du monorepo et `tools/`.
2. **Tests unitaires et d’intégration Vitest** (`pnpm test:unit`) : 31 fichiers (295 tests au total) couvrant le modèle pur (styles/thèmes, pagination `keepNext`, transformation de casse `Aa`, numérotation hiérarchique `1.1.1`, tri/styles de tableaux, champs `IF`/`STYLEREF`/formules tableau, recherche unitaire et stats étendues), la lecture/écriture OOXML et la **fusion DOM intelligente sans perte** (`raw-merge.ts` + `raw-fidelity.test.ts` 3/3 : `pBdr`/`rPr`/`tblpPr`/`tcBorders`/`shd`/`vAlign`/`sectPr` `continuous`/OLE/SmartArt/polices `.odttf`/U+2028/rejet VBA), les formats secondaires, le correcteur Hunspell + dictionnaire personnel, le **pont ProseMirror ↔ `DocumentModel` sans perte** (`pm-bridge.test.ts` 5/5 dont fusions verticales `vMerge` ↔ `rowspan`), le rendu SSR des composants React, les gardes de sécurité IPC `main`, le **moteur PDF autonome en repli** (`fallback-pdf.test.ts` 3/3), l’auto-updater (`updater.test.ts` 4/4), la récupération après incident et l’export PDF LibreOffice.
3. **Tests différentiels sur le corpus de non-régression** (`fixtures/corpus/*.docx`, 25 fichiers) : validation du schéma ECMA-376 `CT_SectPr`, relecture indépendante par `python-docx`, égalité stricte de 43 compteurs OOXML et des textes paragraphe par paragraphe, et parité de pagination PDF PageForge vs LibreOffice sur le `.docx` d’origine via `docxBytesToPdf` (sans aucune règle ni exception par nom de fichier).
4. **Tests smoke et E2E interactifs Electron** (`pnpm smoke`, `pnpm e2e`, `pnpm --filter @pageforge/desktop smoke:recovery`) : build complet (`esbuild` + `vite` + code-splitting `prosemirror-vendor` + Web Worker), démarrage réel d’Electron (`--smoke-test`), **20 scénarios interactifs E2E dans la vraie fenêtre Electron via CDP natif** (Paliers 1 à 4 « Word Pro » : saisie ProseMirror, formatage multi-paragraphes, annuler/rétablir, Hunspell + clic droit + dico perso, équation MathML, camembert SVG, filigrane, récupération `schemaVersion: 1`, colonnes + Plan, listes imbriquées `- ` + `Tab`, suivi temps réel `<ins>`/`<del>`, commentaire ancré + marge, règle graduée + taquets, éditeur styles & thèmes, palette équations + aperçu multi-pages + publipostage, pinceau/surlignage/exposant/césure, recherche `Aa`/stats, **marques `¶` + casse `Aa` + titres `1.1.1`**, **`Solidaire`/`Bordure §` + Mode Page en direct `.pf-live-page-break`**, **en-tête/pied éditables sur feuille `+ Page`**, et **tableaux Word Pro `En-tête`/`Insécable`/style saphir/fusion verticale `↓`**).
5. **Harnais opt-in externes** : conversion LibreOffice `.docx → .docx` (`PAGEFORGE_VERIFY_LIBREOFFICE=1`) et ouverture dans Microsoft Word via AppleScript (`PAGEFORGE_VERIFY_WORD=1`, fermeture ciblée par nom exact avec `saving no`, jamais `close every document` ni `killall`/`pkill`).

## Environnement de recette

| Élément | Valeur constatée au 10/12/2026 |
| --- | --- |
| Date de vérification | 10/12/2026 |
| Système | macOS 27.2.1 (`arm64`) |
| Version du projet | `pageforge@1.2.0` (build `3`) |
| Node.js / pnpm | Node `v22.23.4` (requis `>=22.19`), `pnpm 11.7.0` (`packageManager` : `pnpm@11.7.0`) |
| Runner & outils JS | Vitest `5.1.2`, TypeScript `6.0.3`, ESLint `10.16.0`, Electron `45.6.0`, Vite `8.4.1` |
| LibreOffice (`soffice`) | `LibreOffice 26.8.1.1` (`~/Applications/LibreOffice.app/Contents/MacOS/soffice`) |
| Python / lecteur tiers | Python `3.9.6`, venv `.cache/venv` avec `python-docx 1.2.0`, `pypdf 6.21.4` et `lxml 6.2.1` (`pdftotext` absent : repli automatique `pypdf`) |
| Corpus de non-régression | `fixtures/corpus/` — 25 fichiers `.docx` |

## Commandes

```bash
# Contrôles statiques (lint ESLint + CSP/packaging + typecheck monorepo & tools)
pnpm lint && pnpm typecheck

# Suite complète (Vitest + smoke démarrage Electron)
pnpm test

# Vitest seul (inclut les 29 tests PDF LibreOffice si soffice est installé)
pnpm test:unit

# Vitest rapide sans conversion LibreOffice
PAGEFORGE_VERIFY_LIBREOFFICE=0 pnpm test:unit

# Tests smoke & E2E Electron dédiés
pnpm smoke
pnpm e2e
pnpm --filter @pageforge/desktop smoke:recovery

# Harnais ciblés
pnpm verify:docx
pnpm verify:libreoffice
pnpm exec vitest run apps/desktop/test/pdf.test.ts
pnpm exec vitest run tools/differential/test/corpus-equality.test.ts

# Harnais Microsoft Word (macOS, opt-in uniquement)
PAGEFORGE_VERIFY_WORD=1 pnpm verify:word
PAGEFORGE_VERIFY_WORD=1 pnpm exec vitest run tools/differential/test/corpus-equality.test.ts
```

## Couverture

État des groupes exécutés et vérifiés le **10/12/2026** :

| # | Groupe | Fichiers | Contrôles principaux | Résultat (10/12/2026) |
| --- | --- | --- | --- | --- |
| 1 | Contrôle statique & packaging | `scripts/lint.mjs`, `eslint.config.js`, `tsconfig*.json` | ESLint `--max-warnings=0`, règles d’isolation, CSP, `electron-builder`, `tsc` (6 projets + `tools`) | Réussi (`lint: ok`, `typecheck` vert) |
| 2 | Modèle pur (`@pageforge/model`) | `packages/model/test/{document,outline-fields,revisions}.test.ts` | `schemaVersion`, `formatParagraphRange`, édition tableaux + fusion/scission/trame cellules, styles/thèmes (`basedOn`, CRUD), pagination multi-sections (`paginateDocument`), champs `IF`/`STYLEREF`/formules tableau, `replaceMatchInDocument`, `updateChart`, modèles intégrés, en-têtes/pieds, `documentStats` étendu, `resizeDrawing`, recherche Unicode, historique borné, OMML↔MathML, TdM, publipostage, révisions/LCS | 25 / 25 réussis |
| 3 | I/O OOXML (`@pageforge/docx-io`) | 13 fichiers dans `packages/docx-io/test/*.test.ts` | Aller-retour `.docx` + fusion DOM intelligente (`raw-fidelity.test.ts` : `pBdr`, `rPr`, `tblpPr`, `tcBorders`, `vAlign`, `continuous`, `br clear`, OLE, SmartArt, `.odttf`, U+2028), `EncryptedDocumentError`, filigrane VML WordArt, `CompatibilityReport` monotone, VBA `dropped`, XML invalide, DrawingML, champs mixtes `REF`, notes/commentaires, schéma `CT_SectPr` (25 corpus), anti-gel Word, smoke corpus | 90 / 90 réussis |
| 4 | Formats secondaires (`@pageforge/formats`) | `packages/formats/test/formats.test.ts` | Aller-retour `.txt`, `.md` (tableaux GFM), `.html` (assainissement XSS), `.rtf` (Unicode/CP1252 + tableaux `\trowd` aller-retour), `.odt` (tableaux) | 6 / 6 réussis |
| 5 | Correcteur (`@pageforge/spell`) | `packages/spell/test/spell.test.ts` | Hunspell FR/EN/DE, normalisation BCP-47, règles de grammaire multi-occurrences, synonymes dédupliqués, dictionnaire personnel | 6 / 6 réussis |
| 6 | Interface éditeur & ProseMirror (`@pageforge/editor-ui`) | `packages/editor-ui/test/{editor.test.tsx,pm-bridge.test.ts}` | Pont ProseMirror ↔ `DocumentModel` sans perte sur 5 corpus, listes imbriquées, révisions, commentaires sur mots, assainissement collage HTML ; rendu SSR `Editor`, `Ribbon`, `Ruler`, `MultiPagePreview`, `StyleEditorDialog`, `EquationPalette`, `NavigationPane`, `CommentMargin`, `ChartView` SVG ; garde-fou récursif `window.prompt` et `@pageforge/spell` | 9 / 9 réussis |
| 7 | Coque Electron (`@pageforge/desktop`) | `apps/desktop/test/{main-security,updater,fallback-pdf,recovery,pdf}.test.ts` | `PathAllowlist`, `classifyNavigationUrl`, validation IPC, `<userData>/user-dict.txt`, `<userData>/recent-files.json` ; auto-updater (`latest.json` HTTPS/SHA-256) ; moteur PDF autonome en repli (`fallback-pdf.test.ts`, invariant `PAGEFORGE_SOFFICE` strict) ; récupération `schemaVersion: 1` ; export PDF LibreOffice | 23 / 23 réussis (dont 5 LibreOffice) |
| 8 | Lecteur tiers `python-docx` | `tools/docx-verify/test/independent-reader.test.ts` | Relecture d’un `.docx` PageForge via `verify_roundtrip.py` | 1 / 1 réussi |
| 9 | Corpus différentiel & égalité OOXML / PDF | `tools/differential/test/{corpus,audit-corpus,corpus-equality}.test.ts` | 25 corpus : round-trip + `python-docx` + formats secondaires (`audit-corpus`), 43 compteurs OOXML + textes paragraphes + 25 parités PDF LibreOffice (`corpus-equality`) | 101 / 101 actifs réussis (27 Word opt-in + 1 LO `txt:Text` ignorés sans flag) |
| 10 | Harnais LibreOffice `.docx → .docx` | `tools/libreoffice/test/roundtrip.test.ts` | Ré-enregistrement headless `soffice --convert-to docx` + relecture texte | 1 / 1 réussi via `pnpm verify:libreoffice` |
| 11 | Harnais Microsoft Word | `tools/word/test/roundtrip.test.ts` (+ blocs opt-in `differential`) | Ouverture/ré-enregistrement Word via AppleScript (29 tests opt-in au total) | Non exécuté (opt-in `PAGEFORGE_VERIFY_WORD=1` requis) |
| 12 | Tests smoke & E2E Electron | `apps/desktop/scripts/{smoke,e2e,recovery-smoke}.mjs` | Build production + démarrage Electron (`PAGEFORGE_SMOKE_OK`) ; **20 scénarios interactifs Electron via CDP** (`pnpm e2e`) ; cycle complet `recovery.ts` | 3 / 3 réussis |

Bilan consolidé Vitest (31 fichiers, 295 tests) vérifié le 10/12/2026 :

- En exécution complète par défaut (`pnpm test`, avec LibreOffice présent) : **264 réussis**, 31 ignorés opt-in (2 LibreOffice opt-in `=1`, 29 Word opt-in `=1`) + smoke Electron `45.6.0` (`PAGEFORGE_SMOKE_OK`) validé sur le binaire signé/notarisé `PageForge.app` v1.2.0.
- Suite E2E interactive Electron (`pnpm e2e`) : **20 / 20 scénarios réussis** sur le binaire signé et notarisé `PageForge.app` v1.2.0.
- Benchmark réel hors dépôt (64 documents Microsoft Word réels) : **64 / 64 pages exactes (100,0 %)**, **100,00 %** de correspondance pixel et encre moyenne (PDF + ProseMirror), et **5 / 5** ouvertures directes dans Microsoft Word sans boîte de réparation avec parité exacte du nombre de pages.
- Harnais LibreOffice opt-in (`pnpm verify:libreoffice`) : **1 / 1 réussi**.
- Distribution signée & notarisée (`BUILD=3 ./scripts/distribute.sh`) : `codesign --verify --deep --strict`, `xcrun stapler validate` et `spctl -a -vvv` (`source=Notarized Developer ID`) réussis sur `PageForge.app` et `PageForge-1.2.0-universal.dmg`.

## Ce qui n’est pas couvert

- **Dialogues système natifs OS dans l’E2E** : les boîtes natives `dialog.showOpenDialog` / `showSaveDialog` ne sont pas pilotées par CDP (le flux d’autorisation `PathAllowlist` est testé unitairement dans `main-security.test.ts` et les interactions d’édition/IPC dans `pnpm e2e`).
- **Vérification Windows 11 (`x64`, 10/12/2026)** :
  - Environnement : Windows 11 `x64`, Node `v24.13.1`, `pnpm 11.7.0`, Python `3.15.1` (`.cache/venv/Scripts/python.exe` avec `python-docx 1.2.0`, `pypdf 7.3.1`, `lxml 6.2.1`), LibreOffice absent (repli PDF autonome actif).
  - Contrôles statiques : `pnpm lint` (`lint: ok` via `node node_modules/eslint/bin/eslint.js`) et `pnpm typecheck` verts.
  - Suite Vitest (`pnpm test:unit`) : **29 fichiers / 234 tests réussis** (+ 1 test de non-régression packaging Windows `apps/desktop/test/package.test.ts`), 0 échec, 61 ignorés (tests LibreOffice & Word opt-in).
  - Smoke & E2E Electron : `pnpm smoke` (`PAGEFORGE_SMOKE_OK`), `smoke:recovery`, `pnpm e2e` (**20 / 20 scénarios interactifs Electron**), et `PageForge.exe --smoke-test` sur le binaire empaqueté réussis.
  - Packaging Windows (`pnpm package:win`, non signé) : `PageForge-1.2.0-x64-Setup.exe` (**118,0 Mo**) et `PageForge-1.2.0-x64-Portable.exe` (**107,4 Mo**) construits distinctement sans collision de nom.
- **Vérification Linux** : les installateurs Linux (`AppImage`/`deb`) n’ont pas encore été rejoués sur un poste Linux.
- **Tests Microsoft Word en exécution standard** : désactivés par défaut (`PAGEFORGE_VERIFY_WORD=1` requis) pour ne pas interférer avec une session Word ouverte.
- **Extraction PDF par `pdftotext` (Poppler)** : sur cette machine `pdftotext` n’est pas installé ; `apps/desktop/test/pdf.test.ts` bascule automatiquement sur `pypdf` du venv `.cache/venv`.
- **Déchiffrement de documents `.docx` protégés par mot de passe et objets OLE complexes** : les `.docx` chiffrés sont désormais détectés explicitement (`EncryptedDocumentError`), mais leur déchiffrement reste hors périmètre.

## Rejouer la recette manuellement

1. **Préparer l’environnement** :
   ```bash
   pnpm install
   pnpm setup:verify
   ```
   Vérifier que LibreOffice (`soffice`) est installé (ou exporter `PAGEFORGE_SOFFICE`).
2. **Exécuter les contrôles automatisés** :
   ```bash
   pnpm lint && pnpm typecheck && pnpm test
   pnpm --filter @pageforge/desktop smoke:recovery
   ```
3. **Vérifier manuellement l’application desktop** :
   - Lancer `pnpm dev` et vérifier l’ouverture de la fenêtre sans erreur dans la console.
   - Ouvrir un fichier du corpus (ex. `fixtures/corpus/05-notes-commentaires.docx` ou `11-rapport-long.docx`) via **Fichier → Ouvrir…** et contrôler l’affichage du texte, des notes (panneau **Révisions**) et l’absence de perte inattendue dans la barre d’état.
   - Modifier un paragraphe, lancer **Orthographe** (`FR`), vérifier le retour dans la barre d’état.
   - Ouvrir le panneau **Outils**, insérer une équation (`E = mc^2`) et un graphique barre, puis enregistrer sous un nouveau `.docx` et le rouvrir.
   - Lancer **Fichier → Exporter PDF…**, ouvrir le PDF généré et vérifier les accents, la pagination et les signets.
   - Attendre plus de 20 s après une modification non enregistrée, tuer le processus brutalement puis relancer `pnpm dev` pour vérifier la boîte de récupération au démarrage.

## Checklist de non-régression

- [ ] `pnpm lint` renvoie `lint: ok (eslint + packaging + CSP checks)` avec 0 avertissement.
- [ ] `pnpm typecheck` passe sur les 6 paquets workspace et `tsconfig.tools.json`.
- [ ] `pnpm test` passe intégralement (Vitest + `PAGEFORGE_SMOKE_OK`).
- [ ] `pnpm --filter @pageforge/desktop smoke:recovery` affiche `pageforge: recovery smoke passed`.
- [ ] `tools/differential/test/corpus-equality.test.ts` valide les 25 fichiers du corpus (43 compteurs OOXML, textes `python-docx`, schéma `CT_SectPr` et parité PDF LibreOffice).
- [ ] Aucun test PDF n’introduit de règle ou d’exception basée sur un nom de fichier du corpus.
- [ ] Les tests Word (`PAGEFORGE_VERIFY_WORD=1`) ne ferment que les documents ouverts par le harnais, par nom exact et avec `saving no`.
- [ ] `python3 /Volumes/X/work/_standards/check_docs.py --project /Volumes/X/work/pageforge --strict` ne signale aucune erreur documentaire.

## Références

- [Architecture](ARCHITECTURE.md)
- [Format des données](FORMAT-DONNEES.md)
- [Compatibilité](COMPATIBILITY.md)
- [Exploitation](EXPLOITATION.md)
- [Guide utilisateur](UTILISATION.md)
- [Guide développeur](developpeur/README.md)
