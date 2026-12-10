# Format des données — PageForge

> Mis à jour le 10/12/2026. Contrat des données, des formats de fichiers, du stockage de récupération et de l’interface IPC. Voir aussi [ARCHITECTURE](ARCHITECTURE.md), [COMPATIBILITY](COMPATIBILITY.md), [EXPLOITATION](EXPLOITATION.md), [UTILISATION](UTILISATION.md) et [TESTS](TESTS.md).

## Résumé

PageForge s’appuie sur un modèle canonique pur en mémoire (`DocumentModel`, défini dans `packages/model/src/types.ts`), sérialisable en JSON sans objet `Date`, sans `Buffer` Node et sans nœud DOM. Les échanges disque reposent principalement sur le format ouvert **OOXML WordprocessingML / DrawingML (`.docx`, ECMA-376)** accompagné d’un rapport de fidélité structuré (`CompatibilityReport`), complété par cinq formats secondaires (`.odt`, `.rtf`, `.md`, `.html`, `.txt`), un export `.pdf` (LibreOffice prioritaire + moteur PDF autonome en repli `fallback-pdf.ts`), un manifeste de mise à jour (`latest.json`) et deux contrats locaux (journal de récupération crash et bus IPC Electron `window.pageforge`).

## Exemples

### Modèle documentaire minimal (`DocumentModel`)

```json
{
  "schemaVersion": 1,
  "meta": {
    "title": "Compte rendu",
    "author": "Ada",
    "language": "fr-FR"
  },
  "styles": [
    {
      "id": "Normal",
      "name": "Normal",
      "outlineLevel": 0,
      "run": {
        "font": "Calibri",
        "sizePt": 11
      }
    },
    {
      "id": "Heading1",
      "name": "Heading 1",
      "basedOn": "Normal",
      "outlineLevel": 1,
      "run": {
        "font": "Calibri",
        "sizePt": 16,
        "bold": true
      },
      "spacing": {
        "before": 240,
        "after": 120
      }
    }
  ],
  "body": [
    {
      "type": "paragraph",
      "styleId": "Heading1",
      "runs": [
        {
          "text": "Introduction"
        }
      ]
    },
    {
      "type": "paragraph",
      "styleId": "Normal",
      "runs": [
        {
          "text": "Texte en "
        },
        {
          "text": "gras",
          "bold": true
        }
      ]
    }
  ],
  "sections": [
    {
      "pageSetup": {
        "widthTwips": 11906,
        "heightTwips": 16838,
        "orientation": "portrait",
        "margins": {
          "top": 1440,
          "right": 1440,
          "bottom": 1440,
          "left": 1440
        }
      }
    }
  ],
  "footnotes": [],
  "endnotes": [],
  "comments": [],
  "revisions": [],
  "media": []
}
```

### Rapport de compatibilité (`CompatibilityReport`)

```json
{
  "preserved": [
    "paragraphs",
    "runs",
    "styles",
    "tables",
    "pageSetup"
  ],
  "degraded": [
    "images"
  ],
  "dropped": [
    "macros"
  ],
  "parts": [
    "[Content_Types].xml",
    "_rels/.rels",
    "docProps/core.xml",
    "word/_rels/document.xml.rels",
    "word/document.xml",
    "word/styles.xml",
    "word/vbaProject.bin"
  ]
}
```

### Manifeste de récupération (`<userData>/recovery/recovery.json`)

```json
{
  "schemaVersion": 1,
  "file": "journal-m8x2k9-1.bin",
  "name": "rapport.docx",
  "documentPath": "/Users/exemple/Documents/rapport.docx",
  "savedAt": "2026-12-03T06:20:00.000Z"
}
```

### Options du filtre PDF LibreOffice (`writer_pdf_Export`)

```json
{
  "ExportBookmarks": true,
  "ExportNotes": false,
  "UseTaggedPDF": true,
  "ExportLinksRelativeFsys": false,
  "EmbedStandardFonts": true
}
```

## Schémas

### 1. Racine `DocumentModel` (`packages/model/src/types.ts`)

| Champ | Type | Obligatoire | Description |
| --- | --- | --- | --- |
| `schemaVersion` | `number` | Non | Version additive du schéma (`DOCUMENT_SCHEMA_VERSION = 1`) |
| `meta` | `DocumentMeta` | Oui | Métadonnées (`title`, `author`, `createdIso`, `modifiedIso`, `subject`, `keywords`, `language`) |
| `styles` | `StyleDefinition[]` | Oui | Styles paragraphe, caractère et tableau (`id`, `name`, `basedOn`, `kind`, `run`, `align`, `spacing`, `indent`, `outlineLevel`, `keepNext`, `keepLines`, `widowControl`) |
| `docDefaults` | `DocDefaults` | Non | Valeurs par défaut issues de `word/styles.xml` (`w:docDefaults`) |
| `body` | `Block[]` | Oui | Séquence ordonnée des blocs du corps |
| `sections` | `Section[]` | Oui | Sections de mise en page (`pageSetup`, `header`/`footer`, variantes `First` et `Even`, `titlePage`, `differentOddEven`) |
| `footnotes` | `Note[]` | Oui | Notes de bas de page (`id`, `blocks`) |
| `endnotes` | `Note[]` | Oui | Notes de fin (`id`, `blocks`) |
| `comments` | `Comment[]` | Oui | Commentaires (`id`, `author`, `dateIso`, `blocks`, `startBlock`, `endBlock`, `done`, `parentId`) |
| `revisions` | `Revision[]` | Oui | Modifications suivies (`id`, `kind`: `insert`/`delete`/`format`, `author`, `dateIso`, `blockIndex`, `text`, `status`, `rawXml`) |
| `media` | `MediaItem[]` | Oui | Binaires médias encodés en base64 (`id`, `contentType`, `dataBase64`, `extension`, `packagePath`) |
| `trackChanges` | `boolean` | Non | Indique l’affichage/activation du suivi des modifications |
| `mailMerge` | `MailMerge` | Non | Source de publipostage (`fields`, `records`, `activeRecord`) |
| `indexMarks` | `IndexMark[]` | Non | Marques d’index XE (`id`, `term`, `subTerm`, `blockIndex`) |
| `formsProtected` | `boolean` | Non | Verrouillage formulaires informatif |
| `numberingAbstracts` | `NumberingAbstract[]` | Non | Définitions abstraites issues de `word/numbering.xml` |
| `numberingInstances` | `NumberingInstance[]` | Non | Instances `numId → abstractId` de `word/numbering.xml` |
| `opaqueParts` | `Array<{ path, dataBase64, contentType? }>` | Non | Parties OOXML préservées à l’identique pour la fidélité aller-retour |

### 2. Blocs (`Block`) et unités

Les 13 variantes de `Block` dans `DocumentModel.body` sont : `paragraph`, `table`, `image`, `shape`, `textBox`, `pageBreak`, `sectionBreak`, `toc`, `index`, `crossRef`, `formField`, `equation`, `chart`.

- **Paragraphe (`Paragraph`)** : contient `runs: Run[]` (texte, formatage caractère dont `bold`, `italic`, `underline`, `strike`, `doubleStrike`, `shading`, `caps`, `smallCaps`, `vertAlign`, `highlight`, `font`, `sizePt`, `color`, `link`, `field`, `fieldResult`, `noteRef`, `commentRef`, `bookmarkStart`/`bookmarkEnd`, `revisionId`, `rPrChangeXml`, `drawing`, `rawXml`, `opaqueBlock`, `rawRels`), plus style, alignement, retraits, espacements (`before`/`after`/`line`), bordures (`border?: 'none' | 'bottom' | 'box' | 'left-accent'`, sérialisées en `<w:pBdr>`), trame (`shading?: string`, `<w:shd>`), contrôle pagination (`keepNext`, `keepLines`, `widowControl`), taquets de tabulation (`tabs?: TabStop[]` avec `{ posTwips, align: 'left' | 'center' | 'right' | 'decimal', leader? }`, sérialisés en `<w:tabs><w:tab …/></w:tabs>`), marqueur de liste, signets, légende, `sectionEndIndex`, révision de marque de paragraphe et fragments bruts `bodyXml`/`pPrRawXml`.
- **Tableau (`Table`)** : lignes/cellules (`TableRow` avec `isHeader` → `<w:tblHeader/>` et `cantSplit` → `<w:cantSplit/>` ; `TableCell` avec `colSpan`, `rowSpan`, `vMerge: 'restart' | 'continue'`, `shading`, `widthTwips`), largeurs de colonnes (`columnWidthsTwips`), style (`styleId`) et bordures (`borderStyle?: 'grid' | 'outer' | 'horizontal' | 'header' | 'none'`, `borderColor`, `borderSizePt`, `borderKind: 'single' | 'double' | 'dashed' | 'dotted'`, sérialisés en `<w:tblBorders>`).
- **Unités de mesure** :
  - **Twips** (`1/20` de point, `1440 twips = 1 pouce = 2,54 cm`) : format de page (`DEFAULT_PAGE_SETUP` A4 = `11906 × 16838` twips), marges (`1440` twips par défaut), retraits, largeurs de tableaux/cellules, colonnes, `docGridLinePitch`.
  - **EMU** (`914 400 EMU = 1 pouce`, `1 px à 96 dpi = 9 525 EMU`) : géométrie DrawingML (`DrawingGeometry`, `DrawingPosition`, `distEmu`).
  - **Couleurs** : hexadécimal sRGB sur 6 caractères **sans** `#` (ex. `000000`, `C41E3A`).
  - **Dates** : chaînes ISO 8601 (`dateIso`, `createdIso`, `modifiedIso`, `savedAt`), jamais d’objets JavaScript `Date`.

### 3. Rapport de compatibilité (`CompatibilityReport`, `packages/docx-io/src/report.ts`)

| Champ | Type | Obligatoire | Description |
| --- | --- | --- | --- |
| `preserved` | `ReportFeature[]` | Oui | Fonctionnalités préservées sans dégradation constatée |
| `degraded` | `ReportFeature[]` | Oui | Fonctionnalités converties avec perte partielle ou approximation |
| `dropped` | `ReportFeature[]` | Oui | Fonctionnalités ignorées ou rejetées (ex. `macros`) |
| `parts` | `string[]` | Oui | Chemins des parties ZIP inspectées ou produites |

Les 21 identifiants `ReportFeature` stables sont : `paragraphs`, `runs`, `styles`, `alignment`, `lists`, `tables`, `images`, `headersFooters`, `pageSetup`, `watermark`, `footnotes`, `endnotes`, `comments`, `trackedChanges`, `fields`, `toc`, `hyperlinks`, `macros`, `embeddedObjects`, `themes`, `otherParts`. Aucune phrase localisée ne vit dans cette couche.

### 4. Archive `.docx` (OOXML)

Une archive `.docx` lue ou écrite par `@pageforge/docx-io` (`fflate` + DOM `@xmldom/xmldom`) comprend :

| Partie ZIP | Rôle |
| --- | --- |
| `[Content_Types].xml`, `_rels/.rels` | Manifeste des types MIME et relations racine |
| `word/document.xml`, `word/_rels/document.xml.rels` | Corps WordprocessingML, sections `w:sectPr`, DrawingML, OMML `m:oMath`, champs, révisions, relations |
| `word/styles.xml`, `word/numbering.xml` | Styles, `w:docDefaults` et listes numérotées/puces (ou partie opaque conservée) |
| `word/headerN.xml`, `word/footerN.xml` + `word/_rels/headerN.xml.rels` / `footerN.xml.rels` | En-têtes et pieds par section (défaut, première page, pages paires) et leurs images/liens |
| `word/footnotes.xml`, `word/endnotes.xml`, `word/comments.xml` (+ `.rels`) | Notes de bas de page, notes de fin, commentaires |
| `word/media/*`, `word/charts/chartN.xml`, `word/embeddings/*` | Médias binaires et graphiques DrawingML (`c:chart`) |
| `word/settings.xml`, `word/fontTable.xml`, `word/webSettings.xml`, `word/theme/theme1.xml`, `word/commentsExtended.xml`, `word/commentsIds.xml`, `word/people.xml` | Parties préservées en `opaqueParts` lors d’un aller-retour |
| `docProps/core.xml`, `docProps/app.xml` | Métadonnées titre, auteur, dates, nom d’application |

### 5. Formats secondaires (`@pageforge/formats`)

| Format | Encodage / conteneur | Contrat lecture | Contrat écriture |
| --- | --- | --- | --- |
| `.txt` | UTF-8 | 1 ligne = 1 paragraphe | Paragraphes séparés par `\n` |
| `.md` | UTF-8 | Titres ATX (`#`–`######`, mappés `Heading1`–`Heading3`), `***`/`**`/`*`/`_`, code inline, listes, liens, tableaux GFM | Titres ATX (niveaux 1–6), gras/italique, listes, liens, tableaux GFM |
| `.html` / `.htm` | UTF-8 | `h1`–`h6`, `p`, `ul`/`ol`/`li`, `table` (`colspan`), `hr`, `strong`/`b`/`em`/`i`/`u`/`a`/`br` ; assainissement XSS actif | Document HTML5 complet (`<!DOCTYPE html>…`) avec listes regroupées, tableaux et attributs `data-*` |
| `.rtf` | ASCII + échappements `\uN` / Windows-1252 `\'xx` | Groupes et destinations ignorées (`fonttbl`, `stylesheet`, `pict`…), `\pard`, `\b`/`\i`/`\ul`, `\uN` avec `\uc`, Windows-1252, tableaux (`\trowd`/`\intbl`/`\cell`/`\row`), `\page` | En-tête `\rtf1\ansi\ansicpg1252\deff0\uc1`, police Calibri, paragraphes `\par`, sauts `\page`, tableaux `\trowd\trleft0\cellx…\intbl…\cell\row` |
| `.odt` | ZIP ODF 1.2 (`mimetype` non compressé niveau 0 + `content.xml` + `META-INF/manifest.xml`) | `text:h` (niveaux 1–3), `text:p`, `table:table` (`number-columns-spanned`) | `office:document-content` 1.2 : `text:h` (niveaux 1–6), `text:p`, `table:table` |

### 6. Stockage local et bus IPC (`apps/desktop`)

- **Journal de récupération** (`<userData>/recovery/`) :
  - `journal-<timestampBase36>-<seqBase36>.bin` : octets d’un `.docx` valide généré par `writeDocument` (via `docx-worker.ts`, écrit avant le manifeste).
  - `recovery.json` : manifeste JSON (`schemaVersion: 1`, `file`, `name`, `savedAt`, et `documentPath` optionnel). Les anciens fichiers `journal-*.bin` sont purgés à chaque écriture et lors de `clearRecovery` ; une `schemaVersion` future inconnue est ignorée proprement.
- **Dictionnaire personnel** (`<userData>/user-dict.txt`) : liste UTF-8 triée et dédupliquée (un mot valide par ligne), écrite atomiquement et injectée paresseusement dans Hunspell au démarrage.
- **Documents récents** (`<userData>/recent-files.json`) : tableau JSON des 10 derniers chemins résolus de documents pris en charge, écrit atomiquement (`writeFileAtomic`) et élagué à la lecture si un fichier n’existe plus sur disque ; seul un chemin présent dans cette liste peut être ouvert par `pageforge:open-recent-file`.
- **Verrou LibreOffice** (`<os.tmpdir()>/pageforge-soffice.lock`) : fichier texte contenant `<PID>\n`, créé atomiquement par lien dur (`linkSync`, repli `openSync(..., 'wx')`) pour sérialiser les appels `soffice`. Un verrou dont le PID est mort est supprimé automatiquement (`clearOrphanSofficeLock`).
- **Contrat IPC Electron** (`window.pageforge`, défini dans `apps/desktop/src/shared/ipc.cts`) :

| Canal IPC | Sens | Charge utile / retour |
| --- | --- | --- |
| `pageforge:pick-open` | Renderer → Main | `() → OpenedFile \| null` (`{ path, bytes }`) |
| `pageforge:pick-save` | Renderer → Main | `(defaultPath?) → string \| null` |
| `pageforge:pick-directory` | Renderer → Main | `() → string \| null` (autorise le dossier choisi dans `PathAllowlist` pour export en lot) |
| `pageforge:get-recent-files` | Renderer → Main | `() → string[]` (liste persistée dans `<userData>/recent-files.json`) |
| `pageforge:open-recent-file` | Renderer → Main | `(filePath) → OpenedFile \| null` (rejeté si absent de la liste des récents) |
| `pageforge:clear-recent-files` | Renderer → Main | `() → void` |
| `pageforge:consume-pending-external-file` | Renderer → Main | `() → OpenedFile \| null` (fichier ouvert via Finder `open-file` ou CLI au démarrage) |
| `pageforge:save-file` | Renderer → Main | `({ path, bytes, clearRecovery? }) → { ok: true, path }` |
| `pageforge:save-batch-files` | Renderer → Main | `({ directory, files: Array<{ name, bytes }> }) → { ok: true, written: string[] }` (confiné strictement au dossier autorisé, extensions `.docx`/`.pdf` uniquement) |
| `pageforge:save-text` | Renderer → Main | `({ path, text }) → { ok: true, path }` |
| `pageforge:autosave` | Renderer → Main | `({ name, documentPath?, bytes }) → void` |
| `pageforge:get-recovery` | Renderer → Main | `() → RecoveredDocument \| null` |
| `pageforge:clear-recovery` | Renderer → Main | `() → void` |
| `pageforge:print` | Renderer → Main | `() → void` |
| `pageforge:export-pdf` | Renderer → Main | `({ docxBytes }) → ExportPdfResult` (`ok: true, bytes, engine?: 'libreoffice' \| 'builtin'` ou `ok: false, error: 'libreoffice-missing' \| 'timeout' \| 'failed', message, downloadUrl?`) |
| `pageforge:spell-check` | Renderer → Main | `({ text, locale: 'fr' \| 'en' \| 'de' }) → SpellCheckResponse` (`spelling[]`, `grammar[]`) |
| `pageforge:add-user-word` | Renderer → Main | `({ word, locale: 'fr' \| 'en' \| 'de' }) → { ok: true, word }` (persiste dans `<userData>/user-dict.txt`) |
| `pageforge:update-get-state` | Renderer → Main | `() → UpdateState` (`status`, `currentVersion`, `currentBuild`, `available?`, `progress?`, `message?`) |
| `pageforge:update-check` | Renderer → Main | `({ interactive? }) → UpdateState` (interroge `latest.json` en HTTPS, ouvre le dialogue natif si interactif) |
| `pageforge:update-install` | Renderer → Main | `() → { ok: boolean, message? }` (télécharge le DMG, vérifie SHA-256 + `codesign` + `TeamIdentifier`, remplace et relance sous macOS) |
| `pageforge:update-state` | Main → Renderer (`on`) | `UpdateState` (poussé en direct vers la pastille d’en-tête `.pf-update-pill`) |
| `pageforge:ready` | Renderer → Main (`send`) | Signal de fin d’initialisation (`PAGEFORGE_READY`) |
| `pageforge:menu-command` | Main → Renderer (`on`) | `MenuCommand` (`new`, `new-template`, `open`, `open-recent`, `open-external`, `save`, `save-as`, `export-pdf`, `print`, `undo`, `redo`, `find`, `replace`, `spell-check`, `toggle-navigation`, `toggle-reviews`, `toggle-tools`, `command-palette`, `shortcuts`, `zoom-in`, `zoom-out`, `zoom-reset`, `page-setup`, `close-requested`) |

## Règles de validation

1. **Ordre ECMA-376 `CT_SectPr`** (`packages/docx-io/src/schema.ts`) : les enfants directs de chaque `<w:sectPr>` doivent respecter l’ordre strict `headerReference`, `footerReference`, `footnotePr`, `endnotePr`, `type`, `pgSz`, `pgMar`, `paperSrc`, `pgBorders`, `lnNumType`, `pgNumType`, `cols`, `formProt`, `vAlign`, `noEndnote`, `titlePg`, `textDirection`, `bidi`, `rtlGutter`, `docGrid`, `printerSettings`, `sectPrChange` (`validateDocxSchema`).
2. **Invariants anti-gel Microsoft Word** (`validateDocxPackageParts`) :
   - Un élément `<w:del>` ne doit jamais contenir `<w:t>` (il doit utiliser `<w:delText>`).
   - Si `word/settings.xml` déclare `footnotePr` ou `endnotePr`, les parties `word/footnotes.xml` ou `word/endnotes.xml` correspondantes doivent exister dans le `.docx`.
   - Les parties obligatoires `[Content_Types].xml`, `_rels/.rels` et `word/document.xml` doivent être présentes.
3. **Analyse XML stricte** (`packages/docx-io/src/xml.ts`) : `@xmldom/xmldom` lève une exception sur toute erreur XML (`error` ou `fatalError`) ou absence d’élément racine ; un `word/document.xml` corrompu ne renvoie jamais un document vide silencieux.
4. **Monotonicité du `CompatibilityReport`** (`packages/docx-io/src/report.ts`) : l’ordre de sévérité est `dropped > degraded > preserved`. Une fois une fonctionnalité classée `degraded` ou `dropped`, aucune occurrence ultérieure ne peut la reclasser en `preserved`.
5. **Champs complexes et renvois mixtes** : les runs appartenant au résultat d’un champ (`fieldResult: true`) ne sont jamais fusionnés avec le texte du corps adjacent à travers `fldChar` ou `fldSimple`.
6. **Confinement des chemins** : `isRecoveryFileName` interdit `""`, `"."`, `".."`, les octets nuls et tout séparateur de dossier ; `confinedRecoveryPath` vérifie que le chemin résolu reste sous `<userData>/recovery`. Les écritures `saveFile` / `saveText` sont rejetées si le chemin n’a pas été autorisé par `pickOpen`, `pickSave` ou `getRecovery`, et `saveBatchFiles` impose un dossier autorisé par `pickDirectory` ainsi que `confineBatchFilePath` (nom simple `.docx`/`.pdf` uniquement, sans séparateur ni traversée `..`).

## Versionnage

- **Modèle `DocumentModel` et récupération** : `DOCUMENT_SCHEMA_VERSION = 1` sur `DocumentModel` (`schemaVersion: 1`) et `RECOVERY_SCHEMA_VERSION = 1` sur `recovery.json` ; compatibilité ascendante avec les anciens instantanés sans `schemaVersion` et rejet propre des versions futures inconnues.
- **Documents `.docx` chiffrés** : détection immédiate de l’en-tête OLE/CFBF (`D0 CF 11 E0 A1 B1 1A E1`) ou des entrées `EncryptionInfo` / `EncryptedPackage` → `EncryptedDocumentError`.
- **Formats standards** : OOXML WordprocessingML / DrawingML (ECMA-376), ODF `1.2`, RTF `\rtf1\ansi\ansicpg1252`.
- **Comportement face aux éléments inconnus** : lors de la lecture `.docx`, les parties reconnues mais non reconstruites intégralement (`styles.xml`, `numbering.xml`, `settings.xml`, `fontTable.xml`, `webSettings.xml`, `theme1.xml`, `commentsExtended.xml`, `commentsIds.xml`, `people.xml`, `word/charts/*`, `word/embeddings/*`) sont stockées dans `opaqueParts` pour restitution à l’écriture ; les enfants inconnus de `w:sectPr` sont tolérés par `isSectPrOrderValid` ; les parties `vbaProject*` sont systématiquement rejetées (`dropped: macros`).

## Sécurité

- **Aucune exécution de code documentaire** : macros VBA (`vbaProject`) toujours supprimées ; objets OLE / ActiveX non exécutés ; balises `<script>`, `<style>`, attributs `on*=` et liens `javascript:`, `vbscript:`, `data:text/html` retirés en lecture et jamais émis en écriture HTML.
- **Isolement Electron** : `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, CSP renderer stricte (`default-src 'self'; script-src 'self'`, sans `unsafe-eval`, sans CDN externe), contrôle `authorizedPaths` côté main et écriture atomique (`writeFileAtomic`).
- **Absence de secrets dans les formats** : les documents utilisateur, journaux de récupération et rapports de compatibilité ne stockent aucun identifiant de service ni jeton ; aucune donnée n’est transmise sur le réseau.

## Vecteurs de test

| Entrée | Résultat attendu | Vérifié dans |
| --- | --- | --- |
| Document texte simple (`Hello\nWorld`) aller-retour `.docx` | `isLossless(report) === true`, texte et titre identiques | `packages/docx-io/test/roundtrip.test.ts` |
| Archive `.docx` contenant `word/vbaProject.bin` | `report.dropped` contient `macros`, `isLossless === false` | `packages/docx-io/test/roundtrip.test.ts` |
| Document avec 1 image au `mediaId` manquant + 1 image valide | `report.degraded` contient `images` et `preserved` ne contient pas `images` | `packages/docx-io/test/roundtrip.test.ts` |
| `word/document.xml` mal formé (`<w:p>` non fermé) | `readDocument` lève une exception XML | `packages/docx-io/test/roundtrip.test.ts` |
| `w:sectPr` avec `titlePg` / `cols` / `docGrid` avant `pgSz` | `isSectPrOrderValid` renvoie `false` | `packages/docx-io/test/sectpr-schema.test.ts` |
| Révision `delete` écrite en `.docx` | `<w:del>` contient `<w:delText>` et aucun `<w:t>` | `packages/docx-io/test/word-freeze-fixes.test.ts` |
| `word/settings.xml` avec `footnotePr`/`endnotePr` sans notes utilisateur | `word/footnotes.xml` et `word/endnotes.xml` émis dans le `.docx` | `packages/docx-io/test/word-freeze-fixes.test.ts` |
| Paragraphe mixte texte + champ `REF` + texte | Aucun texte hors champ absorbé dans le résultat du champ | `packages/docx-io/test/ref-field-mixed.test.ts` |
| HTML contenant `onclick` et `href="javascript:alert(1)"` | Gestionnaire et lien `javascript:` supprimés en lecture et en écriture | `packages/formats/test/formats.test.ts` |
| Nom de fichier récupération `../etc/passwd` | `isRecoveryFileName` renvoie `false`, `confinedRecoveryPath` renvoie `undefined` | `apps/desktop/test/recovery.test.ts` |
| 25 fichiers de `fixtures/corpus/*.docx` | 43 compteurs OOXML égaux + textes paragraphes identiques + schéma `CT_SectPr` valide | `tools/differential/test/corpus-equality.test.ts` |

## Références

- [Architecture](ARCHITECTURE.md)
- [Compatibilité](COMPATIBILITY.md)
- [Exploitation](EXPLOITATION.md)
- [Guide utilisateur](UTILISATION.md)
- [Tests](TESTS.md)
