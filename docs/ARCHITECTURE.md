# Architecture — PageForge

> Mis à jour le 10/12/2026. Voir aussi [README](../README.md), [FORMAT-DONNEES](FORMAT-DONNEES.md), [COMPATIBILITY](COMPATIBILITY.md), [EXPLOITATION](EXPLOITATION.md), [UTILISATION](UTILISATION.md), [TESTS](TESTS.md) et [developpeur/README.md](developpeur/README.md).

## Principe

PageForge est un traitement de texte desktop multi-OS (macOS, Windows 11, Linux) organisé en monorepo `pnpm` autour d’un **modèle documentaire pur** (`DocumentModel`) qui constitue l’unique source de vérité. Les entrées/sorties OOXML (`.docx`), les formats secondaires, l’interface d’édition React, le correcteur orthographique Hunspell et l’export PDF LibreOffice sont strictement découplés afin de garantir la fidélité aller-retour, la testabilité hors Electron et l’isolation de sécurité du renderer.

## Schéma d’ensemble

```mermaid
flowchart LR
  subgraph Desktop["@pageforge/desktop (Electron)"]
    MAIN["Processus main : disque atomique, menus, recovery, impression, spell Hunspell, export PDF"]
    PRE["Preload sandboxe (window.pageforge)"]
    REN["Renderer React (App.tsx + @pageforge/editor-ui)"]
    MAIN <-->|IPC| PRE
    PRE <--> REN
  end

  REN --> DOCX["@pageforge/docx-io (readDocument, writeDocument, CompatibilityReport, validateDocxSchema)"]
  REN --> FMT["@pageforge/formats (txt, md, html, rtf, odt)"]
  REN --> SPELLB["@pageforge/spell/browser (thesaurus + regles de grammaire)"]
  DOCX --> MODEL["@pageforge/model (DocumentModel : source de verite)"]
  FMT --> MODEL
  REN --> MODEL

  MAIN --> SPELLN["@pageforge/spell/node (nspell + dictionnaires FR/EN/DE)"]
  MAIN -->|".docx temporaire + UserInstallation isole"| LO["LibreOffice headless (soffice writer_pdf_Export + verrou pageforge-soffice.lock)"]
  LO --> PDF["Fichier .pdf"]
  MAIN --> UD["userData/recovery (recovery.json + journal-*.bin)"]
  TOOLS["Harnais tools/ (docx-verify, libreoffice, word, differential)"] -.-> DOCX
  TOOLS -.-> LO
```

## Composants

| Couche | Paquet | Responsabilité | Interdits (vérifiés par ESLint) |
| --- | --- | --- | --- |
| Modèle | `@pageforge/model` | Blocs, runs, styles/thèmes (`styles.ts`), pagination multi-pages (`pagination.ts`), sections, drawings, notes, commentaires, révisions, champs, publipostage, comparaison LCS, OMML↔MathML, historique | `node:*`, `electron`, DOM |
| Fichiers Word | `@pageforge/docx-io` | Parseur/sérialiseur DOM OOXML (`@xmldom/xmldom` + `fflate`, `<w:tabs>` inclus), DrawingML, charts, validation `CT_SectPr`, `CompatibilityReport` | `node:*`, `electron` (hors tests) |
| Autres formats | `@pageforge/formats` | Lecture/écriture `.txt`, `.md`, `.html` (assaini), `.rtf`, `.odt` | `node:*`, `electron` |
| Orthographe | `@pageforge/spell` | `/node` : Hunspell (`nspell` + `dictionary-{fr,en,de}`) ; `/browser` : thésaurus et heuristiques de grammaire | Le renderer ne doit jamais importer `/node` ni la racine `@pageforge/spell` |
| Interface | `@pageforge/editor-ui` | Moteur **ProseMirror** + pont sans perte (`pm/{schema,bridge,plugins,ProseMirrorEditor}`), `Editor`, `Ribbon`, `Ruler`, `MultiPagePreview`, `StyleEditorDialog`, `EquationPalette`, `DocumentStatsDialog`, `NavigationPane`, `CommentMargin`, `ChartView`, `ReviewsPanel`, `ToolsPanel`, `PromptDialog`, `CommandPalette` | `node:*`, `electron`, `@pageforge/spell`, `window.prompt` |
| Coque desktop | `@pageforge/desktop` | Fenêtre Electron, menus natifs (modèles, récents, mises à jour `Cmd+U`), dialogues OS, `open-file`, écriture atomique, liste blanche de chemins & dossiers (`PathAllowlist` + export lot publipostage), récupération crash, IPC `spellCheck`, export PDF LibreOffice, mise à jour automatique 1-clic (`updater.ts`) | Décider du contenu documentaire |

### Règles d’architecture invariantes

- **Règle de propriété** : `DocumentModel` possède tout ce que l’éditeur ne représente pas visuellement (champs complexes, `rawXml`, `opaqueParts`, `rPrChangeXml`, `pPrChangeXml`, sections multiples). Une modification dans l’UI synchronise uniquement le texte des paragraphes modifiés (`updateParagraphTextPreservingRuns`) sans effacer les structures non affichées.
- **Règle d’honnêteté** : toute perte ou dégradation est mesurée dans un `CompatibilityReport` monotone (`dropped > degraded > preserved`).
- **Règle des macros** : aucune exécution ni réécriture de VBA (`vbaProject` → `dropped: macros`).
- **Règle du correcteur** : les dictionnaires Hunspell sont chargés paresseusement à la demande uniquement dans le processus main (`@pageforge/spell/node`), jamais dans le bundle renderer.

## Flux principal

1. **Ouverture** : l’utilisateur choisit un fichier via `window.pageforge.pickOpen()` (dialogue natif Electron) ; le processus main enregistre le chemin dans `authorizedPaths` et renvoie les octets au renderer (`App.tsx`).
2. **Désérialisation** : selon l’extension, le renderer appelle `readDocument` (`.docx`) ou le lecteur correspondant de `@pageforge/formats` (`.odt`, `.rtf`, `.md`, `.html`, `.txt`), obtient un `DocumentModel` et, pour `.docx`, un `CompatibilityReport` résumé dans la barre d’état.
3. **Édition** : `@pageforge/editor-ui` maintient une pile `HistoryState` (bornée à 100 états, clonage léger partageant les chaînes base64 `media` et `opaqueParts`). Les modifications de texte et commandes de barre d’outils / panneaux **Révisions** et **Outils** produisent un nouveau `DocumentModel` immuable.
4. **Correcteur** : le clic sur **Orthographe** appelle `window.pageforge.spellCheck({ text, locale })` côté main (`@pageforge/spell/node`), affiche les fautes soulignées et une barre de suggestions cliquables (avec ajout persistant au dictionnaire `<userData>/user-dict.txt` via `pageforge:add-user-word`) et consulte localement `lookupSynonyms` (`@pageforge/spell/browser`).
5. **Récupération automatique** : toutes les 20 secondes lorsque le document est modifié (`dirty`), le renderer sérialise le document courant hors thread UI via le Web Worker `apps/desktop/src/renderer/docx-worker.ts` (avec repli synchrone si indisponible) et envoie les octets au main (`pageforge:autosave`), qui écrit `journal-*.bin` puis `recovery.json` (`schemaVersion: 1`) de façon atomique et purge les anciens journaux.
6. **Enregistrement** : `Cmd/Ctrl+S` force d’abord `flushDomEdits()`, sérialise via `writeDocument` ou `@pageforge/formats`, puis invoque `saveFile` / `saveText`. Le main vérifie `authorizedPaths`, écrit atomiquement (`writeFileAtomic` + `fsync` + `rename`) et purge le journal de récupération.
7. **Export PDF** : le renderer appelle `writeDocument(document)` puis envoie les octets `.docx` au main via `pageforge:export-pdf`. `apps/desktop/src/main/libreoffice-pdf.ts` acquiert le verrou fichier `<tmpdir>/pageforge-soffice.lock`, lance `soffice --headless --convert-to pdf:writer_pdf_Export:…` et retourne `{ ok: true, bytes, engine: 'libreoffice' }`. Si LibreOffice n’est pas installé (et que `PAGEFORGE_SOFFICE` n’est pas explicitement défini vers un chemin invalide), `apps/desktop/src/main/fallback-pdf.ts` prend le relais automatiquement : il génère un HTML5 paginé assaini via `paginateDocument`, le rend en PDF vectoriel dans une fenêtre Electron cachée sandboxée (`javascript: false`) et renvoie `{ ok: true, bytes, engine: 'builtin' }`. L’écriture finale du `.pdf` passe `clearRecovery: false` afin de ne pas effacer le journal d’un document encore non enregistré.

## Modèle de données

`DocumentModel` regroupe les métadonnées (`meta`), les styles et `docDefaults`, les 13 types de blocs du corps (`paragraph`, `table`, `image`, `shape`, `textBox`, `pageBreak`, `sectionBreak`, `toc`, `index`, `crossRef`, `formField`, `equation`, `chart`), les sections (`pageSetup`, en-têtes/pieds par défaut, première page et pages paires), les notes (`footnotes`, `endnotes`), les `comments`, les `revisions`, les `media` (base64), la numérotation, le publipostage et les `opaqueParts`.

Le contrat détaillé des structures, schémas OOXML, règles de validation et canaux IPC est documenté dans [FORMAT-DONNEES.md](FORMAT-DONNEES.md).

## DrawingML, en-têtes, notes, champs et OMML

- **DrawingML et graphiques** : images, formes et zones de texte (`wp:inline` / `wp:anchor`, habillages Word, `mc:AlternateContent`). Les graphiques écrivent `word/charts/chartN.xml`, leurs relations et `c:chart` dans un `w:drawing`. Les images présentes dans les en-têtes/pieds disposent de leurs propres fichiers de relations `word/_rels/headerN.xml.rels` / `footerN.xml.rels`.
- **Sections** : `w:sectPr` (inline sur paragraphe et final sur `w:body`) émis dans l’ordre strict ECMA-376 `CT_SectPr`, validé par `validateDocxSchema`.
- **Notes et commentaires** : parties `footnotes.xml`, `endnotes.xml`, `comments.xml` avec émission défensive des parties notes lorsque `word/settings.xml` opaque déclare `footnotePr`/`endnotePr` (évite le gel de Word).
- **Champs et équations** : `w:fldChar` + `w:instrText` et `w:fldSimple` (`TOC`, `INDEX`, `REF`, `PAGE`, `NUMPAGES`, `MERGEFIELD`, `DATE`, `FORM*`) sans fusion du texte hors champ dans les résultats ; équations converties entre syntaxe linéaire, OMML (`m:oMath`) et MathML (`ommlToMathMl`, y compris fractions, racines, `m:nary` Σ/∫ et matrices `m:m`).

## Processus Electron et frontières de sécurité

- **Main** (`apps/desktop/src/main/`) : fenêtre `BrowserWindow` avec `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` ; gardes de sécurité isolés et testés dans `security.ts` (`PathAllowlist`, `classifyNavigationUrl`, validation IPC) ; dictionnaire personnel dans `user-dict.ts` (`<userData>/user-dict.txt`) ; écriture atomique ; récupération confinée (`schemaVersion: 1`) ; correcteur Hunspell ; export PDF LibreOffice ; mise à jour 1-clic sécurisée (`updater.ts` : manifeste HTTPS `latest.json`, vérification SHA-256 et `codesign --verify --deep --strict` + `Identifier=com.pageforge.app` + `TeamIdentifier=27UVP5RX47` avant remplacement).
- **Preload** (`apps/desktop/src/preload/preload.cts`) : pont minimal `contextBridge.exposeInMainWorld('pageforge', bridge)` compilé en CommonJS (`esbuild`) à partir du contrat partagé `apps/desktop/src/shared/ipc.cts`.
- **Renderer** (`apps/desktop/src/renderer/`) : application React bundlée par Vite (`base: './'`, code-splitting vendor/OOXML + Web Worker `docx-worker.ts`) avec polices locales (`resources/fonts/Carlito-*.ttf`, `NotoSans-Regular.ttf`) et en-tête CSP strict (`default-src 'self'; script-src 'self'; worker-src 'self'`, sans `unsafe-eval` ni CDN externe).

## Décisions et limites

- **Export PDF via LibreOffice + moteur intégré en repli** : LibreOffice `writer_pdf_Export` reste le chemin prioritaire pour la parité exacte avec le corpus OOXML ; en l’absence de LibreOffice sur le poste utilisateur, `fallback-pdf.ts` fournit un export PDF vectoriel autonome sans installation tierce.
- **Exclusion des macros VBA, des `.docx` chiffrés et des objets OLE/ActiveX** : choix de sécurité délibéré (`vbaProject` → `dropped: macros` ; fichiers chiffrés OLE/CFBF rejetés explicitement via `EncryptedDocumentError`).
- **Traitement mono-utilisateur hors ligne** : la collaboration temps réel et le stockage cloud sont hors périmètre.
- **Dégradations assumées** : filigrane image (`kind: 'image'` signalé `degraded: watermark` ; les filigranes texte émettent du VML WordArt natif préservé aller-retour), habillage `wrapPolygonal` approximé vers `square`/`tight`.
- **Rendu éditeur** : l’édition repose sur **ProseMirror** (`packages/editor-ui/src/pm/`) relié à `DocumentModel` par un pont bidirectionnel sans perte (`documentToPm`/`pmToDocument`) conservant à l’identique les objets `Paragraph`/`Table` non modifiés (`bodyXml`, `pPrRawXml`, `rawRels`, `sectionEndIndex`), avec NodeViews React Portal pour les blocs riches (SVG `ChartView`, MathML, images/formes/zones redimensionnables), `prosemirror-tables`, suivi des modifications temps réel (`revisionIns`/`revisionDel`), décorations orthographiques non intrusives, collage HTML assaini, commentaires ancrés en marge (`CommentMargin`), règle graduée interactive (`Ruler`), éditeur de styles/thèmes (`StyleEditorDialog`), palette visuelle d’équations (`EquationPalette`) et mode d’aperçu WYSIWYG multi-pages (`MultiPagePreview` + `paginateDocument`).

## Points d’extension

- **Nouveau type de bloc documentaire** : ajouter le type dans `packages/model/src/types.ts` et ses helpers purs dans `packages/model/src/`, implémenter lecture/écriture OOXML dans `packages/docx-io/src/{read,write}.ts`, le rendu/contrôle UI dans `packages/editor-ui/src/`, les conversions dans `packages/formats/src/`, et les tests associés.
- **Nouveau format d’import/export** : ajouter un module dans `packages/formats/src/`, l’exporter dans `packages/formats/src/index.ts`, puis le brancher dans `apps/desktop/src/renderer/App.tsx` et les filtres de `apps/desktop/src/main/main.ts`.
- **Nouvelle langue de correction** : ajouter le paquet `dictionary-<lang>` dans `packages/spell/package.json` et `apps/desktop/package.json`, l’enregistrer dans `LOCALE_PACKAGES` (`packages/spell/src/dictionaries.ts`), `GRAMMAR_RULES` (`packages/spell/src/grammar.ts`), `SYNONYMS` (`packages/spell/src/thesaurus.ts`), `SpellLocale` (`apps/desktop/src/shared/ipc.cts`), la liste `external` des scripts `build.mjs`/`dev.mjs` et le sélecteur de `Editor.tsx`.
- **Nouveaux contrôles de non-régression** : enrichir `tools/differential/src/ooxml_stats.py` et `tools/differential/test/corpus-equality.test.ts` (toujours par contenu du modèle ou compteurs OOXML génériques, jamais par nom de fichier).

## Vérification

| Harnais | Rôle |
| --- | --- |
| ESLint + `scripts/lint.mjs` + `tsc` | Isolation des couches, CSP, packaging, typage strict |
| Vitest (`packages/*`, `apps/desktop`) | Tests unitaires modèle, OOXML, formats, Hunspell, SSR éditeur, récupération, export PDF |
| `pnpm smoke` / `pnpm e2e` / `smoke:recovery` | Build production + démarrage Electron (`PAGEFORGE_SMOKE_OK`) + 20 scénarios interactifs Electron via CDP natif + module récupération |
| `tools/docx-verify` | Relecture indépendante via `python-docx` |
| `tools/libreoffice` | Conversion headless `soffice --convert-to docx` |
| `tools/word` | Ouverture/ré-enregistrement Microsoft Word via AppleScript (opt-in `PAGEFORGE_VERIFY_WORD=1`) |
| `tools/differential` | Corpus 25 `.docx`, 43 compteurs OOXML égaux, textes paragraphes, parité PDF LibreOffice |

## Références

- [Format des données](FORMAT-DONNEES.md)
- [Compatibilité](COMPATIBILITY.md)
- [Exploitation](EXPLOITATION.md)
- [Tests](TESTS.md)
- [Guide utilisateur](UTILISATION.md)
- [Guide développeur](developpeur/README.md)
