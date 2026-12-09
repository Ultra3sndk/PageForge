# Compatibilité et formats

PageForge ouvre et enregistre :

- **`.docx`** (format maître, avec `CompatibilityReport` monotone) : styles & thèmes, taquets de tabulation `<w:tabs>`, bordures de tableaux `<w:tblBorders>`, tableaux imbriqués, DrawingML, graphiques `c:chart`, OMML, filigrane VML WordArt, en-têtes/pieds par section, notes, commentaires, révisions et champs (`TOC`, `INDEX`, `REF`, `MERGEFIELD`, `IF`, `STYLEREF`, formules de tableau).
- **`.txt`, `.md`, `.html`/`.htm`, `.rtf`, `.odt`** — tableaux conservés en aller-retour en Markdown (GFM), HTML (assaini anti-XSS), RTF (`\trowd`/`\cell`/`\row`) et ODT (`table:table`).
- **`.pdf`** — export fidèle via LibreOffice headless (`writer_pdf_Export`), incluant l’export en lot du publipostage.

Après chaque import / export `.docx`, la barre d’état résume les éléments dégradés ou perdus (ex. `perdu: macros` si un projet VBA `vbaProject` est présent). Corpus de non-régression : **25** fichiers `.docx` validés sur 43 compteurs OOXML, schéma `CT_SectPr` et parité PDF LibreOffice.

Voir aussi [COMPATIBILITY.md](../COMPATIBILITY.md).
