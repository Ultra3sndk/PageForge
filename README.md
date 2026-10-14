# PageForge

Traitement de texte desktop pour **Windows 11, macOS et Linux**, alternative à
Microsoft Word, avec import/export `.docx` fidèle et un **rapport de
compatibilité** qui dit la vérité sur ce qui est perdu.

> État : **phases 0–5 livrées en première version utile** — l'application démarre,
> édite, enregistre (docx et formats texte), autosauvegarde, récupère après
> plantage, exporte un PDF minimal, et mesure les pertes via
> `CompatibilityReport`. Voir `docs/ROADMAP.md` pour ce qui reste. Les macros
> VBA restent exclues.

## Pourquoi ce projet n'est pas « Word à 100 % »

Personne ne l'est. « Compatible » n'est pas une affirmation mais une
**mesure** : `@pageforge/docx-io` renvoie un `CompatibilityReport` à chaque
lecture et à chaque écriture au lieu de promettre la parité.

## Démarrer

```bash
pnpm install
pnpm dev              # lance l'application avec rechargement du renderer
pnpm test             # modèle, docx, formats, récupération, harnais (Word/LO opt-in)
pnpm typecheck
pnpm lint
pnpm --filter @pageforge/desktop smoke
pnpm --filter @pageforge/desktop smoke:recovery
```

Vérification externe :

```bash
pnpm setup:verify         # venv + python-docx
pnpm verify:docx          # relecture indépendante
pnpm verify:libreoffice   # soffice (PAGEFORGE_VERIFY_LIBREOFFICE=1)
pnpm verify:word          # Microsoft Word via AppleScript (PAGEFORGE_VERIFY_WORD=1)
```

## Architecture

Voir `docs/ARCHITECTURE.md`.

| Paquet | Rôle |
| --- | --- |
| `@pageforge/model` | Document : blocs, runs, styles, notes, commentaires |
| `@pageforge/docx-io` | OOXML WordprocessingML + rapport |
| `@pageforge/formats` | txt, md, html, rtf, odt |
| `@pageforge/editor-ui` | Éditeur riche React |
| `@pageforge/desktop` | Coque Electron |

## Compatibilité

Voir `docs/COMPATIBILITY.md`.
