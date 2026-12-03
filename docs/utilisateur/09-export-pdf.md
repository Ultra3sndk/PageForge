# Exporter en PDF

L’export PDF passe par **LibreOffice** en mode headless. PageForge enregistre
d’abord le document avec son exporteur `.docx` (`writeDocument`), puis appelle
`soffice` (`apps/desktop/src/main/libreoffice-pdf.ts`) avec le filtre
`writer_pdf_Export` et les options :

- `ExportBookmarks=true`
- `ExportNotes=false`
- `UseTaggedPDF=true`
- `ExportLinksRelativeFsys=false`
- `EmbedStandardFonts=true`

Chaque export utilise un profil `-env:UserInstallation` isolé (exports simultanés
possibles) et nettoie ses fichiers temporaires.

## Prérequis

LibreOffice doit être installé. Chemins détectés automatiquement (macOS :
`~/Applications/LibreOffice.app/.../soffice` ou `/Applications/...`), ou via
la variable d’environnement `PAGEFORGE_SOFFICE`.

Si `PAGEFORGE_SOFFICE` est défini mais pointe vers un chemin inexistant,
l’export **échoue immédiatement** avec un message explicite (aucun repli
silencieux vers un autre binaire).

S’il est absent, l’application affiche un message d’erreur avec un lien vers
[le téléchargement LibreOffice](https://www.libreoffice.org/download/).

Les exports concurrents sont sérialisés par un verrou fichier
(`<os.tmpdir()>/pageforge-soffice.lock`) créé atomiquement avec le PID du
processus détenteur ; un verrou orphelin (processus mort) est détecté et
supprimé automatiquement.

## Fonctionnalités prouvées sur le corpus

Pour chaque fichier de `fixtures/corpus` (25 documents), le PDF PageForge a
**exactement** le même nombre de pages que la conversion LibreOffice directe du
`.docx` **original** du corpus (aucune règle par nom de fichier) :

- accents / Unicode ;
- signets (`/Outlines`) lorsque le document a des titres ;
- « Page N sur M » lorsque le document définit les champs PAGE / NUMPAGES ;
- en-têtes / pieds par section (y compris première page / pages paires) ;
- orientation paysage ;
- équations OMML ;
- notes de bas de page.

Menu Fichier → Exporter PDF. L’export PDF n’écrase pas le chemin du document
actif ni le journal de récupération, et les exports répétés dans la même session
sont supportés (temporaires isolés à chaque appel).
