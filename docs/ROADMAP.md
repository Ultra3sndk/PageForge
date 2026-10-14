# Feuille de route

Périmètre visé : traitement de texte **N1** — fichiers `.docx` du quotidien,
mono-utilisateur, trois OS (macOS, Windows 11, Linux), plus import/export
`.odt`, `.rtf`, `.txt`, `.md`, `.html`. Les **macros VBA** restent exclues
par décision. L'édition collaborative temps réel est hors périmètre.

## Phases

- [x] **Phase 0 — Socle** : monorepo pnpm, TypeScript strict, application
      Electron qui démarre (`pnpm dev` / `smoke`), docs (`ROADMAP`,
      `ARCHITECTURE`, `COMPATIBILITY`), README, lint / typecheck / tests verts.
- [x] **Phase 1 — Éditeur riche (socle)** : paragraphes, titres et styles,
      gras / italique / souligné, polices et tailles, couleurs, alignements,
      listes à puces et numérotées, retraits, interligne, annuler / rétablir,
      zoom, rechercher et remplacer.
      **Reste** : sélection partielle de runs (aujourd'hui le formatage s'applique
      au paragraphe sélectionné), listes multi-niveaux numérotées fidèles Word,
      dictionnaire orthographique complet (stub heuristique livré).
- [x] **Phase 2 — Mise en page et objets (première version utile)** : tableaux,
      liens, sauts de page, TdM (placeholder), numéros de page (pied), notes /
      commentaires / révisions dans le **modèle**, mise en page (marges via
      pageSetup, bascule portrait/paysage), impression Electron, export PDF
      minimal (Helvetica, texte).
      **Reste** : images binaires dans le canvas et en OOXML DrawingML, en-têtes
      éditables dans l'UI, champs PAGE/NUMPAGES natifs, notes de bas de page
      ancrées dans le flux, commentaires affichés en marge, suivi des
      modifications visible, PDF avec polices du document.
- [x] **Phase 3 — Formats (première version utile)** : import/export `.docx`
      (OOXML WordprocessingML) avec `CompatibilityReport`, plus `.odt`, `.rtf`,
      `.txt`, `.md`, `.html`.
      **Reste** : hyperliens relationnels, images, headers/footers OOXML,
      numérotation, thèmes, fidélité RTF/ODT au-delà du texte et des styles
      simples.
- [x] **Phase 4 — Vérification (harnais livrés)** : tests unitaires, aller-retour
      docx, lecteur `python-docx` (`pnpm setup:verify` puis `pnpm verify:docx`),
      LibreOffice (`pnpm verify:libreoffice`), Microsoft Word AppleScript
      (`pnpm verify:word`, opt-in GUI).
      **Reste** : corpus privé de documents réels, matrice d'attentes élargie.
- [x] **Phase 5 — Produit** : icône originale (SVG + png/icns/ico),
      enregistrement automatique et récupération après plantage.

Chaque phase se termine par lint, typecheck et tests verts, puis un commit
local. Une phase trop grosse livre une première version utile et documente
ce qui reste ici.
