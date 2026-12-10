# Compatibilité et formats

PageForge ouvre et enregistre :

- **`.docx`** (format maître, avec `CompatibilityReport` monotone et fusion DOM sans perte) : styles & thèmes, polices embarquées (`.odttf`), `stylesWithEffects`, taquets de tabulation `<w:tabs>`, espacements Avant/Après, `keepNext`/`keepLines`, bordures et trame de paragraphe exactes (`<w:pBdr>`, `<w:shd>`), tableaux flottants (`<w:tblpPr>`) et imbriqués, fusions horizontales (`gridSpan`) et verticales (`<w:vMerge>`), ligne d’en-tête répétée (`<w:tblHeader/>`), ligne insécable (`<w:cantSplit/>`), bordures et alignements de cellules/tableaux (`<w:tblBorders>`, `<w:tcBorders>`, `<w:vAlign>`), sections continues (`<w:type w:val="continuous"/>`), DrawingML (recadrages/effets/ancres), SmartArt, objets OLE (`<w:object>`), VML (`<w:pict>`), graphiques `c:chart`, OMML, filigrane VML WordArt, en-têtes/pieds par section (`default`/`first`/`even`), notes, commentaires, révisions et champs (`TOC`, `INDEX`, `REF`, `MERGEFIELD`, `IF`, `STYLEREF`, formules de tableau). Les macros VBA restent strictement exclues (`perdu: macros`).
- **`.txt`, `.md`, `.html`/`.htm`, `.rtf`, `.odt`** — tableaux conservés en aller-retour en Markdown (GFM), HTML (assaini anti-XSS), RTF (`\trowd`/`\cell`/`\row`) et ODT (`table:table`).
- **`.pdf`** — export fidèle via LibreOffice headless (`writer_pdf_Export`) en priorité, avec **moteur PDF autonome intégré en repli** lorsqu’aucun LibreOffice n’est installé, incluant l’export en lot du publipostage.

Après chaque import / export `.docx`, la barre d’état résume les éléments dégradés ou perdus (ex. `perdu: macros` si un projet VBA `vbaProject` est présent). Corpus de non-régression : **25** fichiers `.docx` validés sur 43 compteurs OOXML, schéma `CT_SectPr` et parité PDF LibreOffice.

Voir aussi [COMPATIBILITY.md](../COMPATIBILITY.md).
