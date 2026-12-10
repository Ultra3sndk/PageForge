# PageForge

> Version `1.2.0` (build `3`) — mis à jour le 10/12/2026.

Traitement de texte desktop multi-OS (**Windows 11, macOS et Linux**) conçu comme alternative locale à Microsoft Word (hors macros VBA), avec import/export `.docx` fidèle, export PDF (LibreOffice prioritaire + **moteur PDF autonome intégré en repli**), mise à jour automatique 1-clic et un **rapport de compatibilité** mesuré et honnête.

## Pourquoi ce projet n’est pas « Word à 100 % »

Personne ne l’est. Dans PageForge, la compatibilité est une **mesure explicite** : `@pageforge/docx-io` retourne un `CompatibilityReport` monotone (`preserved`, `degraded`, `dropped`, `parts`) à chaque lecture et écriture `.docx`. Les macros VBA (`vbaProject`) ne sont jamais exécutées ni réécrites.

## Démarrage rapide

Prérequis : **Node.js `>= 22.19`** et **`pnpm`**. **LibreOffice** est recommandé pour une parité PDF maximale avec Word ([libreoffice.org](https://www.libreoffice.org/download/), détecté automatiquement ou via `PAGEFORGE_SOFFICE`, sans repli silencieux si un chemin explicite est invalide) ; s’il est absent et que `PAGEFORGE_SOFFICE` n’est pas défini, PageForge bascule automatiquement vers son **moteur PDF autonome intégré**.

```bash
pnpm install
pnpm setup:verify                                    # venv Python + python-docx + pypdf
pnpm dev                                             # application desktop + rechargement Vite
pnpm lint && pnpm typecheck && pnpm test             # ESLint/CSP + tsc + Vitest + smoke Electron
```

Commandes complémentaires :

```bash
pnpm test:unit                                       # Vitest seul (inclut PDF LibreOffice si soffice présent)
PAGEFORGE_VERIFY_LIBREOFFICE=0 pnpm test:unit        # Vitest rapide sans conversion LibreOffice
pnpm smoke                                           # démarrage Electron uniquement (PAGEFORGE_SMOKE_OK)
pnpm e2e                                             # tests E2E interactifs dans Electron (20 scénarios CDP)
pnpm --filter @pageforge/desktop smoke:recovery      # smoke récupération après incident
pnpm verify:docx                                     # lecteur tiers python-docx
pnpm verify:libreoffice                              # aller-retour docx LibreOffice headless
PAGEFORGE_VERIFY_WORD=1 pnpm verify:word             # harnais Microsoft Word opt-in (macOS, fermeture ciblée)
pnpm build                                           # build production (apps/desktop/dist/)
pnpm package:mac                                     # empaquetage DMG (ou package:win / package:linux)
./scripts/distribute.sh                              # macOS : signature Developer ID + notarisation Apple + DMG + latest.json
./scripts/publish.sh                                 # publication Git + tag vX.Y.Z vers GitHub (Ultra3sndk/PageForge)
```

## Fonctionnalités

- **Moteur d’édition riche ProseMirror, Mode Page en direct & pagination WYSIWYG** : moteur **ProseMirror** (`prosemirror-state`/`view`/`tables`/`history`/`inputrules`) relié par un pont bidirectionnel **sans perte** à `DocumentModel` (les paragraphes et tableaux non modifiés conservent leur OOXML brut `bodyXml`/`pPrRawXml`/`rawRels` intact), **Mode Page WYSIWYG en direct** (séparateurs de feuilles physiques avec pied de page `Page X / N` et en-tête recalculés au fil de la frappe, basculable dans *Affichage*), **en-têtes, pieds de page et notes de bas de page éditables directement sur la feuille** (micro-barre `+ Page`/`+ Nb pages`/`+ Date`/`1re page diff.`/`Paires-Impaires`), **marques de mise en forme `¶`** (`Cmd/Ctrl+Shift+.` : `¶`, espaces `·`, insécables `°`, tabulations `→`, puces `▪` `keepNext`/`keepLines`), **transformation de casse `Aa`** (`MAJUSCULES`/`minuscules`/`Nom Propre`/`Phrase`), **numérotation hiérarchique automatique des titres `1.1.1`** (synchronisée entre éditeur, Plan, TdM et PDF), **mise en page paragraphe Pro** (espacements Avant/Après en `pt`, `Solidaire`/`Lignes liées`, bordures `<w:pBdr>` et trame `<w:shd>`), sélection et formatage **multi-paragraphes**, copier-coller riche assaini anti-XSS, listes imbriquées multi-niveaux, suivi des modifications temps réel (`<ins>`/`<del>`), commentaires ancrés en marge (`CommentMargin`), règle graduée interactive + taquets `<w:tabs>`, galerie/éditeur de styles & 4 thèmes documentaires, aperçu multi-pages (`Pages (N)`), ruban 6 onglets + volet Plan, recherche/remplacement `Aa`/`◀/▶`, statistiques détaillées, **tableaux Word Pro** (`prosemirror-tables`, `Tab` auto-ligne, fusion horizontale `→` **et verticale `↓` `<w:vMerge>`**, scission, **ligne d’en-tête répétée `<w:tblHeader/>`**, **ligne insécable `<w:cantSplit/>`**, **tri de colonne A→Z / Z→A**, trame, **bordures étendues** Grille/Cadre/Horizontales/En-tête/Aucune + style de trait continu/double/tirets/pointillés + couleur + **5 styles visuels préfaits**), poignées souris sur dessins, glisser-déposer d’images et graphiques SVG vectoriels éditables en place.
- **Import/export `.docx` fidèle sans perte (fusion DOM intelligente)** : parseur/sérialiseur DOM OOXML (`@xmldom/xmldom` + `fflate` + moteur `raw-merge.ts`) préservant à l’identique toute propriété non modifiée (`<w:pPr>`, `<w:pBdr>` exact, `<w:rPr>`/`<w:rStyle>`/`<w:spacing>`/`<w:w>`/`<w:kern>`/`<w:b w:val="0"/>`, tableaux flottants `<w:tblpPr>`, `<w:tblCellMar>`, `<w:tblBorders>`, `<w:tcBorders>`, `<w:shd>` `themeFill`, `<w:vAlign>`, sections continues `<w:type w:val="continuous"/>`, `<w:br w:type="textWrapping" w:clear="..."/>`, U+2028, `<w:drawing>` avec recadrages/effets/ancres, SmartArt `<dgm:relIds>` avec remappage `<dsp:dataModelExt>`, objets OLE `<w:object>`, graphiques VML `<w:pict>`, symboles `<w:sym>`, polices embarquées `.odttf` + `fontTable.xml.rels`, `stylesWithEffects.xml`, `customXml/*`, `docProps/custom.xml`), tableaux imbriqués, fusions (`gridSpan`, `vMerge`), taquets `<w:tabs>`, DrawingML, graphiques `word/charts/chartN.xml`, filigrane VML WordArt natif, en-têtes/pieds par section (`default`/`first`/`even`), notes, commentaires, révisions (`w:ins`, `w:del`/`w:delText`, `rPrChange`), champs complexes et dynamiques (`TOC`, `INDEX`, `REF`, `PAGE`, `NUMPAGES`, `MERGEFIELD`, `IF`, `STYLEREF`, formules de tableau, `FORM*`), cases modernes `w14:checkbox`, équations OMML (`m:oMath` ↔ MathML), détection explicite des `.docx` chiffrés (`EncryptedDocumentError`), rejet strict des macros VBA (`dropped: ['macros']`) et validation ECMA-376 `CT_SectPr`. **Benchmark de fidélité sur 64 documents Microsoft Word réels externes** : **64/64 pages exactes** et **100,00 % de correspondance visuelle pixel et encre**.
- **Intégration OS & formats secondaires** : ouverture et enregistrement `.odt` (tableaux inclus), `.rtf` (Unicode/CP1252 et tableaux `\trowd` aller-retour), `.md` (tableaux GFM), `.html`/`.htm` (assaini anti-XSS) et `.txt`, liste de **fichiers récents** persistante (`<userData>/recent-files.json`, menu natif + en-tête), ouverture directe depuis le Finder (`open-file` macOS / associations `.docx`/`.odt`/`.rtf`) et glisser-déposer de documents sur la fenêtre.
- **Export PDF via LibreOffice + moteur PDF autonome en repli** : conversion prioritaire du `.docx` via `soffice --headless` (`writer_pdf_Export`, profil `UserInstallation` isolé, signets `/Outlines`, filigrane VML WordArt, verrou inter-processus résistant aux PID orphelins) **avec bascule automatique vers le moteur PDF intégré PageForge** (`apps/desktop/src/main/fallback-pdf.ts`, rendu multi-pages vectoriel via fenêtre sandboxée sans JavaScript) lorsque LibreOffice n’est pas installé sur le poste.
- **Correcteur et outils avancés** : orthographe Hunspell FR/EN/DE dans le processus principal Electron avec vérification automatique au fil de la frappe (déclenchement différé), soulignement visuel, **menu contextuel clic droit** sur les mots fautifs, barre de suggestions cliquables et dictionnaire personnel persistant (`<userData>/user-dict.txt`), règles de grammaire et thésaurus de synonymes, **publipostage CSV complet** (`MERGEFIELD`, navigation `◀ 1 / N ▶` entre fiches et **export en lot `.docx` / `.pdf`** dans un dossier choisi via `PathAllowlist`), champs de formulaire, **palette visuelle d’équations** (structures `a/b`, `√`, `∑`, `∫`, 22 symboles grecs/maths + aperçu MathML temps réel, export OMML), graphiques SVG (`bar`/`line`/`area`/`pie`), références (TdM, actualisation des champs, légendes, renvois, index), sections/colonnes/orientation/bordures/filigrane et comparaison de documents (diff LCS).
- **Fiabilité, sécurité et mises à jour 1-clic** : écriture atomique sur disque (`fsync` + renommage), sauvegarde de récupération automatique toutes les 20 secondes sérialisée dans un Web Worker (`docx-worker.ts`) vers `<userData>/recovery` (`schemaVersion: 1`), liste blanche de chemins d’écriture (`PathAllowlist`) et validation stricte des fichiers récents, renderer Electron `45.6.0` sandboxé avec CSP stricte (`worker-src 'self'`), **mise à jour automatique 1-clic style SwissNews** (vérification toutes les 6 h sur `latest.json` + pastille colorée dans l’en-tête + raccourci `Cmd/Ctrl+U` ; sous macOS : téléchargement du DMG universel notarisé, vérification SHA-256 + `codesign --verify --deep --strict` + `Identifier=com.pageforge.app` + `TeamIdentifier=27UVP5RX47`, remplacement atomique et relance automatique). Aucune donnée documentaire ne quitte jamais le poste.

## Aperçu

![Aperçu natif de l’interface — PageForge](docs/apercu.png)

> *Capture d’écran native haute résolution de l’application Electron (ruban Word 6 onglets, règle graduée, volet Plan, modèle Rapport structuré, graphique SVG vectoriel et commentaire ancré en marge).*

## Documentation

### Les sept documents du standard

| Document | Contenu |
| --- | --- |
| [README](README.md) | Présentation, démarrage rapide, fonctionnalités, structure et validation (ce document). |
| [Guide utilisateur](docs/UTILISATION.md) | Guide pas à pas, menus, raccourcis, gestion des fichiers, erreurs fréquentes et FAQ. |
| [Format des données](docs/FORMAT-DONNEES.md) | Contrat `DocumentModel`, `CompatibilityReport`, OOXML `.docx`, formats secondaires, récupération et IPC. |
| [Architecture](docs/ARCHITECTURE.md) | Schéma Mermaid, couches, flux principal, sécurité Electron, décisions, limites et points d’extension. |
| [Exploitation](docs/EXPLOITATION.md) | Prérequis, ports, démarrage/arrêt, vérification, données, dépannage, sécurité et mise à jour. |
| [Tests](docs/TESTS.md) | Stratégie de test, environnement au 10/12/2026, commandes, couverture, limites et recette manuelle. |
| [Notes agents](AGENTS.md) | Guide technique pour agents IA : stack, commandes, conventions, pièges et fichiers protégés. |

### Documentation complémentaire du projet

| Document | Contenu |
| --- | --- |
| [Compatibilité](docs/COMPATIBILITY.md) | Matrice détaillée préservé / dégradé / perdu et comportement PDF. |
| [Feuille de route](docs/ROADMAP.md) | Phases socle, lots de parité Word et historique des audits. |
| [Fiches utilisateur détaillées](docs/utilisateur/README.md) | 12 fiches thématiques en français. |
| [Guide développeur](docs/developpeur/README.md) | Règles d’ingénierie (1 à 9) et détails d’implémentation. |

## Structure

| Paquet | Rôle |
| --- | --- |
| `@pageforge/model` | Modèle pur `DocumentModel` : blocs, styles/thèmes (`styles.ts`), pagination multi-pages (`pagination.ts`), sections, drawings, notes, révisions, champs, OMML↔MathML |
| `@pageforge/docx-io` | Parseur/sérialiseur DOM OOXML WordprocessingML (`<w:tabs>` inclus) + DrawingML + charts + `validateDocxSchema` + `CompatibilityReport` |
| `@pageforge/formats` | Lecture/écriture `.txt`, `.md`, `.html`, `.rtf`, `.odt` |
| `@pageforge/spell` | `/node` : Hunspell (`nspell` + `dictionary-{fr,en,de}`) ; `/browser` : thésaurus et grammaire |
| `@pageforge/editor-ui` | Éditeur riche **ProseMirror** + pont sans perte (`pm/`), `Editor`, `Ribbon`, `Ruler`, `MultiPagePreview`, `StyleEditorDialog`, `EquationPalette`, `DocumentStatsDialog`, `NavigationPane`, `CommentMargin`, `ChartView`, `ReviewsPanel`, `ToolsPanel`, `PromptDialog`, `CommandPalette` |
| `@pageforge/desktop` | Coque Electron : main, preload sandboxé, renderer React, IPC (dont export lot publipostage confiné), récupération, export PDF (LibreOffice + repli autonome `fallback-pdf.ts`), auto-updater 1-clic (`updater.ts`) |

```text
pageforge/
├── README.md
├── AGENTS.md
├── package.json
├── pnpm-workspace.yaml
├── vitest.config.ts
├── eslint.config.js
├── apps/
│   └── desktop/               # Application Electron (main, preload, shared IPC, renderer, scripts, tests)
├── packages/
│   ├── model/                 # DocumentModel pur, historique, recherche, compare, OMML
│   ├── docx-io/               # Lecture/écriture OOXML, DrawingML, schéma CT_SectPr, CompatibilityReport
│   ├── formats/               # Formats secondaires (txt, md, html, rtf, odt)
│   ├── spell/                 # Correcteur Hunspell (/node) et thésaurus/grammaire (/browser)
│   └── editor-ui/             # Éditeur riche React + panneaux Révisions et Outils
├── tools/
│   ├── differential/          # Corpus d'audit, compteurs OOXML (ooxml_stats.py), égalité PDF
│   ├── docx-verify/           # Relecture indépendante python-docx
│   ├── libreoffice/           # Harnais LibreOffice headless
│   └── word/                  # Harnais Microsoft Word AppleScript (opt-in)
├── fixtures/
│   └── corpus/                # 25 fichiers .docx de non-régression
├── resources/
│   ├── fonts/                 # Polices locales Carlito (OFL) et Noto Sans
│   └── icon/                  # Icônes SVG / PNG 1024 px
├── latest.json                # Manifeste de mise à jour 1-clic (version, build, DMG, SHA-256)
├── scripts/
│   ├── lint.mjs               # ESLint + vérifications CSP et packaging
│   ├── distribute.sh          # macOS : signature Developer ID + notarisation Apple + DMG + latest.json
│   └── publish.sh             # Publication Git + tag + GitHub Release (Ultra3sndk/PageForge)
└── docs/                      # Documentation standardisée et guides utilisateur/développeur
```

## Validation

Contrôles exécutés et vérifiés le **10/12/2026** (macOS `arm64`, Node `v22.23.4`, `pnpm 11.7.0`, LibreOffice `26.8.1.1`) :

- `pnpm lint` : `lint: ok (eslint + packaging + CSP checks)` ;
- `pnpm typecheck` : 0 erreur sur les 6 paquets workspace et `tsconfig.tools.json` ;
- `pnpm build` : build production `main`, `preload` et renderer Vite avec code-splitting (`react-vendor`, `prosemirror-vendor`, `ooxml-vendor`), Web Worker `docx-worker` et polices locales hors-ligne (0 avertissement) ;
- `pnpm test` : **264 tests Vitest réussis** (31 tests externes opt-in ignorés sur 295 répartis dans 31 fichiers), incluant `packages/docx-io/test/raw-fidelity.test.ts` (3/3 : fusion DOM intelligente `raw-merge.ts`, bordures/polices/tableaux flottants/OLE/SmartArt/polices `.odttf`/rejet VBA), `apps/desktop/test/fallback-pdf.test.ts` (3/3), `apps/desktop/test/updater.test.ts` (4/4), `packages/model/test/document.test.ts` (16/16), `packages/docx-io/test/roundtrip.test.ts` (9/9), `packages/editor-ui/test/pm-bridge.test.ts` (5/5), `apps/desktop/test/main-security.test.ts` (5/5), `apps/desktop/test/pdf.test.ts` (8/8) et `tools/differential/test/corpus-equality.test.ts` (75/75 actifs dont 25/25 parités PDF LibreOffice vs corpus original), suivi du smoke Electron `45.6.0` (`PAGEFORGE_SMOKE_OK`) ;
- `pnpm e2e` : **20/20 scénarios interactifs Electron réussis** (Paliers 1 à 4 « Word Pro » & fidélité OOXML sans perte sur le binaire signé et notarisé `PageForge.app` v1.2.0) ;
- Benchmark réel hors dépôt (64 documents Microsoft Word réels) : **64/64 pages exactes (100 %)**, **100,00 %** de correspondance pixel et encre moyenne (PDF + ProseMirror), **5/5** ouvertures directes dans Microsoft Word sans réparation ;
- Distribution macOS (`BUILD=3 ./scripts/distribute.sh`) : `PageForge-1.2.0-universal.dmg` signé **Developer ID (`27UVP5RX47`) + Hardened Runtime**, **notarisé et agrafé par Apple** (`spctl -a -vvv` : `accepted`, `source=Notarized Developer ID`), empreinte SHA-256 dans `SHA256SUMS.txt` et manifeste `latest.json` générés ;
- `pnpm verify:libreoffice` (1/1), `pnpm --filter @pageforge/desktop smoke:recovery` (`recovery smoke passed`) et `pnpm audit --prod` (0 vulnérabilité runtime) : réussis.

La capture d’interface [`docs/apercu.png`](docs/apercu.png) est intégrée dans ce document ainsi que dans le [guide utilisateur](docs/UTILISATION.md) ; `check_docs.py --strict` renvoie `[OK]` (0 erreur).
