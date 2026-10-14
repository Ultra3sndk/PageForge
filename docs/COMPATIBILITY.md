# Compatibilité

Ce document décrit **ce qui est mesuré**, pas ce qui est espéré. Chaque lecture
et chaque écriture produit un `CompatibilityReport` (`preserved`, `degraded`,
`dropped`, `parts`).

## Préservé à l'aller-retour

| Élément | Vérification |
| --- | --- |
| Texte, gras/italique/souligné, polices, couleurs | Modèle + OOXML |
| Styles, alignement, retraits, interligne, listes | `pStyle`, `jc`, `ind`, `spacing`, `numPr` |
| Tableaux simples | `tbl` / `tr` / `tc` |
| Mise en page (papier, orientation, marges, colonnes) | `sectPr` / `pgSz` / `pgMar` / `cols` |
| Images DrawingML + média binaire | `w:drawing` / `a:blip` / `word/media` |
| Formes et zones de texte + habillage | `wps:wsp`, `wp:wrap*` |
| En-têtes / pieds (défaut, première, pair) | `headerReference` / `footerReference` |
| Notes de bas / de fin | `footnotes.xml` / `endnotes.xml` |
| Commentaires | `comments.xml` |
| TdM / INDEX / REF (champs) | `fldChar` + `instrText` |
| Métadonnées titre / auteur | `docProps/core.xml` |

## Dégradé (annoncé)

| Élément | Statut |
| --- | --- |
| Graphiques intégrés | Conservés dans le modèle ; export docx en placeholder texte |
| Hyperliens relationnels externes | Texte + URL ; relations `hyperlink` partielles |
| Filigrane VML WordArt | Modèle `watermark` ; pas de VML complet |
| RTF / ODT riches | Sous-ensemble texte + styles |
| Image sans média associé | Placeholder texte (`degraded: images`) |

## Perdu (annoncé)

| Élément | Statut |
| --- | --- |
| Macros VBA (`vbaProject`) | `dropped` — jamais exécutées ni réécrites |
| Objets OLE / ActiveX | `dropped` |

## Formats hors `.docx`

| Format | Lecture | Écriture | Notes |
| --- | --- | --- | --- |
| `.txt` | oui | oui | UTF-8 |
| `.md` | oui (sous-ensemble) | oui | Titres, emphase, listes, liens |
| `.html` | oui (sous-ensemble) | oui | Scripts retirés |
| `.rtf` | première version | première version | Texte + b/i/u |
| `.odt` | première version | première version | Paragraphes + titres |
| `.pdf` | — | export avec signets et liens | Helvetica ; outlines + Link annots |

## Correcteur

`@pageforge/spell` fournit des dictionnaires intégrés FR/EN/DE (sous-ensemble
Hunspell) + chargement de lignes `.dic` via `loadHunspellWords`. Remplacer par
des dictionnaires complets sous `resources/dicts/` sans changer l'API.
