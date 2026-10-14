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

- [x] **Lot 1 — DrawingML** : images binaires, formes, zones de texte, habillage
      (inline / square / tight / through / topAndBottom / behind / inFront).
- [x] **Lot 2 — En-têtes / pieds riches** : première page, pair/impair, sections,
      champs PAGE / NUMPAGES, `pgNumType`.
- [x] **Lot 3 — Références** : TdM auto-à-jour, index (XE), légendes, renvois.
- [x] **Lot 4 — Notes et commentaires** : footnotes / endnotes OOXML, panneau UI
      complet (ajouter, résoudre, supprimer).
- [x] **Lot 5 — Suivi des modifications** : accepter / refuser (unitaire et global),
      comparaison de documents → révisions.
- [x] **Lot 6 — Correcteur** : Hunspell-compatible FR / EN / DE, grammaire simple,
      synonymes (`@pageforge/spell`).
- [x] **Lot 7 — PDF fidèle** : export avec signets (outlines) et annotations lien.
- [x] **Lot 8 — Champs avancés** : publipostage MERGEFIELD, formulaires, équations,
      graphiques (modèle + sérialisation).
- [x] **Lot 9 — Mise en page avancée** : colonnes, sections, orientation mixte,
      filigrane, bordures de page.
- [x] **Lot 10 — Tests différentiels** : corpus riche PageForge + harnais Word /
      LibreOffice (opt-in `PAGEFORGE_VERIFY_*`).

## Documentation

- [x] README, ARCHITECTURE, COMPATIBILITY, ROADMAP à jour.
- [x] `docs/utilisateur/` — guide utilisateur FR (une page par fonctionnalité).
- [x] `docs/developpeur/` — guide développeur.

## Hors périmètre (inchangé)

- Macros VBA (jamais exécutées ; `vbaProject` → `dropped`).
- Collaboration temps réel.
- Objets OLE / ActiveX complets.
