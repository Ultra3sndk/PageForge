# PageForge

Traitement de texte desktop pour **Windows 11, macOS et Linux**, alternative à
Microsoft Word (sauf VBA), avec import/export `.docx` fidèle et un **rapport de
compatibilité** honnête.

> État : **audit 14 oct. 2026 corrigé** — parseur DOM OOXML (`@xmldom/xmldom`),
> Hunspell réel FR/EN/DE, interfaces outils, PDF avec signets Titre/Heading,
> exports ODT/RTF/MD avec tableaux, ESLint TypeScript, corpus
> `fixtures/corpus` (11 fichiers). Voir `docs/ROADMAP.md`.

## Pourquoi ce projet n'est pas « Word à 100 % »

Personne ne l'est. « Compatible » est une **mesure** :
`@pageforge/docx-io` renvoie un `CompatibilityReport` à chaque lecture et
écriture. Les macros VBA sont toujours exclues.

## Démarrer

```bash
pnpm install
pnpm setup:verify          # venv python-docx
pnpm dev                   # application + rechargement renderer
pnpm test                  # modèle, docx, spell, formats, PDF, corpus
pnpm typecheck
pnpm lint                  # ESLint TypeScript + contrôles packaging
pnpm --filter @pageforge/desktop smoke
```

Vérification externe (corpus d'audit) :

```bash
pnpm verify:docx
PAGEFORGE_VERIFY_LIBREOFFICE=1 pnpm verify:libreoffice
PAGEFORGE_VERIFY_WORD=1 pnpm verify:word
# ou les 11 fichiers corpus :
PAGEFORGE_VERIFY_LIBREOFFICE=1 PAGEFORGE_VERIFY_WORD=1 \
  pnpm exec vitest run tools/differential/test/audit-corpus.test.ts
```

## Architecture

Voir `docs/ARCHITECTURE.md`.

| Paquet | Rôle |
| --- | --- |
| `@pageforge/model` | Document : blocs, drawings, notes, champs, sections |
| `@pageforge/docx-io` | DOM OOXML WordprocessingML + DrawingML + rapport |
| `@pageforge/spell` | Hunspell `nspell` + dicts FR/EN/DE + thésaurus |
| `@pageforge/formats` | txt, md, html, rtf, odt (tableaux inclus) |
| `@pageforge/editor-ui` | Éditeur React + panneau révisions + panneau outils |
| `@pageforge/desktop` | Coque Electron + export PDF |

## Documentation

| Doc | Contenu |
| --- | --- |
| `docs/ROADMAP.md` | Phases et lots |
| `docs/ARCHITECTURE.md` | Couches et règles |
| `docs/COMPATIBILITY.md` | Matrice préservé / dégradé / perdu |
| `docs/utilisateur/` | Guide utilisateur FR |
| `docs/developpeur/` | Guide développeur |

## Compatibilité

Voir `docs/COMPATIBILITY.md` et le corpus `fixtures/corpus/`.
