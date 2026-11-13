# Architecture

## Couches

```
.docx ──readDocument──▶ DocumentModel ──toEditorState──▶ éditeur (renderer)
                            ▲   (source de vérité)              │
                            └────── fromEditorState ◀───────────┘
DocumentModel ──writeDocument──▶ .docx (+ CompatibilityReport)
DocumentModel ──writeDocument──▶ .docx ──soffice writer_pdf_Export──▶ .pdf
```

| Couche | Paquet | Responsabilité | Interdits |
| --- | --- | --- | --- |
| Modèle | `@pageforge/model` | Blocs, runs, styles, sections, drawings, notes, commentaires, révisions, champs, OMML | DOM, Node |
| Fichiers Word | `@pageforge/docx-io` | OOXML WordprocessingML + DrawingML + charts, rapport | Accès disque (hors tests) |
| Orthographe | `@pageforge/spell` | `/node` = Hunspell ; `/browser` = thésaurus/grammaire | Renderer n'importe pas `/node` |
| Autres formats | `@pageforge/formats` | `.txt`, `.md`, `.html`, `.rtf`, `.odt` | Connaître Electron |
| Vue | `@pageforge/editor-ui` | Éditer, outils, révisions ; spell via callback IPC | Accès disque, `node:fs` |
| Coque | `@pageforge/desktop` | Fenêtre, menus, disque, IPC spell, export PDF LibreOffice, récupération | Décider du contenu |

**Règle de propriété.** Le modèle possède tout ce que l'éditeur ne représente
pas encore. Une édition dans l'UI ne peut pas effacer un champ qu'elle
n'affiche jamais.

**Règle des erreurs.** Les pertes sont des données (`CompatibilityReport`).

**Règle des macros.** Aucune exécution de VBA : `vbaProject` → `dropped`.

**Règle du correcteur.** Les dictionnaires Hunspell ne sont jamais bundlés dans
le renderer. Le main charge `@pageforge/spell/node` ; le renderer appelle
`window.pageforge.spellCheck`.

## DrawingML et charts

Images, formes, zones de texte (`wp:inline` / `wp:anchor`). Les graphiques
écrivent `word/charts/chartN.xml` + relation + `c:chart` dans un `w:drawing`.

## En-têtes, notes, champs

- Sections : `header` / `footer` / `headerFirst` / `footerEven`…
- Notes : `footnotes.xml` / `endnotes.xml` / `comments.xml`
- Champs : `w:fldChar` + `w:instrText` (TOC, INDEX, REF, PAGE, MERGEFIELD, FORM*) ;
  texte hors champ jamais fusionné dans le résultat ; `fldSimple` / `instrText` préservés

## Processus Electron

- **Main** : disque, menus, dialogues, récupération, impression, **spell**,
  **export PDF** (`docxBytesToPdf` → LibreOffice headless).
- **Preload** : pont IPC injecté, sandboxé.
- **Renderer** : React + editor-ui ; export PDF = `writeDocument` puis IPC
  `exportPdf` (bytes docx → PDF).

## Vérification

| Harnais | Rôle |
| --- | --- |
| Vitest | Unitaire modèle / I/O / formats / spell / PDF / égalité corpus |
| `pnpm smoke` | Démarrage Electron (`PAGEFORGE_READY`) — inclus dans `pnpm test` |
| `tools/docx-verify` | Relecture `python-docx` |
| `tools/word` | Microsoft Word via AppleScript / LaunchServices |
| `tools/libreoffice` | `soffice` conversion / pages PDF |
| `tools/differential` | Corpus, comptes OOXML égaux, PDF PageForge = LO |

## Schéma d'ensemble (Mermaid)

> Section ajoutée le 13 nov 2026 lors de l'audit de documentation.

```mermaid
flowchart LR
  subgraph Desktop["@pageforge/desktop (Electron)"]
    MAIN["main<br/>disque, menus, récupération, impression,<br/>spell Hunspell, export PDF"] <-->|IPC window.pageforge| PRE["preload (sandboxé)"]
    PRE <--> REN["renderer<br/>React + @pageforge/editor-ui"]
  end
  REN --> DOCX["@pageforge/docx-io<br/>readDocument / writeDocument<br/>OOXML, DrawingML, charts, CompatibilityReport"]
  REN --> FMT["@pageforge/formats<br/>txt, md, html, rtf, odt"]
  DOCX --> MODEL["@pageforge/model<br/>DocumentModel (source de vérité)"]
  REN -->|spellCheck| MAIN
  MAIN --> SPELL["@pageforge/spell/node<br/>dictionnaires FR/EN/DE"]
  MAIN -->|docx temporaire| LO["LibreOffice headless<br/>soffice writer_pdf_Export<br/>verrou /tmp/pageforge-soffice.lock"]
  LO --> PDF[".pdf"]
  MAIN --> UD["userData/recovery"]
  TOOLS["tools/ : docx-verify (python-docx), libreoffice, word, differential"] -.-> DOCX
```
