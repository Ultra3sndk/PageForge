# Exporter en PDF

Dans l’application desktop, l’export PDF utilise le moteur Chromium
(`printToPDF`) — **le même chemin que les tests** `apps/desktop/test/pdf.test.ts`
et le corpus `printToPDF` :

- polices Unicode (accents, CJK selon le système) ;
- images du corps et des en-têtes (via le modèle + template Chromium) ;
- vraie pagination (sauts de page, y compris au milieu d’un paragraphe) ;
- sections avec `@page` CSS nommées (portrait **et** paysage dans un même PDF) ;
- en-têtes / pieds avec numéros `PAGE` / `NUMPAGES` (`headerTemplate` /
  `footerTemplate`) ;
- notes de bas de page et notes de fin dans le HTML d’impression ;
- tableaux, liens internes (TdM, renvois) ;
- **signets** (titres → outline PDF, injectés après impression) ;
- graphiques en SVG et équations en MathML (y compris OMML importé de Word).

Menu Fichier → Exporter PDF.

Les exports PDF répétés dans la même session utilisent un fichier HTML
temporaire (pas une data URL), pour éviter les échecs au second export.

> Note technique : Electron 44 plante si l’on passe `pageSize` en microns ;
> PageForge s’appuie uniquement sur `preferCSSPageSize` et les règles `@page`.
