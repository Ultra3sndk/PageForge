# Architecture

## Couches

```
.docx ──readDocument──▶ DocumentModel ──toEditorState──▶ éditeur (renderer)
                            ▲   (source de vérité)              │
                            └────── fromEditorState ◀───────────┘
DocumentModel ──writeDocument──▶ .docx (+ CompatibilityReport)
```

| Couche | Paquet | Responsabilité | Interdits |
| --- | --- | --- | --- |
| Modèle | `@pageforge/model` | Blocs, runs, styles, sections, notes, commentaires, révisions | DOM, Node, dépendance externe |
| Fichiers Word | `@pageforge/docx-io` | Lire, écrire OOXML WordprocessingML, mesurer la compatibilité | Accès disque, `node:*` (hors tests) |
| Autres formats | `@pageforge/formats` | `.txt`, `.md`, `.html`, `.rtf`, `.odt` | Connaître Electron |
| Vue | `@pageforge/editor-ui` | Rendre, éditer, barre d'outils, i18n | Connaître le disque ou Electron |
| Coque | `@pageforge/desktop` | Fenêtre, menus, disque, IPC, récupération | Décider du contenu du document |

**Règle de propriété.** Le modèle possède tout ce que l'éditeur ne représente
pas encore. Une édition dans l'UI ne peut pas effacer un champ qu'elle
n'affiche jamais (notes, en-têtes étrangers, parties OOXML conservées).

**Règle des erreurs.** Les pertes à l'import ou à l'export sont des données
(`CompatibilityReport` : `preserved`, `degraded`, `dropped`, `parts`), pas
des messages figés dans la couche fichier. L'interface les dit dans la
langue de son lecteur.

**Règle des macros.** Aucune exécution de VBA, aucune conservation de projet
macro comme exécutable : une partie `vbaProject` est signalée `dropped` (ou
recopiée inertement si un jour on choisit la fidélité binaire sans
exécution — aujourd'hui : signalée et absente à l'écriture).

## Processus Electron

- **Main** : seule porte d'accès au disque, menus, dialogues, journal de
  récupération, impression.
- **Preload** : pont IPC typé, sandboxé, sans Node exposé au renderer.
- **Renderer** : React + `@pageforge/editor-ui`, modèle en mémoire,
  autosave qui envoie des octets au main.

## Vérification

| Harnais | Rôle |
| --- | --- |
| Vitest | Unitaire modèle / I/O / formats / shell |
| `tools/docx-verify` | Relecture par `python-docx` (lecteur indépendant) |
| `tools/word` | Microsoft Word via AppleScript (ce Mac) |
| `tools/libreoffice` | `soffice` en conversion / relecture |
