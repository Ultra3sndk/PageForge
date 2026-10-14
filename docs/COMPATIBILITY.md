# Compatibilité

Ce document décrit **ce qui est mesuré**, pas ce qui est espéré. Chaque lecture
et chaque écriture produit un `CompatibilityReport` (`preserved`, `degraded`,
`dropped`, `parts`), affiché dans l'application avant tout enregistrement qui
perdrait quelque chose.

Le rapport est de la **donnée**, pas des phrases : il nomme les fonctions
concernées (`macros`, `trackedChanges`, `embeddedObjects`…) et l'interface les
dit dans la langue de son lecteur.

## Aujourd'hui (phases 0–5, première version utile)

### Préservé à l'aller-retour

| Élément | Vérification |
| --- | --- |
| Texte des paragraphes | Test d'aller-retour modèle ↔ docx |
| Gras, italique, souligné | Modèle + OOXML `<w:b>/<w:i>/<w:u>` |
| Police, taille, couleur de run | `rFonts`, `sz`, `color` |
| Styles de paragraphe (`Normal`, `Heading1`…) | `pStyle` |
| Alignement | `jc` left/center/right/both |
| Retraits et interligne | `ind`, `spacing` (écrits ; lus) |
| Listes (niveau 0, bullet vs number) | `numPr` simplifié |
| Tableaux simples | `tbl` / `tr` / `tc` |
| Mise en page (papier, orientation, marges) | `sectPr` / `pgSz` / `pgMar` |
| Métadonnées titre / auteur | `docProps/core.xml` |

### Dégradé (annoncé)

| Élément | Statut |
| --- | --- |
| Images | Placeholder texte à l'écriture ; DrawingML à venir |
| Table des matières | Texte « [Table of contents] » ; champs TOC à venir |
| Notes / commentaires / révisions | Portés par le modèle ; pas encore de parties OOXML dédiées |
| En-têtes et pieds | Signalés `degraded` s'ils existent à la lecture ; pied UI simple |
| Hyperliens | Texte conservé ; relations `hyperlink` incomplètes |
| RTF / ODT riches | Sous-ensemble texte + styles |

### Perdu (annoncé)

| Élément | Statut |
| --- | --- |
| Macros VBA (`vbaProject`) | `dropped` — jamais exécutées ni réécrites |
| Objets OLE / ActiveX | `dropped` |

### Formats hors `.docx`

| Format | Lecture | Écriture | Notes |
| --- | --- | --- | --- |
| `.txt` | oui | oui | UTF-8 |
| `.md` | oui (sous-ensemble) | oui | Titres, emphase, listes, liens |
| `.html` | oui (sous-ensemble) | oui | Scripts retirés |
| `.rtf` | première version | première version | Texte + b/i/u |
| `.odt` | première version | première version | Paragraphes + titres |
| `.pdf` | — | export minimal | Helvetica, texte brut |

Les harnais `python-docx`, LibreOffice et Microsoft Word mesurent la réalité
au-delà de notre propre lecteur — voir `tools/*/README.md`.
