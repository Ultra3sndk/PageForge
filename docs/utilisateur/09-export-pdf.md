# Exporter en PDF

PageForge embarque une **double chaîne d’export PDF** afin que l’export fonctionne immédiatement sur n’importe quel poste :

1. **LibreOffice headless (prioritaire)** : lorsqu’il est installé, PageForge enregistre le `.docx` (`writeDocument`) puis appelle `soffice` (`apps/desktop/src/main/libreoffice-pdf.ts`) avec le filtre `writer_pdf_Export` pour une parité de mise en page maximale avec Microsoft Word :
   - `ExportBookmarks=true`
   - `ExportNotes=false`
   - `UseTaggedPDF=true`
   - `ExportLinksRelativeFsys=false`
   - `EmbedStandardFonts=true`
   Chaque export utilise un profil `-env:UserInstallation` isolé (exports simultanés possibles) et nettoie ses fichiers temporaires.
2. **Moteur PDF autonome intégré (repli automatique)** : si LibreOffice n’est pas installé (et que `PAGEFORGE_SOFFICE` n’est pas défini), PageForge bascule automatiquement sur `apps/desktop/src/main/fallback-pdf.ts`. Il met en page le document via `paginateDocument` (marges, orientation, colonnes, en-têtes/pieds évalués, numérotation `1.1.1`, tableaux, images, notes, filigrane) et génère un PDF vectoriel propre via une fenêtre Electron sandboxée sans JavaScript (`printToPDF`), sans aucune installation tierce requise.

## Détection de LibreOffice et configuration

LibreOffice est **recommandé** (pour une fidélité OOXML 100 % sur les mises en page complexes), mais **n’est plus obligatoire** depuis PageForge `1.1.0`. Chemins détectés automatiquement (macOS : `~/Applications/LibreOffice.app/.../soffice` ou `/Applications/...`), ou via la variable d’environnement `PAGEFORGE_SOFFICE`.

Si `PAGEFORGE_SOFFICE` est défini explicitement mais pointe vers un chemin inexistant, l’export **échoue immédiatement** avec un message explicite (aucun repli silencieux quand l’utilisateur impose un binaire précis).

Pour installer LibreOffice afin d’activer la chaîne prioritaire : [téléchargement LibreOffice](https://www.libreoffice.org/download/).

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
