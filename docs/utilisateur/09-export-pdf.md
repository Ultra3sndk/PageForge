# Exporter en PDF

Dans l’application desktop, l’export PDF utilise le module
`apps/desktop/src/main/pdf-print.ts` (`htmlToPdf` → Chromium `printToPDF`) —
**exactement le même code** que les tests (le CLI bundlé importe ce module,
il ne le réimplémente pas).

Fonctionnalités prouvées sur le corpus :

- polices Unicode (accents réellement présents dans le PDF extrait) ;
- images du corps et des en-têtes ;
- vraie pagination (sauts de page, y compris au milieu d’un paragraphe) ;
- sections avec `@page` CSS nommées (portrait **et** paysage) ;
- en-têtes / pieds **par section**, avec **première page** et **pages paires**
  distinctes quand le document Word les définit ;
- notes de bas de page en fin de section (sans entrée parasite « No Reference ») ;
- tableaux, liens internes (TdM, renvois) ;
- **signets hiérarchiques** (titres → `/Outlines`, destinations et niveaux) ;
- graphiques en SVG et équations en MathML (fractions, exposants, **Σ**, **∫**,
  **matrices**) — rendues **une seule fois**.

Menu Fichier → Exporter PDF.

Les exports PDF répétés dans la même session utilisent un fichier HTML
temporaire (pas une data URL), pour éviter les échecs au second export.

> Note technique : Electron 44 plante si l’on passe `pageSize` en microns ;
> PageForge s’appuie uniquement sur `preferCSSPageSize` et les règles `@page`.
> Ne jamais attendre `did-finish-load` *après* `await loadURL` (deadlock).
