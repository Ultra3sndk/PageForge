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
| Texte, gras/italique/souligné/barré/**barré double**/surlignage/**ombrage run**, polices, couleurs | Modèle + DOM OOXML |
| Exposant / indice (`vertAlign`), petites capitales, tabulations, sauts de page | runs structurés + fusion à l'écriture |
| Styles paragraphe/caractère/tableau + `basedOn` + `outlineLvl` | `styles.xml` |
| Alignement, retraits, interligne, listes via `numbering.xml` | `pStyle`, `jc`, `ind`, `spacing`, `numPr` |
| Tableaux : `gridSpan`, `vMerge`, trames, largeurs, **tableaux imbriqués** | `tbl` / `tcPr` |
| Sections multiples : colonnes, paysage, bordures, `pgNumType` | `sectPr` inline, **ordre CT_SectPr** validé |
| Images DrawingML (corps **et** en-têtes/pieds via `headerN.xml.rels`) | runs + `drawing` |
| Formes / zones de texte (y compris `mc:AlternateContent`) | DrawingML |
| Hyperliens (anchor + relations externes) | `w:hyperlink` |
| En-têtes / pieds (défaut, première, pair) | `headerReference` / `footerReference` |
| Notes + appels ; commentaires + ranges | parties XML |
| Révisions `w:ins` / `w:del` / `rPrChange` / marques de paragraphe | sans duplication ni gras fantômes |
| Cases modernes `w14:checkbox` (SDT) + FORMCHECKBOX legacy | `sdt` opaque + `ffData` |
| TdM / INDEX / REF / MERGEFIELD / DATE / FORM* (texte mixte hors champ) | champs : pas de fusion à travers `fldChar` / `fldSimple` ; `instrText` + résultat préservés |
| Signets `bookmarkStart`/`bookmarkEnd` (ids appariés) | cibles REF / TOC résolubles |
| Équations OMML (import + `^` `/` `sqrt()` / `nary` Σ∫ / matrices depuis l'UI) | `m:oMath` / MathML |
| Graphiques `c:chart` + séries/catégories (import **et** création UI) | `word/charts/*` |
| Métadonnées titre / auteur | `docProps/core.xml` |

## PDF (chemin applicatif : docx → LibreOffice `writer_pdf_Export`)

**LibreOffice est requis** pour l’export PDF. PageForge écrit un `.docx`
temporaire via `writeDocument`, puis appelle `soffice` headless
(`apps/desktop/src/main/libreoffice-pdf.ts`) avec `ExportBookmarks`,
`UseTaggedPDF`, `EmbedStandardFonts`, etc. Profil `UserInstallation` isolé
par export.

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
| Pages = LibreOffice direct du même docx PF | **égalité exacte** pour tout le corpus |
| `PAGEFORGE_SOFFICE` invalide | erreur explicite (pas de repli) |
| Verrou soffice orphelin | PID dans le lock ; nettoyage si processus mort |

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
