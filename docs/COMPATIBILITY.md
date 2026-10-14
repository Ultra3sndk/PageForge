# Compatibilité

Ce document décrit **ce qui est mesuré**, pas ce qui est espéré. Chaque lecture
et chaque écriture produit un `CompatibilityReport` (`preserved`, `degraded`,
`dropped`, `parts`). Un élément ne peut pas être à la fois `preserved` et
`degraded`/`dropped`.

## Préservé à l'aller-retour (prouvé par tests d'égalité)

Corpus : `fixtures/corpus/*.docx` (**15** fichiers). Les compteurs OOXML
(orig vs PageForge) sont **égaux** dans
`tools/differential/test/corpus-equality.test.ts`.

| Élément | Vérification |
| --- | --- |
| Texte, gras/italique/souligné/barré/surlignage, polices, couleurs | Modèle + DOM OOXML |
| Exposant / indice (`vertAlign`), petites capitales, tabulations, sauts de page | runs structurés |
| Styles paragraphe/caractère/tableau + `basedOn` + `outlineLvl` | `styles.xml` |
| Alignement, retraits, interligne, listes via `numbering.xml` | `pStyle`, `jc`, `ind`, `spacing`, `numPr` |
| Tableaux : `gridSpan`, `vMerge`, trames, largeurs, **tableaux imbriqués** | `tbl` / `tcPr` |
| Sections multiples : colonnes, paysage, bordures, `pgNumType` | `sectPr` inline |
| Images DrawingML + **déduplication média** par chemin | runs + `drawing` |
| Formes / zones de texte (y compris `mc:AlternateContent`) | DrawingML |
| Hyperliens (anchor + relations externes) | `w:hyperlink` |
| En-têtes / pieds (défaut, première, pair) | `headerReference` / `footerReference` |
| Notes + appels ; commentaires + ranges | parties XML |
| Révisions `w:ins` / `w:del` / `rPrChange` / marques de paragraphe | sans strike forcé |
| TdM / INDEX / REF / MERGEFIELD / DATE / FORM* (texte mixte conservé) | champs |
| Équations OMML (import + génération depuis l'UI) | `m:oMath` |
| Graphiques `c:chart` + partie `word/charts/*` | DrawingML chart |
| Métadonnées titre / auteur | `docProps/core.xml` |

## Dégradé (annoncé)

| Élément | Statut |
| --- | --- |
| Filigrane VML WordArt | Modèle `watermark` ; pas de VML WordArt complet |
| Habillage wrapPolygonal | Approximé vers square / tight |
| Image sans média associé | Placeholder texte (`degraded: images`) |
| Graphique sans données ni partie | Texte de secours + `degraded` (plus de faux `preserved`) |

## Perdu (annoncé)

| Élément | Statut |
| --- | --- |
| Macros VBA (`vbaProject`) | `dropped` — jamais exécutées ni réécrites |
| Objets OLE / ActiveX | `dropped` (hors chart OOXML) |

## Formats hors `.docx`

| Format | Lecture | Écriture | Notes |
| --- | --- | --- | --- |
| `.txt` | oui | oui | UTF-8 |
| `.md` | oui (sous-ensemble) | oui | Titres, emphase, listes, liens, **tableaux GFM** |
| `.html` | oui (sous-ensemble) | oui | Scripts retirés ; **tableaux** |
| `.rtf` | première version | oui | Texte + b/i/u + **tableaux `\trowd`** |
| `.odt` | première version | oui | Paragraphes + titres + **`text:table` imbriqués** |
| `.pdf` | — | export | App : Chromium `printToPDF` (Unicode, images, pagination). Tests : pdf-lib + Noto Sans (OFL). Signets sans `/Next 0 0 R`. |

## Correcteur

Les dictionnaires Hunspell (`dictionary-fr` / `-en` / `-de`, licences libres)
sont chargés dans le **process main** Electron (`@pageforge/spell/node`) et
exposés au renderer via IPC. Le thésaurus (`@pageforge/spell/browser`) reste
local au renderer. Ne jamais importer `@pageforge/spell` (entrée Node) dans le
bundle renderer.
