# PageForge

Traitement de texte desktop pour **Windows 11, macOS et Linux**, alternative à
Microsoft Word (sauf VBA), avec import/export `.docx` fidèle et un **rapport de
compatibilité** honnête.

> État : **audit n°2 (14 oct. 2026) corrigé** — démarrage OK (Hunspell hors
> renderer), corpus **15** fichiers avec comptes OOXML **égaux**, PDF Unicode
> (printToPDF + Noto/pdf-lib), graphiques `c:chart`, OMML, révisions de format,
> ESLint TypeScript. Voir `docs/ROADMAP.md`.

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

Vérification externe (corpus d'audit, 15 fichiers) :

```bash
pnpm verify:docx
PAGEFORGE_VERIFY_LIBREOFFICE=1 pnpm verify:libreoffice
PAGEFORGE_VERIFY_WORD=1 pnpm verify:word
PAGEFORGE_VERIFY_LIBREOFFICE=1 PAGEFORGE_VERIFY_WORD=1 \
  pnpm exec vitest run tools/differential/test/corpus-equality.test.ts
```

## Architecture

Voir `docs/ARCHITECTURE.md`.

| Paquet | Rôle |
| --- | --- |
| `@pageforge/model` | Document : blocs, drawings, notes, champs, sections, OMML |
| `@pageforge/docx-io` | DOM OOXML WordprocessingML + DrawingML + charts + rapport |
| `@pageforge/spell` | Hunspell Node (`/node`) ; thésaurus navigateur (`/browser`) |
| `@pageforge/formats` | txt, md, html, rtf, odt (tableaux imbriqués inclus) |
| `@pageforge/editor-ui` | Éditeur React + révisions + panneau Outils |
| `@pageforge/desktop` | Electron : IPC spell, printToPDF, autosave |

## Documentation

| Doc | Contenu |
| --- | --- |
| `docs/ROADMAP.md` | Phases et lots |
| `docs/ARCHITECTURE.md` | Couches et règles |
| `docs/COMPATIBILITY.md` | Matrice préservé / dégradé / perdu |
| `docs/utilisateur/` | Guide utilisateur FR |
| `docs/developpeur/` | Guide développeur |

## Compatibilité

Voir `docs/COMPATIBILITY.md` et le corpus `fixtures/corpus/` (15 `.docx`).
