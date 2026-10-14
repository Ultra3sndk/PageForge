# Compatibilité

Ce document décrit **ce qui est mesuré**, pas ce qui est espéré. Chaque lecture
et chaque écriture produit un `CompatibilityReport` (`preserved`, `degraded`,
`dropped`, `parts`). Un élément ne peut pas être à la fois `preserved` et
`degraded`/`dropped`.

## Préservé à l'aller-retour (prouvé par tests)

| Élément | Vérification |
| --- | --- |
| Texte, gras/italique/souligné/**barré**/surlignage, polices, couleurs | Modèle + DOM OOXML |
| Styles paragraphe/caractère/tableau + `basedOn` + `outlineLvl` | `styles.xml` complet ; titres FR `TitreN` |
| Alignement, retraits, interligne, listes via `numbering.xml` | `pStyle`, `jc`, `ind`, `spacing`, `numPr` |
| Tableaux : `gridSpan`, `vMerge`, trames, largeurs, **tableaux imbriqués** | `tbl` / `tcPr` |
| Sections multiples (sectPr dans pPr) : colonnes, paysage, bordures | `sections[]` + `sectionBreak` |
| Images DrawingML + média binaire **sans perdre le texte du paragraphe** | runs + `drawing` |
| Formes / zones de texte (`wps:cNvSpPr`, `txbxContent`) | DrawingML valide Word |
| Hyperliens (anchor + relations externes) | plus de récursion infinie |
| En-têtes / pieds (défaut, première, pair) | `headerReference` / `footerReference` |
| Notes + **appels** `footnoteReference` / `endnoteReference` | corps + `footnotes.xml` |
| Commentaires + `commentRange*` / `commentReference` | corps + `comments.xml` |
| Révisions `w:ins` / `w:del` | `revisions[]` + réécriture |
| TdM / INDEX / REF / MERGEFIELD / DATE / FORM* | champs `fldChar` / `fldSimple` |
| Équations OMML (XML brut) | `EquationBlock.omml` |
| Métadonnées titre / auteur | `docProps/core.xml` |

Corpus de non-régression : `fixtures/corpus/*.docx` (11 fichiers Word).

## Dégradé (annoncé)

| Élément | Statut |
| --- | --- |
| Graphiques chart OOXML | Partie binaire conservée si présente ; sinon placeholder |
| Filigrane VML WordArt | Modèle `watermark` ; pas de VML WordArt complet |
| Habillage complexe (wrapPolygonal) | Approximé vers square / tight |
| PDF | Texte + tableaux en lignes + placeholders images ; signets via `outlineLvl` / TitreN |
| Image sans média associé | Placeholder texte (`degraded: images`) |

## Perdu (annoncé)

| Élément | Statut |
| --- | --- |
| Macros VBA (`vbaProject`) | `dropped` — jamais exécutées ni réécrites |
| Objets OLE / ActiveX | `dropped` (hors chart préservé en opaque) |

## Formats hors `.docx`

| Format | Lecture | Écriture | Notes |
| --- | --- | --- | --- |
| `.txt` | oui | oui | UTF-8 |
| `.md` | oui (sous-ensemble) | oui | Titres, emphase, listes, liens, **tableaux GFM** |
| `.html` | oui (sous-ensemble) | oui | Scripts retirés ; **tableaux** |
| `.rtf` | première version | oui | Texte + b/i/u + **tableaux `\trowd`** |
| `.odt` | première version | oui | Paragraphes + titres + **`text:table`** |
| `.pdf` | — | export | Signets (Titre/Heading), liens URI, tableaux en texte |

## Correcteur

`@pageforge/spell` charge de **vrais** dictionnaires Hunspell via `nspell` +
`dictionary-fr` / `dictionary-en` / `dictionary-de` (licences libres), plus un
thésaurus embarqué et des règles de grammaire simples.
