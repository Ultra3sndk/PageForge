# Guide développeur PageForge

## Monorepo

```
apps/desktop          Electron (main + renderer)
packages/model        DocumentModel pur (pas de DOM/Node)
packages/docx-io      Lecture / écriture OOXML + DrawingML
packages/spell        Correcteur Hunspell-compatible
packages/formats      txt/md/html/rtf/odt
packages/editor-ui    React éditeur
tools/*               Harnais Word / LibreOffice / python-docx / différentiel
```

## Commandes

```bash
pnpm install
pnpm test          # Vitest (tout le workspace)
pnpm typecheck
pnpm lint
pnpm dev
pnpm setup:verify && pnpm verify:docx
PAGEFORGE_VERIFY_LIBREOFFICE=1 pnpm verify:libreoffice
PAGEFORGE_VERIFY_WORD=1 pnpm verify:word
```

## Règles

1. Toute vérité documentaire vit dans `DocumentModel`.
2. Les pertes se mesurent via `CompatibilityReport`, jamais via des exceptions
   silencieuses.
3. Pas de VBA, pas de Node dans `model` / `docx-io` (hors tests).
4. Commits locaux uniquement vers le bare `/Volumes/X/repos/pageforge.git`
   (hook `post-commit`) — jamais GitHub.

## Étendre DrawingML

Voir `packages/docx-io/src/drawing.ts` et `packages/model/src/drawing.ts`.
Ajouter un `WrapMode` ou un `shapeType` implique tests d’aller-retour dans
`packages/docx-io/test/drawing.test.ts`.

## Étendre le correcteur

`loadHunspellWords(locale, dicBody)` fusionne un fichier `.dic`. Placer les
dictionnaires complets sous `resources/dicts/` et les charger au démarrage du
renderer.

## Tests différentiels

`tools/differential/corpus.test.ts` construit un document riche (TdM, image,
en-têtes) et le passe dans PageForge toujours ; Word / LibreOffice si les
variables d’environnement sont actives.
