# Exporter en PDF

Dans l’application desktop, l’export PDF utilise le moteur Chromium
(`printToPDF`) : polices Unicode (accents, CJK selon le système), images,
vraie pagination (sauts de page y compris **au milieu d’un paragraphe**),
sections avec `@page` nommées (portrait / paysage), tableaux, liens internes
(TdM, renvois), **signets** (`generateDocumentOutline`), graphiques en SVG et
équations en MathML.

Menu Fichier → Exporter PDF.

Les exports PDF répétés dans la même session utilisent un fichier HTML
temporaire (pas une data URL), pour éviter les échecs au second export.
