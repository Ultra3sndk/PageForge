# Compatibilité

Ce document décrit **ce qui est mesuré**, pas ce qui est espéré. Chaque lecture
et chaque écriture produit un `CompatibilityReport` (`preserved`, `degraded`,
`dropped`, `parts`). Un élément ne peut pas être à la fois `preserved` et
`degraded`/`dropped`.

## Préservé à l'aller-retour (prouvé par tests d'égalité)

Corpus : `fixtures/corpus/*.docx` (**25** fichiers, dont `23-avenant-revisions`
et `24-compte-rendu-sections`). Les compteurs OOXML (orig vs PageForge) sont
**égaux** — y compris `bold`, `strike`, `dstrike`, `hl`, `shd`, `numPr`,
`sdtchk`, `media` — dans `tools/differential/test/corpus-equality.test.ts`.
Les textes de paragraphes (python-docx) sont comparés mot à mot. Aucune règle
de test ne dépend d'un préfixe de nom de fichier.

| Élément | Vérification |
| --- | --- |
| Texte, gras/italique/souligné/barré/**barré double**/surlignage/**ombrage run**, polices, couleurs, styles caractère (`w:rStyle`), crénage/espacement/échelle (`w:spacing`, `w:w`, `w:kern`), U+2028 | Modèle + fusion DOM OOXML (`raw-merge.ts`) |
| Exposant / indice (`vertAlign`), petites capitales, tabulations, sauts de page et retours sous flottants (`w:br w:type="textWrapping" w:clear`) | runs structurés + fusion à l'écriture |
| Styles paragraphe/caractère/tableau + `basedOn` + `outlineLvl` + thèmes + `stylesWithEffects.xml` + polices embarquées (`.odttf`) | `styles.xml` + parties opaques |
| Alignement, retraits, interligne, espacements, bordures/trame § exactes, `keepNext`/`keepLines`, taquets, listes via `numbering.xml` | `pStyle`, `jc`, `ind`, `pBdr`, `shd`, `keepNext`, `keepLines`, `tabs`, `spacing`, `numPr` + fusion DOM `pPrRawXml` |
| Tableaux : flottants (`tblpPr`), largeurs `%`/`dxa`, `gridSpan`, `vMerge`, `tblHeader`, `cantSplit`, trames (`themeFill`), `vAlign`, `tcBorders`, `tblCellMar`, bordures étendues, **tableaux imbriqués** | `tbl` / `tblPr` / `tblBorders` / `trPr` / `tcPr` (`raw-merge.ts`) |
| Sections multiples : sauts continus (`w:type="continuous"`), colonnes, paysage, bordures, `pgNumType` | `sectPr` inline, **ordre CT_SectPr** validé |
| Images DrawingML (recadrages/effets/ancres, corps **et** en-têtes/pieds via `headerN.xml.rels`), VML `<w:pict>`, objets OLE `<w:object>` (`.bin`/`.emf`), SmartArt `<dgm:relIds>` (`word/diagrams/*`) | runs + `drawing` + `rawRels` + remappage DOM `dataModelExt` |
| Formes / zones de texte (y compris `mc:AlternateContent`) | DrawingML |
| Hyperliens (anchor + relations externes) | `w:hyperlink` |
| En-têtes / pieds (défaut, première, pair) | `headerReference` / `footerReference` |
| Notes + appels ; commentaires + ranges | parties XML |
| Révisions `w:ins` / `w:del` / `rPrChange` / marques de paragraphe | sans duplication ni gras fantômes |
| Cases modernes `w14:checkbox` (SDT) + FORMCHECKBOX legacy | `sdt` opaque + `ffData` |
| TdM / INDEX / REF / MERGEFIELD / DATE / IF / STYLEREF / formules tableau (`=SUM`/`AVERAGE`/`COUNT`/`MIN`/`MAX`) / FORM* | champs : pas de fusion à travers `fldChar` / `fldSimple` ; `instrText` + résultat évalué & préservé |
| Signets `bookmarkStart`/`bookmarkEnd` (ids appariés) | cibles REF / TOC résolubles |
| Équations OMML (import + `^` `/` `sqrt()` / `nary` Σ∫ / matrices / `mroot` / `msubsup` + rendu MathML dans l'éditeur) | `m:oMath` / MathML |
| Graphiques `c:chart` + séries/catégories (import **et** création UI `bar`/`line`/`pie`, `pieChart` sans axes illégaux) | `word/charts/*` |
| Filigrane texte VML WordArt (`PowerPlusWaterMarkObject` dans l’en-tête par défaut, rendu Word + LibreOffice PDF) | `w:pict` / `v:textpath` |
| Métadonnées titre, auteur, sujet, mots-clés, langue | `docProps/core.xml` |

## PDF (LibreOffice `writer_pdf_Export` prioritaire + moteur intégré en repli)

**LibreOffice** est utilisé en priorité pour l’export PDF afin de garantir la parité exacte avec le corpus OOXML (`apps/desktop/src/main/libreoffice-pdf.ts`, `ExportBookmarks`, `UseTaggedPDF`, `EmbedStandardFonts`, profil `UserInstallation` isolé). Lorsque LibreOffice n’est pas installé sur le poste (et que `PAGEFORGE_SOFFICE` n’est pas défini), PageForge bascule automatiquement vers son **moteur PDF vectoriel intégré** (`apps/desktop/src/main/fallback-pdf.ts`, HTML5 paginé assaini via `paginateDocument` + rendu fenêtre sandboxée `javascript: false`).

| Critère | Statut |
| --- | --- |
| Accents / Unicode | oui (extrait PDF) |
| En-têtes / pieds **par section** | oui (contenu du docx) |
| Page N sur M (champs PAGE / NUMPAGES) | oui |
| Notes de bas de page | oui |
| Signets `/Outlines` si titres | oui (`ExportBookmarks`) |
| Paysage par section | oui (MediaBox) |
| Équations OMML | oui (rendu LibreOffice) |
| Renvois REF mixtes (texte + champ + texte) | oui — pas de « Error: Reference source not found » (pdftotext) |
| Pages = LibreOffice direct du `.docx` original du corpus | **égalité exacte** sur les 25 fichiers |
| `PAGEFORGE_SOFFICE` invalide | erreur explicite (pas de repli) |
| Verrou soffice orphelin | création atomique (`linkSync`) + PID dans le lock ; nettoyage si processus mort |

## Dégradé (annoncé)

| Élément | Statut |
| --- | --- |
| Filigrane image (`kind: 'image'`) | Signalé `degraded: watermark` (les filigranes texte sont émis en VML WordArt natif préservé) |
| Habillage wrapPolygonal | Approximé vers square / tight (`wp:wrapPolygon` émis sur `tight`/`through`) |
| Image sans média associé | Placeholder texte (`degraded: images`) |
| Graphique sans données ni partie | Texte de secours + `degraded` |

## Perdu (annoncé)

| Élément | Statut |
| --- | --- |
| Macros VBA (`vbaProject`) | `dropped: macros` — uniquement si présent dans le `.docx` ; jamais exécutées ni réécrites |
| Objets OLE / ActiveX | `dropped` (hors chart OOXML) |

## Formats hors `.docx`

| Format | Lecture | Écriture | Notes |
| --- | --- | --- | --- |
| `.txt` | oui | oui | UTF-8 |
| `.md` | oui (sous-ensemble) | oui | Titres, emphase (`***`/`**`/`*`/`_`), listes, liens formatés, **tableaux GFM** aller-retour |
| `.html` | oui (sous-ensemble) | oui | Assainissement XSS complet (scripts, `on*`, `javascript:`/`vbscript:`/`data:text/html`) ; listes groupées et **tableaux** |
| `.rtf` | groupes / Unicode / CP1252 / **tableaux** | oui | Lecture et écriture paragraphes + `b`/`i`/`u` + `\uN`/`\'xx` + **tableaux `\trowd`/`\cell`/`\row`** aller-retour |
| `.odt` | oui (sous-ensemble ODF 1.2) | oui | Paragraphes + titres + **tableaux `table:table`** aller-retour |
| `.pdf` | — | export | LibreOffice requis (`libreoffice-pdf.ts`) |

## Correcteur

Les dictionnaires Hunspell (`dictionary-fr` / `-en` / `-de`, licences libres)
sont chargés dans le **processus main** (pas dans le renderer). Thésaurus
embarqué pour les synonymes courants. Voir `packages/spell`.

## Lecteur OOXML

`@pageforge/docx-io` marche un **DOM XML** (`@xmldom/xmldom`) — pas un parseur
à regex. Styles avec `basedOn`, sections, DrawingML, champs, notes, révisions,
OMML et charts sont lus/écrits via ce DOM.


## Audit 7 (15 oct. 2026)

- Ouverture Word : les 23 sorties PageForge s’ouvrent sans réparation ni gel (timeout test 40 s).
- Causes corrigées : `w:t` dans `w:del` (→ `w:delText`) ; `footnotePr`/`endnotePr` sans parties notes.

## Audit & durcissement global (déc. 2026)

- `CompatibilityReport` strictement monotone (`dropped > degraded > preserved`), `macros` uniquement si `vbaProject` présent, catégorie dédiée `watermark`.
- Relations OOXML scopées par partie (`header*`, `footer*`, `footnotes`, `endnotes`, `comments`), ordre `CT_PPr`/`CT_RPr` et `sectPr` avant `</w:pPr>`, parseur XML strict sur erreur fatale.
- Parité PDF corpus vérifiée contre le `.docx` **original** du corpus (fin de la tautologie), 25/25 égaux.
