# Feuille de route

Périmètre visé : traitement de texte **N1** — fichiers `.docx` du quotidien,
mono-utilisateur, trois OS (macOS, Windows 11, Linux), plus import/export
`.odt`, `.rtf`, `.txt`, `.md`, `.html`. Les **macros VBA** restent exclues
par décision. L'édition collaborative temps réel est hors périmètre.

## Phases socle (0–5)

- [x] **Phase 0 — Socle** : monorepo pnpm, TypeScript strict, Electron.
- [x] **Phase 1 — Éditeur riche** : styles, listes, undo, zoom, rechercher.
- [x] **Phase 2 — Mise en page** : tableaux, liens, sauts, modèle notes/révisions.
- [x] **Phase 3 — Formats** : docx + txt/md/html/rtf/odt + `CompatibilityReport`.
- [x] **Phase 4 — Vérification** : Vitest, python-docx, LibreOffice, Word AppleScript.
- [x] **Phase 5 — Produit** : icônes, autosave, récupération.

## Lots parité Word (sauf VBA)

- [x] **Lot 1 — DrawingML** : images, formes, zones de texte, habillage.
- [x] **Lot 2 — En-têtes / pieds riches** : première page, pair/impair, PAGE.
- [x] **Lot 3 — Références** : TdM, index, légendes, renvois.
- [x] **Lot 4 — Notes et commentaires** : appels dans le corps + panneau UI.
- [x] **Lot 5 — Suivi des modifications** : ins/del/rPrChange + comparaison UI.
- [x] **Lot 6 — Correcteur** : Hunspell FR/EN/DE dans le **main** + thésaurus.
- [x] **Lot 7 — PDF** : printToPDF (app) + pdf-lib/Noto (tests), images, pagination.
- [x] **Lot 8 — Champs avancés** : publipostage, formulaires, OMML, `c:chart`.
- [x] **Lot 9 — Mise en page avancée** : colonnes, sections, orientation, bordures.
- [x] **Lot 10 — Tests différentiels** : corpus **17** docx, comptes **égaux**,
      textes paragraphes, pages LO, Word (fermeture ciblée), python-docx.

## Correctifs audit n°2 (14 oct. 2026, 20 h 40)

- [x] Dictionnaires hors renderer (`createRequire` cassait l'UI) ; `pnpm smoke` dans `pnpm test`.
- [x] PDF Unicode / images / pagination / signets sans `/Next` nul.
- [x] Graphiques `c:chart` + OMML depuis l'UI.
- [x] Révisions de format, marques de paragraphe ; plus de strike forcé sur `w:del`.
- [x] Paragraphes mixtes (formulaires + texte) ; sauts de page inline.
- [x] `vertAlign`, `smallCaps`, `w:tab`, `w:br` ; signets sans double écriture.
- [x] Dédup média ; tableaux imbriqués ODT.
- [x] Corpus audit + tests d'égalité des compteurs.

## Correctifs audit n°3 (14 oct. 2026, ~22 h)

- [x] Lint ESLint + typecheck verts ; exportateur pdf-lib hors `renderer/`.
- [x] Test Word : plus de `close every document` — fermeture par nom uniquement.
- [x] Clés d'égalité : `bold`, `strike`, `hl`, `shd`, `numPr`, `sdtchk` + textes.
- [x] SDT `w14:checkbox` ; fusion des runs (plus de gras/rPrChange fantômes).
- [x] Graphique UI → `chartN.xml` avec séries/catégories ; OMML `sSup`/`f`/`rad`.
- [x] `printToPDF` : outline, `@page` nommées (paysage), MathML, SVG, temp file
      (exports PDF répétés), saut de page mid-paragraphe, liens internes.
- [x] Corpus + `15-facture-graphique` + `16-memoire`.

## Documentation

- [x] README, ARCHITECTURE, COMPATIBILITY, ROADMAP.
- [x] `docs/utilisateur/` — guide utilisateur FR.
- [x] `docs/developpeur/` — guide développeur.

## Hors périmètre (inchangé)

- Macros VBA (jamais exécutées ; `vbaProject` → `dropped`).
- Collaboration temps réel.
- Objets OLE / ActiveX complets (hors chart OOXML).
