# Compatibilité

Ce document décrit **ce qui est mesuré**, pas ce qui est espéré. Chaque lecture
et chaque écriture produit un `CompatibilityReport` (`preserved`, `degraded`,
`dropped`, `parts`). Un élément ne peut pas être à la fois `preserved` et
`degraded`/`dropped`.

## Préservé à l'aller-retour (prouvé par tests d'égalité)

Corpus : `fixtures/corpus/*.docx` (**19** fichiers, dont `17-formulaire-sdt` et
`18-long-100p`). Les compteurs OOXML (orig vs PageForge) sont **égaux** —
y compris `bold`, `strike`, `dstrike`, `hl`, `shd`, `numPr`, `sdtchk`, `media`
(images d'en-tête) — dans `tools/differential/test/corpus-equality.test.ts`.
Les textes de paragraphes (python-docx) sont comparés mot à mot.

| Élément | Vérification |
| --- | --- |
| Texte, gras/italique/souligné/barré/**barré double**/surlignage/**ombrage run**, polices, couleurs | Modèle + DOM OOXML |
| Exposant / indice (`vertAlign`), petites capitales, tabulations, sauts de page | runs structurés + fusion à l'écriture |
| Styles paragraphe/caractère/tableau + `basedOn` + `outlineLvl` | `styles.xml` |
| Alignement, retraits, interligne, listes via `numbering.xml` | `pStyle`, `jc`, `ind`, `spacing`, `numPr` |
| Tableaux : `gridSpan`, `vMerge`, trames, largeurs, **tableaux imbriqués** | `tbl` / `tcPr` |
| Sections multiples : colonnes, paysage, bordures, `pgNumType` | `sectPr` inline |
| Images DrawingML (corps **et** en-têtes/pieds via `headerN.xml.rels`) | runs + `drawing` |
| Formes / zones de texte (y compris `mc:AlternateContent`) | DrawingML |
| Hyperliens (anchor + relations externes) | `w:hyperlink` |
| En-têtes / pieds (défaut, première, pair) | `headerReference` / `footerReference` |
| Notes + appels ; commentaires + ranges | parties XML |
| Révisions `w:ins` / `w:del` / `rPrChange` / marques de paragraphe | sans duplication ni gras fantômes |
| Cases modernes `w14:checkbox` (SDT) + FORMCHECKBOX legacy | `sdt` opaque + `ffData` |
| TdM / INDEX / REF / MERGEFIELD / DATE / FORM* (texte mixte conservé) | champs |
| Équations OMML (import + `^` `/` `sqrt()` depuis l'UI) | `m:oMath` / `m:sSup` / `m:f` / `m:rad` |
| Graphiques `c:chart` + séries/catégories (import **et** création UI) | `word/charts/*` |
| Métadonnées titre / auteur | `docProps/core.xml` |

## PDF (chemin applicatif `printToPDF`)

Testé via Electron (`apps/desktop/scripts/print-pdf-cli.mjs`) — **pas** seulement
l'exportateur pdf-lib de secours :

| Critère | Statut |
| --- | --- |
| Accents / Unicode | oui (extrait PDF) |
| En-têtes / pieds + PAGE | oui (`headerTemplate` / `footerTemplate`) |
| Notes de bas de page | oui (bloc final + appels) |
| Signets `/Outlines` | oui (injection pdf-lib après print) |
| Paysage par section | oui (`@page` nommées, MediaBox) |
| OMML → MathML | oui |
| Pages ≈ LibreOffice | égalité stricte sur la plupart des fichiers ; ±1 si notes, ±2 sur `18-long` |

## Dégradé (annoncé)

| Élément | Statut |
| --- | --- |
| Filigrane VML WordArt | Modèle `watermark` ; pas de VML WordArt complet |
| Habillage wrapPolygonal | Approximé vers square / tight |
| Image sans média associé | Placeholder texte (`degraded: images`) |
| Graphique sans données ni partie | Texte de secours + `degraded` |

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
| `.odt` | première version | oui | Paragraphes + titres + **`text:table`** |
| `.pdf` | — | export | App : Chromium `printToPDF` (voir ci-dessus). Export Node (tests annexes) : `pdf-lib-export.ts`. |

## Correcteur

Les dictionnaires Hunspell (`dictionary-fr` / `-en` / `-de`, licences libres)
sont chargés dans le **process main** Electron (`@pageforge/spell/node`) et
exposés au renderer via IPC. Le thésaurus (`@pageforge/spell/browser`) reste
local au renderer. Ne jamais importer `@pageforge/spell` (entrée Node) dans le
bundle renderer.

## Tests Word — sécurité

`close every document saving no` est **interdit**. Le harness ne ferme que les
documents ouverts par le test, identifiés par leur nom de fichier exact.
