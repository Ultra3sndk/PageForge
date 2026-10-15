# PageForge

Traitement de texte desktop pour **Windows 11, macOS et Linux**, alternative à
Microsoft Word (sauf VBA), avec import/export `.docx` fidèle et un **rapport de
compatibilité** honnête.

> État : **audit n°7 (15 oct. 2026) corrigé** — Word ouvre les 23 sorties (plus de gel) ; `w:delText` + footnotes/endnotes si `footnotePr` ; PDF pages = LO sur 16/18/20/21/99 ; `w:sectPr` dans l'ordre CT_SectPr
> (validé) ; PAGE/NUMPAGES → `pageNumber`/`totalPages` sans double compteur ;
> signets ciblés via texte PDF ; notes redistribuées par page ; corpus **23**
> fichiers ; Word `open-check` sans fermer les docs utilisateur. Voir `docs/ROADMAP.md`.

## Pourquoi ce projet n'est pas « Word à 100 % »

Personne ne l'est. « Compatible » est une **mesure** :
`@pageforge/docx-io` renvoie un `CompatibilityReport` à chaque lecture et
écriture. Les macros VBA sont toujours exclues.

## Démarrer

```bash
pnpm install
pnpm setup:verify          # venv python-docx (+ pypdf recommandé)
pnpm dev                   # application + rechargement renderer
pnpm test                  # vitest + smoke démarrage (PAGEFORGE_READY)
pnpm test:unit             # vitest seul
pnpm smoke                 # démarrage Electron uniquement
pnpm typecheck
pnpm lint                  # ESLint TypeScript + contrôles packaging
```

Vérification corpus (23 fichiers) — LibreOffice est **activé par défaut** s'il
est installé ; Word reste opt-in :

```bash
pnpm verify:docx
pnpm verify:libreoffice          # ou inclus dans vitest si soffice trouvé
PAGEFORGE_VERIFY_WORD=1 pnpm verify:word
pnpm exec vitest run tools/differential/test/corpus-equality.test.ts
```

Variables utiles : `PAGEFORGE_VERIFY_LIBREOFFICE=0` et
`PAGEFORGE_VERIFY_PRINT_PDF=0` pour désactiver LO / printToPDF.

Le test Word ne ferme **que** les documents qu'il a ouverts (par nom exact) —
jamais `close every document`, jamais sans `saving no` sur les docs utilisateur.

## Architecture

Voir `docs/ARCHITECTURE.md`.

| Paquet | Rôle |
| --- | --- |
| `@pageforge/model` | Document : blocs, drawings, notes, champs, sections, OMML→MathML |
| `@pageforge/docx-io` | DOM OOXML WordprocessingML + DrawingML + charts + rapport |
| `@pageforge/spell` | Hunspell Node (`/node`) ; thésaurus navigateur (`/browser`) |
| `@pageforge/formats` | txt, md, html, rtf, odt (tableaux inclus) |
| `@pageforge/editor-ui` | Éditeur React + révisions + panneau Outils |
| `@pageforge/desktop` | Electron : IPC spell, `htmlToPdf`, autosave |

## Documentation

| Doc | Contenu |
| --- | --- |
| `docs/ROADMAP.md` | Phases et lots |
| `docs/ARCHITECTURE.md` | Couches et règles |
| `docs/COMPATIBILITY.md` | Matrice préservé / dégradé / perdu |
| `docs/utilisateur/` | Guide utilisateur FR |
| `docs/developpeur/` | Guide développeur |

## Compatibilité

Voir `docs/COMPATIBILITY.md` et le corpus `fixtures/corpus/` (23 `.docx`).
