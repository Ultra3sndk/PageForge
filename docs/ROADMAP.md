## Fait

- [x] **Parité visuelle 100 % Word (fusion DOM OOXML sans perte) & Release `v1.2.0` (build `3`)** (10 déc. 2026) : nouveau moteur DOM de fusion intelligente `packages/docx-io/src/raw-merge.ts` (`@xmldom/xmldom`, strictement ordonné ECMA-376) préservant à l’identique chaque propriété non modifiée (`<w:pPr>`, `<w:pBdr>` exact, `<w:rPr>`/`<w:rStyle>`/`<w:spacing>`/`<w:w>`/`<w:kern>`/`<w:b w:val="0"/>`, tableaux flottants `<w:tblpPr>`, `<w:tblCellMar>`, `<w:tblBorders>`, `<w:tcBorders>`, `<w:shd>` `themeFill`, `<w:vAlign>`, sections continues `<w:type w:val="continuous"/>`, en-têtes/pieds `first`/`even`, `<w:br w:type="textWrapping" w:clear="..."/>`, U+2028 `&#x2028;`, `<w:drawing>` avec recadrages/effets/ancres et `paragraphPPrRawXml`, SmartArt `<dgm:relIds>` avec remappage DOM `<dsp:dataModelExt relId>`, objets OLE `<w:object>`, graphiques VML `<w:pict>`, symboles `<w:sym>`, polices embarquées `.odttf` + `fontTable.xml.rels`, `stylesWithEffects.xml`, `settings.xml.rels`, `customXml/*`, `docProps/custom.xml` — tout en rejetant strictement les macros VBA). Benchmark sur 64 documents Microsoft Word réels externes : **64/64 pages exactes** et **100,00 %** de correspondance pixel et encre moyenne (PDF + ProseMirror) + **5/5** ouvertures directes sans réparation dans Microsoft Word (264/295 Vitest sur 31 fichiers dont `raw-fidelity.test.ts` + 20/20 E2E Electron, signé/notarisé Apple et publié sur GitHub Releases `v1.2.0`).
- [x] **Palier 4 « Word Pro » & Release `v1.1.0` (build `2`)** (10 déc. 2026) : **export PDF autonome en repli** (`apps/desktop/src/main/fallback-pdf.ts`, rendu HTML5 paginé + PDF vectoriel sandboxé `javascript: false` activé automatiquement si LibreOffice est absent, tout en préservant l’échec strict d’un `PAGEFORGE_SOFFICE` invalide), **Mode Page WYSIWYG en direct dans ProseMirror** (`createLivePaginationPlugin`, séparateurs physiques `.pf-live-page-break` recalculés au fil de la frappe + bascule *Affichage → Mode Page*), **en-têtes, pieds de page et notes de bas de page éditables directement sur la feuille** (micro-barre `+ Page`/`+ Nb pages`/`+ Date`/`1re page diff.`/`Paires-Impaires` et `updateFootnoteText`), **marques de mise en forme `¶`** (`createInvisiblesPlugin`, `Cmd/Ctrl+Shift+.`), **transformation de casse `Aa`** (`transformTextCase`), **numérotation hiérarchique automatique des titres `1.1.1`** (`computeHeadingNumbers`, synchronisée éditeur/Plan/TdM/PDF), **mise en page paragraphe Pro** (Avant/Après pt, `Solidaire` `keepNext` honoré en pagination, `Lignes liées` `keepLines`, bordures `<w:pBdr>` et trame `<w:shd>`), et **tableaux Word Pro** (fusion verticale `↓` `<w:vMerge>` bidirectionnelle, `<w:tblHeader/>`, `<w:cantSplit/>`, tri intelligent A→Z/Z→A `sortTableByColumn`, bordures étendues/traits/couleurs et 5 styles préfaits `applyTablePreset`) (261/292 Vitest + 20/20 E2E Electron, signé/notarisé Apple et publié sur GitHub Releases `v1.1.0`).
- [x] **Release `v1.0.0` (build `1`) — Auto-updater 1-clic style SwissNews, signature Developer ID & notarisation Apple** (09 déc. 2026) : passage en `v1.0.0` (build `1`), nouvelle icône macOS plume saphir & or (`icon.icns`), module `apps/desktop/src/main/updater.ts` (vérification automatique toutes les 6 h sur `latest.json` GitHub, pastille interactive dans l’en-tête, menu `Cmd/Ctrl+U`, dialogue natif 3 boutons, vérification SHA-256 + `codesign --verify --deep --strict` + `Identifier=com.pageforge.app` + `TeamIdentifier=27UVP5RX47` et installation/relance 1-clic sous macOS), entitlements Hardened Runtime (`build/entitlements.mac.plist`), scripts `scripts/distribute.sh` (signature `@electron/osx-sign` + notarisation/agrafage Apple `notarytool`/`stapler` + contrôle `spctl` + `latest.json` + `SHA256SUMS.txt`) et `scripts/publish.sh` (255/286 Vitest + 16/16 E2E sur `PageForge.app` signé et notarisé).
- [x] **Finitions Word complètes, documentation intégrale & capture native** (09 déc. 2026) : surlignage (`highlight`), exposant/indice (`x²`/`x₂`), **Pinceau** de reproduction de mise en forme (`applyFormatSampleInView`), retrait négatif (`Retrait−`) + sélecteur d’interligne précis (`1,0`/`1,15`/`1,5`/`2,0`), césure automatique (`hyphens: auto`), bordures de tableaux (`grid`/`outer`/`none` ↔ `<w:tblBorders>`), édition inline des graphiques SVG (`bar`/`line`/`area`/`pie` + renommage), glisser-déposer direct d’images dans la page, champs dynamiques avancés (`IF`, `STYLEREF`, formules de tableau `=SUM`/`AVERAGE`/`COUNT`/`MIN`/`MAX`), recherche/remplacement enrichi (`Aa` casse, `◀/▶`, `replaceMatchInDocument`), dialogue **Statistiques détaillées** (`DocumentStatsDialog`), mise à jour des 13 fiches `docs/utilisateur/`, `docs/developpeur/README.md`, `docs/COMPATIBILITY.md` et vraie capture d’écran native Electron `docs/apercu.png` (251/282 Vitest + 16/16 E2E Electron).
- [x] **Palier 3 — Pagination WYSIWYG multi-pages, règle graduée, éditeur de styles/thèmes, palette visuelle d’équations & publipostage en lot** (09 déc. 2026) : pagination multi-pages (`packages/model/src/pagination.ts` + `MultiPagePreview.tsx` avec feuilles portrait/paysage par section, en-têtes/pieds évalués `PAGE`/`NUMPAGES`, notes de bas de page, filigranes et clic de retour vers ProseMirror), règle graduée interactive en cm (`Ruler.tsx`) + taquets de tabulation OOXML `<w:tabs>` aller-retour (`read.ts`/`write.ts`), héritage de styles `basedOn` + éditeur complet + 4 thèmes documentaires (`packages/model/src/styles.ts` + `StyleEditorDialog.tsx` + galerie styles + CSS dynamique), palette visuelle d’équations (`EquationPalette.tsx` : structures `a/b`/`√`/`∑`/`∫` + 22 symboles + aperçu MathML en direct), publipostage complet (navigation `◀ 1 / N ▶` + export en lot `.docx`/`.pdf` confiné via `PathAllowlist.authorizeDirectory` & `confineBatchFilePath`, IPC `pickDirectory`/`saveBatchFiles`) (249/280 Vitest + 14/14 E2E Electron).
- [x] **Palier 2 — Moteur d’édition riche ProseMirror, suivi temps réel & commentaires en marge** (09 déc. 2026) : moteur ProseMirror (`prosemirror-state`/`model`/`view`/`tables`/`history`/`inputrules`) + pont bidirectionnel sans perte vers `DocumentModel` (`packages/editor-ui/src/pm/{schema,bridge,plugins,ProseMirrorEditor}.ts(x)`), sélection et formatage multi-paragraphes, collage HTML riche assaini anti-XSS, listes imbriquées multi-niveaux (`Tab`/`Shift+Tab` + règles `# `, `- `, `1. `), `prosemirror-tables` (`Tab` auto-ligne, sélection multi-cellules, fusion/scission, trame, redimensionnement colonnes), suivi des modifications temps réel (`<ins>`/`<del>` interceptés au fil de la frappe + Accepter/Refuser), commentaires ancrés sur plage de mots + rail de cartes en marge (`CommentMargin`), NodeViews React Portal pour graphiques SVG / MathML / dessins et code-splitting `prosemirror-vendor` (245/276 Vitest + 11/11 E2E Electron).
- [x] **Palier 1 — Confort & look Word au quotidien** (09 déc. 2026) : ruban à 6 onglets (*Accueil*, *Insertion*, *Mise en page*, *Références*, *Révision*, *Affichage*), volet Navigation / Plan cliquable (`NavigationPane`), graphiques vectoriels SVG (`ChartView` : barres, courbes, aires, camembert), colonnes visuelles CSS + zone notes de bas de page dans la feuille, tableaux améliorés (`Tab`/`Shift+Tab` + création auto de ligne, fusion horizontale `colSpan`, scission, trame de fond de cellule), poignées de redimensionnement souris sur images/formes/zones, correcteur orthographique auto différé + menu contextuel clic droit sur mots soulignés, modèles intégrés (Vierge, Lettre, Rapport, CV), fichiers récents persistants (`<userData>/recent-files.json`, menu natif + en-tête), `open-file` Finder / associations `.docx`/`.odt`/`.rtf` et glisser-déposer de documents (241/272 Vitest + 8/8 E2E Electron).
- [x] Lot améliorations complètes (03 déc. 2026) : formatage sur plage sélectionnée (`formatParagraphRange`), édition inline des tableaux (+/− lignes/colonnes) et en-têtes/pieds, raccourcis clavier (`Cmd/Ctrl+B/I/U/K/F`), compteur mots/caractères en direct, barre de suggestions Hunspell + dictionnaire personnel persistant (`<userData>/user-dict.txt`), filigrane VML WordArt natif (`.docx` + PDF + aperçu CSS), détection `.docx` chiffrés (`EncryptedDocumentError`), tableaux RTF aller-retour, graphiques `bar`/`line`/`pie` + références complètes dans `ToolsPanel`, contrôles habillage/taille dessins, mémoïsation par bloc + Web Worker autosave (`docx-worker.ts`), `schemaVersion: 1`, `security.ts` testé (`main-security.test.ts`), montée Electron `45.6.0` et suite E2E interactive Electron via CDP (`pnpm e2e`, 6/6 scénarios).
- [x] Audit & durcissement global (01–03 déc. 2026) : correction des bugs et suppression du code mort sur les 6 paquets (`model`, `docx-io`, `formats`, `spell`, `editor-ui`, `desktop`), `PromptDialog` sans `window.prompt`, polices hors-ligne, liste blanche `authorizedPaths`, verrou LibreOffice atomique, parité PDF corpus contre le `.docx` original, suite `editor.test.tsx`, mise à jour des dépendances et correctifs CVE runtime (`pnpm audit --prod` = 0).
- [x] Audit 10 réserves : REF mixtes (pas de texte hors champ dans le
      résultat) ; `PAGEFORGE_SOFFICE` invalide → erreur ; verrou soffice + PID /
      orphelins ; PDF pdftotext sans « Error » sur corpus REF mixtes.
- [x] Export PDF : LibreOffice `writer_pdf_Export` (remplace printToPDF) ;
      pages = LO directe du docx PF ; UI si soffice absent.
- [x] Audit 8 : suppression `printLayoutProfile` / exceptions par nom ;
      typecheck ; corpus 25.
- [x] Audit 7 : Word gel corrigé ; test open 40s.

# Feuille de route

Périmètre visé : traitement de texte **N1** — fichiers `.docx` du quotidien,
mono-utilisateur, trois OS (macOS, Windows 11, Linux), plus import/export
`.odt`, `.rtf`, `.txt`, `.md`, `.html`. Les **macros VBA** restent exclues
par décision. L'édition collaborative temps réel est hors périmètre.

## Phases socle (0–5)

- [x] **Phase 0 — Socle** : monorepo pnpm, TypeScript strict, Electron.
- [x] **Phase 1 — Éditeur riche** : styles, listes, undo, zoom, rechercher.
- [x] **Phase 2 — Mise en page** : tableaux, liens, sauts, modèle notes/révisions.
- [x] **Phase 3 — Formats** : docx + txt/md/html/rtf/odt + `CompatibilityReport`.
- [x] **Phase 4 — Vérification** : Vitest, python-docx, LibreOffice, Word AppleScript.
- [x] **Phase 5 — Produit** : icônes, autosave, récupération.

## Lots parité Word (sauf VBA)

- [x] **Lot 1 — DrawingML** : images, formes, zones de texte, habillage.
- [x] **Lot 2 — En-têtes / pieds riches** : première page, pair/impair, PAGE.
- [x] **Lot 3 — Références** : TdM, index, légendes, renvois.
- [x] **Lot 4 — Notes et commentaires** : appels dans le corps + panneau UI.
- [x] **Lot 5 — Suivi des modifications** : ins/del/rPrChange + comparaison UI.
- [x] **Lot 6 — Correcteur** : Hunspell FR/EN/DE dans le **main** + thésaurus.
- [x] **Lot 7 — PDF** : LibreOffice headless (docx → writer_pdf_Export).
- [x] **Lot 8 — Champs avancés** : publipostage, formulaires, OMML, `c:chart`.
- [x] **Lot 9 — Mise en page avancée** : colonnes, sections, orientation, bordures.
- [x] **Lot 10 — Tests différentiels** : corpus **25** docx, comptes **égaux**,
      textes paragraphes, PDF PageForge = LO (sans exception de nom), Word
      (fermeture ciblée), python-docx.

## Correctifs audit n°8 (15 oct. 2026)

- [x] Suppression totale de `printLayoutProfile` et de la regex
      `/^(16-|18-|20-|21-|99-)/` (code + tests).
- [x] Pagination PDF : `docDefaults` + héritage de styles, interligne OOXML→CSS,
      padding (pas de collapse CSS), veuves/orphelines, `keepNext`/`keepLines`.
- [x] Police Carlito (OFL, métriques Calibri) injectée dans `htmlToPdf`.
- [x] Notes : wrapper call+note ; plus de retard d'une page par sur-padding.
- [x] Signets : `Article 1` ne matche plus `Article 10` ; layout vs PDF text.
- [x] Typecheck : `blockIndex` sur `Revision` dans `word-freeze-fixes.test.ts`.
- [x] Corpus `23-avenant-revisions` + `24-compte-rendu-sections`.

## Correctifs audit n°6 (15 oct. 2026, ~8 h 50)

- [x] `w:sectPr` : ordre ECMA-376 (headerRef → pgSz → pgMar → … → cols → titlePg → docGrid).
- [x] Validation structurelle `validateDocxSchema` sur chaque sortie corpus.
- [x] Word : `open-check.applescript` (stats pages ; détection réparation ; fermeture ciblée).
- [x] PDF : PAGE/NUMPAGES évalués une seule fois (`pageNumber` / `totalPages`).
- [x] PDF : signets résolus par recherche de texte **par page** du PDF produit.
- [x] PDF : notes redistribuées en bas de page estimée (plus seulement en fin de doc).
- [x] LibreOffice : profil `-env:UserInstallation` dédié (tests parallèles robustes).
- [x] Corpus `21-notes-pages` + `22-structure-profonde` (23 fichiers).

## Correctifs audit n°5 (15 oct. 2026, ~8 h)

- [x] `htmlToPdf` : plus d'attente `did-finish-load` après `await loadURL`
      (deadlock) ; CLI de test bundle le **vrai** `pdf-print.ts`.
- [x] Signets : destinations mesurées, hiérarchie, titres UTF-16 (`PDFHexString`).
- [x] En-têtes / pieds : par section, première page, pages paires (weave PDF).
- [x] Notes en fin de section ; filtre « No Reference ».
- [x] OMML → MathML : `m:nary` (Σ/∫), `m:m` (matrices) ; pas de double texte.
- [x] Tests stricts : accents PDF, outline hiérarchique, HF 19, pages ±1 vs LO.
- [x] Corpus `19-multi-sections-hf` + `20-formules-signets`.

## Correctifs audit n°4 (14 oct. 2026, ~22 h 40)

- [x] PDF : en-têtes / pieds (PAGE, NUMPAGES) + notes dans le chemin `printToPDF`.
- [x] PDF : titres en `<h1>`…`<h6>` + outline `/Outlines` (injection pdf-lib).
- [x] PDF : paysage par section via `@page` CSS (sans `pageSize` microns).
- [x] PDF : OMML importé → MathML.
- [x] docx : images dans en-têtes/pieds (`headerN.xml.rels`).
- [x] docx : `w:dstrike` et `w:shd` au niveau run.
- [x] Tests : printToPDF réel ; LibreOffice activé si `soffice` présent ;
      corpus `17` + `18`.

## Correctifs audit n°3 (14 oct. 2026, ~22 h)

- [x] Lint ESLint + typecheck verts ; exportateur pdf-lib hors `renderer/`.
- [x] Test Word : plus de `close every document` — fermeture par nom uniquement.
- [x] Clés d'égalité : `bold`, `strike`, `hl`, `shd`, `numPr`, `sdtchk` + textes.
- [x] SDT `w14:checkbox` ; fusion des runs ; graphiques UI ; OMML UI.
- [x] Corpus + `15-facture-graphique` + `16-memoire`.

## Documentation

- [x] README, ARCHITECTURE, COMPATIBILITY, ROADMAP.
- [x] `docs/utilisateur/` — guide utilisateur FR.
- [x] `docs/developpeur/` — guide développeur.

## Hors périmètre (inchangé)

- Macros VBA (jamais exécutées ; `vbaProject` → `dropped`).
- Collaboration temps réel.
- Objets OLE / ActiveX complets (hors chart OOXML).
