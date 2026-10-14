# Architecture

## Couches

```
.docx ──readDocument──▶ DocumentModel ──toEditorState──▶ éditeur (renderer)
                            ▲   (source de vérité)              │
                            └────── fromEditorState ◀───────────┘
DocumentModel ──writeDocument──▶ .docx (+ CompatibilityReport)
DocumentModel ──documentToPdf──▶ .pdf (signets + liens)
```

| Couche | Paquet | Responsabilité | Interdits |
| --- | --- | --- | --- |
| Modèle | `@pageforge/model` | Blocs, runs, styles, sections, drawings, notes, commentaires, révisions, champs, publipostage | DOM, Node, dépendance externe |
| Fichiers Word | `@pageforge/docx-io` | OOXML WordprocessingML + DrawingML, rapport | Accès disque, `node:*` (hors tests) |
| Orthographe | `@pageforge/spell` | Dictionnaires Hunspell-compatibles FR/EN/DE, grammaire, synonymes | Electron |
| Autres formats | `@pageforge/formats` | `.txt`, `.md`, `.html`, `.rtf`, `.odt` | Connaître Electron |
| Vue | `@pageforge/editor-ui` | Rendre, éditer, barre d'outils, panneau révisions, i18n | Accès disque |
| Coque | `@pageforge/desktop` | Fenêtre, menus, disque, IPC, récupération, PDF | Décider du contenu du document |

**Règle de propriété.** Le modèle possède tout ce que l'éditeur ne représente
pas encore. Une édition dans l'UI ne peut pas effacer un champ qu'elle
n'affiche jamais.

**Règle des erreurs.** Les pertes sont des données (`CompatibilityReport` :
`preserved`, `degraded`, `dropped`, `parts`).

**Règle des macros.** Aucune exécution de VBA : `vbaProject` → `dropped`.

## DrawingML

Les blocs `image`, `shape` et `textBox` portent une `DrawingGeometry`
(`widthEmu`, `heightEmu`, `wrap`, `position`). L'écriture produit
`wp:inline` ou `wp:anchor` + `pic:pic` / `wps:wsp` ; la lecture reconstitue
média (`word/media/*`) et mode d'habillage.

## En-têtes, notes, champs

- Sections : `header` / `footer` / `headerFirst` / `footerEven`…
- Notes : parties `footnotes.xml` / `endnotes.xml` / `comments.xml`
- Champs : `w:fldChar` + `w:instrText` (TOC, INDEX, REF, PAGE, MERGEFIELD)

## Processus Electron

- **Main** : disque, menus, dialogues, récupération, impression.
- **Preload** : pont IPC typé, sandboxé.
- **Renderer** : React + editor-ui ; PDF généré côté renderer (`documentToPdf`).

## Vérification

| Harnais | Rôle |
| --- | --- |
| Vitest | Unitaire modèle / I/O / formats / spell / shell / corpus |
| `tools/docx-verify` | Relecture `python-docx` |
| `tools/word` | Microsoft Word via AppleScript |
| `tools/libreoffice` | `soffice` conversion / relecture |
| `tools/differential` | Corpus riche multi-fonctions |
