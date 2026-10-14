# PageForge

Traitement de texte desktop pour **Windows 11, macOS et Linux**, alternative à
Microsoft Word (sauf VBA), avec import/export `.docx` fidèle et un **rapport de
compatibilité** qui dit la vérité sur ce qui est perdu.

> État : **phases 0–5 + lots 1–10** — DrawingML, en-têtes riches, TdM/index,
> notes/commentaires UI, suivi des modifications, correcteur FR/EN/DE, PDF avec
> signets, publipostage, sections/colonnes/filigrane, harnais différentiels.
> Voir `docs/ROADMAP.md`.

## Pourquoi ce projet n'est pas « Word à 100 % »

Personne ne l'est. « Compatible » est une **mesure** :
`@pageforge/docx-io` renvoie un `CompatibilityReport` à chaque lecture et
écriture. Les macros VBA sont toujours exclues.

## Démarrer

```bash
pnpm install
pnpm dev              # application + rechargement renderer
pnpm test             # modèle, docx, spell, formats, PDF, harnais
pnpm typecheck
pnpm lint
pnpm --filter @pageforge/desktop smoke
```

Vérification externe :

```bash
pnpm setup:verify
pnpm verify:docx
pnpm verify:libreoffice   # PAGEFORGE_VERIFY_LIBREOFFICE=1
pnpm verify:word          # PAGEFORGE_VERIFY_WORD=1
```

## Architecture

Voir `docs/ARCHITECTURE.md`.

| Paquet | Rôle |
| --- | --- |
| `@pageforge/model` | Document : blocs, drawings, notes, champs, sections |
| `@pageforge/docx-io` | OOXML WordprocessingML + DrawingML + rapport |
| `@pageforge/spell` | Orthographe / grammaire / synonymes FR·EN·DE |
| `@pageforge/formats` | txt, md, html, rtf, odt |
| `@pageforge/editor-ui` | Éditeur riche React + panneau révisions |
| `@pageforge/desktop` | Coque Electron + export PDF |

## Documentation

| Doc | Contenu |
| --- | --- |
| `docs/ROADMAP.md` | Phases et lots |
| `docs/ARCHITECTURE.md` | Couches et règles |
| `docs/COMPATIBILITY.md` | Matrice préservé / dégradé / perdu |
| `docs/utilisateur/` | Guide utilisateur FR (une page / fonctionnalité) |
| `docs/developpeur/` | Guide développeur |

## Compatibilité

Voir `docs/COMPATIBILITY.md`.
