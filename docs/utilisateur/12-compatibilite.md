# Compatibilité et formats

PageForge ouvre et enregistre :

- `.docx` (principal, avec rapport de compatibilité)
- `.txt`, `.md`, `.html`, `.rtf`, `.odt` — **les tableaux sont conservés** en
  MD (GFM), RTF et ODT

Après chaque import / export, consultez le rapport : éléments **préservés**,
**dégradés** ou **perdus** (macros VBA toujours perdues). Un élément n’est
jamais marqué « préservé » s’il est aussi dégradé ou perdu.

Corpus de non-régression : `fixtures/corpus/` (**23** fichiers Word, audit n°6).
Chaque sortie `.docx` est validée contre l’ordre `CT_SectPr` (OOXML).

Voir aussi `docs/COMPATIBILITY.md`.
