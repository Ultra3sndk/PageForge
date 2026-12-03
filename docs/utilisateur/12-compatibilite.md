# Compatibilité et formats

PageForge ouvre et enregistre :

- `.docx` (principal, avec rapport de compatibilité)
- `.txt`, `.md`, `.html`, `.rtf`, `.odt` — **tableaux conservés en aller-retour**
  en MD (GFM), HTML, RTF (`\trowd`/`\cell`/`\row`) et ODT (`table:table`)

Après chaque import / export, consultez le rapport : éléments **préservés**,
**dégradés** ou **perdus** (les macros VBA ne sont signalées perdues que si
l’archive contient `vbaProject`). Un élément n’est jamais marqué « préservé »
s’il est aussi dégradé ou perdu.

Corpus de non-régression : `fixtures/corpus/` (**25** fichiers `.docx`).
Chaque sortie `.docx` est validée contre l’ordre `CT_SectPr` (OOXML).

Voir aussi `docs/COMPATIBILITY.md`.
