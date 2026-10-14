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

- [x] **Lot 1 — DrawingML** : images binaires, formes, zones de texte, habillage.
- [x] **Lot 2 — En-têtes / pieds riches** : première page, pair/impair, PAGE.
- [x] **Lot 3 — Références** : TdM, index, légendes, renvois.
- [x] **Lot 4 — Notes et commentaires** : appels dans le corps + panneau UI.
- [x] **Lot 5 — Suivi des modifications** : `w:ins`/`w:del` + comparaison UI.
- [x] **Lot 6 — Correcteur** : **vrais** Hunspell FR/EN/DE (`nspell` + dicts npm)
      + thésaurus embarqué.
- [x] **Lot 7 — PDF** : signets via `outlineLvl` / TitreN, liens, tableaux.
- [x] **Lot 8 — Champs avancés** : publipostage, formulaires, équations, graphiques
      + **interfaces** (panneau Outils).
- [x] **Lot 9 — Mise en page avancée** : colonnes, sections multiples à l'import,
      orientation, filigrane, bordures.
- [x] **Lot 10 — Tests différentiels** : corpus `fixtures/corpus` (11 docx Word)
      + python-docx + Word (`open -a`) + LibreOffice pages PDF.

## Correctifs audit 14 oct. 2026

- [x] Parseur regex → DOM `@xmldom/xmldom` (plus de plantage hyperlien).
- [x] Sortie DrawingML valide (`wps:cNvSpPr`, plus de `cNvCnPr`).
- [x] Révisions, notes/commentaires body refs, sections multiples.
- [x] Styles complets + numbering.xml ; python-docx lit `paragraph.style`.
- [x] Tableaux fusionnés/imbriqués ; ODT/RTF/MD conservent les cellules.
- [x] ESLint TypeScript (`pnpm lint`).
- [x] Rapport de compatibilité sans double marquage preserved/degraded.

## Documentation

- [x] README, ARCHITECTURE, COMPATIBILITY, ROADMAP.
- [x] `docs/utilisateur/` — guide utilisateur FR.
- [x] `docs/developpeur/` — guide développeur.

## Hors périmètre (inchangé)

- Macros VBA (jamais exécutées ; `vbaProject` → `dropped`).
- Collaboration temps réel.
- Objets OLE / ActiveX complets (hors parties chart opaques).
