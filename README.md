# PageForge

> Version `1.0.0` (build `1`) — mis à jour le 09/12/2026.

Traitement de texte desktop multi-OS (**Windows 11, macOS et Linux**) conçu comme alternative locale à Microsoft Word (hors macros VBA), avec import/export `.docx` fidèle, export PDF via LibreOffice et un **rapport de compatibilité** mesuré et honnête.

## Pourquoi ce projet n’est pas « Word à 100 % »

Personne ne l’est. Dans PageForge, la compatibilité est une **mesure explicite** : `@pageforge/docx-io` retourne un `CompatibilityReport` monotone (`preserved`, `degraded`, `dropped`, `parts`) à chaque lecture et écriture `.docx`. Les macros VBA (`vbaProject`) ne sont jamais exécutées ni réécrites.

## Démarrage rapide

Prérequis : **Node.js `>= 22.19`**, **`pnpm`**, et **LibreOffice** pour l’export PDF (téléchargement sur [libreoffice.org](https://www.libreoffice.org/download/) ; détecté automatiquement ou via `PAGEFORGE_SOFFICE`, sans repli silencieux si le chemin est invalide).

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
pnpm e2e                                             # tests E2E interactifs dans Electron (16 scénarios CDP)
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

- **Moteur d’édition riche ProseMirror, règle graduée & pagination WYSIWYG** : moteur **ProseMirror** (`prosemirror-state`/`view`/`tables`/`history`/`inputrules`) relié par un pont bidirectionnel **sans perte** à `DocumentModel` (les paragraphes et tableaux non modifiés conservent leur OOXML brut `bodyXml`/`pPrRawXml`/`rawRels` intact), sélection et formatage **multi-paragraphes** (surlignage, exposant/indice `x²`/`x₂`, **Pinceau** de reproduction de mise en forme, retraits `−`/`+`, interligne `1,0`/`1,15`/`1,5`/`2,0`, césure automatique), copier-coller riche assaini anti-XSS (Word, LibreOffice, Web), listes imbriquées multi-niveaux (`Tab`/`Shift+Tab`, raccourcis Markdown `# `, `- `, `1. `), **suivi des modifications en temps réel** (`<ins>`/`<del>` interceptés au fil de la frappe et de `Retour arrière`/`Suppr` + Accepter/Refuser), **commentaires ancrés sur plage de mots** avec cartes en marge (`CommentMargin`), **règle graduée interactive en cm** (marges, retrait 1re ligne/gauche et taquets de tabulation OOXML `<w:tabs>`), **galerie et éditeur de styles + thèmes documentaires** (*Forge*, *Classique*, *Éditorial*, *Ardoise*) à héritage `basedOn` et styles CSS dynamiques, **mode d’aperçu WYSIWYG multi-pages** (`Pages (N)`) respectant sections, orientation portrait/paysage, en-têtes/pieds par page (`PAGE`/`NUMPAGES`), notes de bas de page et filigranes, ruban à 6 onglets (*Accueil*, *Insertion*, *Mise en page*, *Références*, *Révision*, *Affichage*) + volet **Navigation (Plan)** cliquable, recherche/remplacement `◀/▶` avec respect de la casse (`Aa`) et remplacement unitaire, dialogue de **Statistiques détaillées**, modèles intégrés, colonnes visuelles CSS, tableaux `prosemirror-tables` (`Tab` auto-ligne, fusion/scission, trame, **bordures** Grille/Cadre/Aucune `<w:tblBorders>`, redimensionnement de colonnes), poignées souris sur dessins, glisser-déposer direct d’images et graphiques SVG vectoriels éditables en place (`bar`/`line`/`area`/`pie`).
- **Import/export `.docx` fidèle** : parseur/sérialiseur DOM OOXML (`@xmldom/xmldom` + `fflate`), tableaux imbriqués, bordures (`<w:tblBorders>`) et fusions (`gridSpan`, `vMerge`, `shd`), taquets de tabulation `<w:tabs>`, DrawingML (images, formes, zones de texte, habillages, `word/charts/chartN.xml` barres/courbes/aires/secteurs), filigrane VML WordArt natif aller-retour, en-têtes/pieds par section (défaut, première page, pages paires), notes de bas de page/fin, commentaires, révisions (`w:ins`, `w:del`/`w:delText`, `rPrChange`), champs complexes et dynamiques (`TOC`, `INDEX`, `REF`, `PAGE`, `NUMPAGES`, `MERGEFIELD`, `IF`, `STYLEREF`, formules de tableau `=SUM`/`AVERAGE`/`COUNT`/`MIN`/`MAX`, `FORM*`), cases modernes `w14:checkbox`, équations OMML (`m:oMath` ↔ MathML), détection explicite des `.docx` chiffrés (`EncryptedDocumentError`) et validation ECMA-376 `CT_SectPr`.
- **Intégration OS & formats secondaires** : ouverture et enregistrement `.odt` (tableaux inclus), `.rtf` (Unicode/CP1252 et tableaux `\trowd` aller-retour), `.md` (tableaux GFM), `.html`/`.htm` (assaini anti-XSS) et `.txt`, liste de **fichiers récents** persistante (`<userData>/recent-files.json`, menu natif + en-tête), ouverture directe depuis le Finder (`open-file` macOS / associations `.docx`/`.odt`/`.rtf`) et glisser-déposer de documents sur la fenêtre.
- **Export PDF via LibreOffice** : conversion directe du `.docx` produit par PageForge via `soffice --headless` (`writer_pdf_Export`) avec profil `UserInstallation` isolé, signets `/Outlines`, filigrane VML WordArt visible, PDF balisé, polices standard incorporées et verrou inter-processus résistant aux PID orphelins.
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
| [Tests](docs/TESTS.md) | Stratégie de test, environnement au 09/12/2026, commandes, couverture, limites et recette manuelle. |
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
| `@pageforge/desktop` | Coque Electron : main, preload sandboxé, renderer React, IPC (dont export lot publipostage confiné), récupération, export PDF LibreOffice |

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
├── scripts/
│   └── lint.mjs               # ESLint + vérifications CSP et packaging
└── docs/                      # Documentation standardisée et guides utilisateur/développeur
```

## Validation

Contrôles exécutés et vérifiés le **09/12/2026** (macOS `arm64`, Node `v22.23.4`, `pnpm 11.7.0`, LibreOffice `26.8.1.1`) :

- `pnpm lint` : `lint: ok (eslint + packaging + CSP checks)` ;
- `pnpm typecheck` : 0 erreur sur les 6 paquets workspace et `tsconfig.tools.json` ;
- `pnpm build` : build production `main`, `preload` et renderer Vite avec code-splitting (`react-vendor`, `prosemirror-vendor`, `ooxml-vendor`), Web Worker `docx-worker` et polices locales hors-ligne (0 avertissement) ;
- `pnpm test` : **255 tests Vitest réussis** (31 tests externes opt-in ignorés sur 286 répartis dans 29 fichiers), incluant `apps/desktop/test/updater.test.ts` (4/4 : comparaison semver/build, validation du manifeste `latest.json`, rejet HTTPS/SHA-256), `packages/model/test/document.test.ts`, `packages/docx-io/test/roundtrip.test.ts`, `packages/editor-ui/test/pm-bridge.test.ts` (4/4), `apps/desktop/test/main-security.test.ts` (5/5), `apps/desktop/test/pdf.test.ts` (8/8) et `tools/differential/test/corpus-equality.test.ts` (75/75 actifs dont 25/25 parités PDF LibreOffice vs corpus original), suivi du smoke Electron `45.6.0` (`PAGEFORGE_SMOKE_OK`) ;
- `pnpm e2e` : **16/16 scénarios interactifs Electron réussis** sur le binaire signé et notarisé `PageForge.app` v1.0.0 ;
- Distribution macOS (`./scripts/distribute.sh`) : `PageForge-1.0.0-universal.dmg` signé **Developer ID (`27UVP5RX47`) + Hardened Runtime**, **notarisé et agrafé par Apple** (`spctl -a -vvv` : `accepted`, `source=Notarized Developer ID`), empreinte SHA-256 dans `SHA256SUMS.txt` et manifeste `latest.json` générés ;
- `pnpm verify:libreoffice` (1/1), `pnpm --filter @pageforge/desktop smoke:recovery` (`recovery smoke passed`) et `pnpm audit --prod` (0 vulnérabilité runtime) : réussis.

La capture d’interface [`docs/apercu.png`](docs/apercu.png) est intégrée dans ce document ainsi que dans le [guide utilisateur](docs/UTILISATION.md) ; `check_docs.py --strict` renvoie `[OK]` (0 erreur).
