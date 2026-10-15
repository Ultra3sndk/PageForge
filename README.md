# PageForge

Traitement de texte desktop pour **Windows 11, macOS et Linux**, alternative à
Microsoft Word (sauf VBA), avec import/export `.docx` fidèle et un **rapport de
compatibilité** honnête.

> État : **export PDF via LibreOffice** (docx → `writer_pdf_Export`) — plus de
> moteur Chromium `printToPDF` ; pages PDF = conversion LO directe du docx
> PageForge sur **tout** le corpus ; Word ouvre 29/29 sans réparation (audit
> docx) ; corpus **25** fichiers. Voir `docs/ROADMAP.md`.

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

**LibreOffice est requis pour l’export PDF.** Installez-le depuis
https://www.libreoffice.org/download/ (détecté sous
`~/Applications/LibreOffice.app/.../soffice`, `/Applications/...`, ou
`PAGEFORGE_SOFFICE` — un chemin invalide échoue sans repli silencieux).

Vérification corpus (25 fichiers) — LibreOffice est **activé par défaut** s'il
est installé ; Word reste opt-in :

```bash
pnpm verify:docx
pnpm verify:libreoffice          # ou inclus dans vitest si soffice trouvé
PAGEFORGE_VERIFY_WORD=1 pnpm verify:word
pnpm exec vitest run tools/differential/test/corpus-equality.test.ts
```

Variable utile : `PAGEFORGE_VERIFY_LIBREOFFICE=0` pour désactiver les tests LO.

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
| `@pageforge/desktop` | Electron : IPC spell, export PDF LibreOffice, autosave |

## Documentation

| Doc | Contenu |
| --- | --- |
| `docs/ROADMAP.md` | Phases et lots |
| `docs/ARCHITECTURE.md` | Couches et règles |
| `docs/COMPATIBILITY.md` | Matrice préservé / dégradé / perdu |
| `docs/utilisateur/` | Guide utilisateur FR |
| `docs/developpeur/` | Guide développeur |

## Compatibilité

Voir `docs/COMPATIBILITY.md` et le corpus `fixtures/corpus/` (25 `.docx`).
