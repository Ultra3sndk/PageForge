# Guide utilisateur — PageForge

> Mis à jour le 10/12/2026. Voir aussi [README](../README.md), [FORMAT-DONNEES](FORMAT-DONNEES.md), [EXPLOITATION](EXPLOITATION.md), [COMPATIBILITY](COMPATIBILITY.md) et les fiches détaillées dans [docs/utilisateur/](utilisateur/README.md).

## Ouvrir l’application

### Depuis les sources (développement)

Prérequis : Node.js ≥ 22.19, `pnpm`, et **LibreOffice** pour l’export PDF.

```bash
pnpm install
pnpm dev
```

`pnpm dev` compile le processus principal Electron et le preload, démarre le serveur de rendu Vite local puis ouvre la fenêtre PageForge (1200 × 860 px).

### Depuis un paquet installé (macOS signé et notarisé)

Sur macOS, ouvrir l’image disque signée et notarisée `PageForge-1.0.0-universal.dmg` (ou télécharger la dernière version depuis GitHub Releases `Ultra3sndk/PageForge`), glisser **PageForge.app** dans `/Applications` puis l’ouvrir directement (sans avertissement Gatekeeper). PageForge vérifie ensuite automatiquement les mises à jour en arrière-plan (pastille `v1.0.0` / `MAJ v…` dans l’en-tête et raccourci `Cmd+U`). Sur Windows 11 ou Linux, utiliser le paquet généré via `pnpm package:win` ou `pnpm package:linux` (voir [EXPLOITATION](EXPLOITATION.md)).

## Utilisation pas à pas

1. **Créer ou ouvrir un document**
   - Au démarrage, PageForge ouvre un document vierge nommé `Sans titre` (format A4 portrait, marges 2,54 cm, styles intégrés `Normal`, `Titre 1` à `Titre 3`, `Caption`).
   - Le bouton **Modèles** (et le menu **Fichier → Nouveau depuis modèle**) propose des modèles prêts à l’emploi : **Document vierge**, **Lettre professionnelle**, **Rapport structuré** (avec TdM et tableau de synthèse) et **Curriculum vitæ**.
   - Pour ouvrir un fichier existant : menu **Fichier → Ouvrir…** (`Cmd/Ctrl+O`), liste **Récents** (en-tête ou **Fichier → Ouvrir un document récent**), double-clic dans le Finder (associations `.docx`/`.odt`/`.rtf`), ou **glisser-déposer** directement sur la fenêtre. Les formats acceptés sont `.docx`, `.odt`, `.rtf`, `.txt`, `.md`, `.html` et `.htm`.
   - Si une copie de récupération après incident existe dans `<userData>/recovery`, une boîte de confirmation propose de la restaurer au démarrage.

2. **Saisir, coller et mettre en forme le texte (moteur ProseMirror)**
   - Cliquer dans la page et saisir le texte. La sélection et le formatage fonctionnent aussi bien sur un mot que **sur plusieurs paragraphes simultanément** (style, police, taille, couleur, **surlignage**, **G** `Cmd/Ctrl+B`, **I** `Cmd/Ctrl+I`, **S** `Cmd/Ctrl+U`, barré `Cmd/Ctrl+Shift+X`, **exposant `x²`**, **indice `x₂`**, **Pinceau** pour reproduire la mise en forme, alignement, retraits `−`/`+`, interligne `1,0`/`1,15`/`1,5`/`2,0`, listes et **Césure** automatique dans *Mise en page*).
   - **Listes imbriquées et raccourcis Markdown** : taper `# `, `## `, `### ` convertit en Titre 1–3 ; taper `- ` ou `1. ` démarre une liste. Dans une liste, `Tab` augmente le niveau d’imbrication (jusqu’à 6 niveaux) et `Shift+Tab` réduit le niveau (ou sort de la liste).
   - **Copier-coller riche** : coller depuis Word, LibreOffice ou un navigateur Web conserve titres, gras/italique/souligné, liens sûrs, listes et tableaux tout en éliminant scripts, styles de page et schémas dangereux.
   - **Galerie, éditeur de styles & thèmes** : l’onglet *Accueil* propose une galerie rapide des styles (`Normal`, `Titre 1`–`3`, styles personnalisés) ainsi que le dialogue **Styles…** permettant de modifier police, taille, couleur, alignement, gras/italique ou de créer/supprimer des styles hérités (`basedOn`). L’onglet *Mise en page* propose quatre **Thèmes** complets (*Forge*, *Classique*, *Éditorial*, *Ardoise*).
   - **Règle graduée & taquets de tabulation** : la règle horizontale graduée en centimètres (affichable via *Affichage → Règle graduée*) permet de glisser les marges gauche/droite de la section, les retraits première ligne et gauche du paragraphe actif, et d’ajouter/retirer des taquets de tabulation OOXML (`<w:tabs>`) d’un clic.
   - **Marques de mise en forme (`¶`), casse (`Aa`), numérotation auto (`1.1.1`) & paragraphe Pro** : le bouton **`¶`** (`Cmd/Ctrl+Shift+.`) affiche les marques de paragraphe `¶`, espaces `·`, insécables `°`, tabulations `→` et indicateurs `▪` (`keepNext`/`keepLines`). Le menu **`Aa`** transforme la casse (`MAJUSCULES`, `minuscules`, `Nom Propre`, `Phrase`), le bouton **`1.1.1`** active la numérotation hiérarchique automatique des titres, et l’onglet *Mise en page* règle les espacements **Avant/Après (pt)**, **Solidaire**, **Lignes liées**, **Bordure §** et **Trame §**.
   - **Mode Page en direct & Aperçu WYSIWYG multi-pages** : activé par défaut (basculable via *Affichage → Mode Page*), l’éditeur ProseMirror insère automatiquement les séparateurs de pages physiques avec pied de page (`Page X sur N`) et en-tête **pendant la frappe**. Double-cliquer sur l’en-tête ou le pied de page ouvre la micro-barre dédiée (`+ Page`, `+ Nb pages`, `+ Date`, `1re page diff.`, `Paires/Impaires`), et les notes de bas de page s’éditent directement sur la feuille. Le bouton **Pages (N)** offre en complément la vue d’aperçu multi-feuilles complète.
   - Annuler / rétablir via la barre d’outils ou `Cmd/Ctrl+Z` / `Cmd/Ctrl+Shift+Z` (historique fin ProseMirror sur 100 états).

3. **Insérer et éditer des objets (onglets *Insertion*, *Mise en page* et *Références*)**
   - **Tableau Word Pro** : insère un tableau 2 × 2 dont les cellules sont éditables directement dans la page ; la touche `Tab` / `Shift+Tab` navigue de cellule en cellule (et crée une nouvelle ligne depuis la dernière cellule). Sélectionner le tableau affiche la barre contextuelle complète : **+ Ligne**, **− Ligne**, **+ Col**, **− Col**, **Fusionner →**, **Fusionner ↓** (`<w:vMerge>`), **Scinder**, **En-tête** (`<w:tblHeader/>`), **Insécable** (`<w:cantSplit/>`), **Trier A→Z** / **Z→A**, **trame de fond**, **Bordures** (*Grille*, *Cadre*, *Horizontales*, *En-tête seul*, *Aucune*) avec choix du **trait** (*Continu*, *Double*, *Tirets*, *Pointillés*) et de la **couleur**, ainsi que 5 **Styles de tableau** en un clic (*Grille claire*, *En-tête saphir*, *Lignes alternées*, *Minimaliste*, *Standard*).
   - **Lien** (`Cmd/Ctrl+K`) : ouvre un dialogue interne pour saisir l’URL et l’appliquer à la sélection ou au paragraphe.
   - **Saut de page** / **TdM** : insère un saut de page explicite ou une table des matières générée à partir des titres (niveaux 1 à 3).
   - **Image** / **Forme** / **Zone** : insère une image (`PNG`, `JPEG`, `GIF`, `WebP`, `SVG`, aussi par **glisser-déposer direct** d’une image sur la fenêtre), une forme DrawingML ou une zone de texte flottante ; sélectionner l’objet affiche les contrôles d’habillage (**Aligné**, **Carré**, **Rapproché**, **Haut/Bas**), les boutons **−** / **+** et une **poignée de redimensionnement à la souris** en bas à droite.
   - **Graphiques & Équations** : les graphiques (`bar`, `line`, `area`, `pie`) s’affichent en **SVG vectoriel** dans la page et un clic dessus permet d’en changer le type ou de les **Renommer…** en place ; les équations OMML sont rendues en MathML natif.
   - **En-tête / Pied, colonnes et notes de bas de page** : les colonnes (`1`–`3` col + filet séparateur) s’affichent en direct dans la page, les options **1re page diff.** et **Paires / Impaires** sont accessibles depuis l’onglet *Mise en page*, et les notes de bas de page apparaissent en bas de feuille au-dessus du pied de page.

4. **Vérifier l’orthographe, la grammaire et les synonymes**
   - Choisir la langue dans l’onglet **Révision** (**FR / EN / DE**), activer ou désactiver **Auto-ortho** (vérification automatique différée au fil de la frappe) ou cliquer sur **Orthographe** (`F7`).
   - La vérification Hunspell et les règles de grammaire s’exécutent dans le processus principal Electron : les mots inconnus sont soulignés en rouge ondulé dans la page. Un **clic droit** sur un mot souligné ouvre un menu contextuel avec les suggestions cliquables, **Ajouter au dictionnaire** (`<userData>/user-dict.txt`) et **Ignorer**. La barre de suggestions et les synonymes du premier mot du paragraphe restent également accessibles.

5. **Suivi des modifications en temps réel & commentaires en marge (onglet *Révision* et panneau *Révisions*)**
   - Activer **Suivi des modifications** dans l’onglet *Révision* : chaque ajout tapé apparaît souligné en vert (`<ins>`), chaque suppression (`Retour arrière` / `Suppr`) apparaît barrée en rouge (`<del>`) sans effacer le texte d’origine. Utiliser **Accepter** / **Refuser** ou **Tout accepter** / **Tout refuser** pour valider ou annuler.
   - Sélectionner un mot ou une phrase puis cliquer sur **+ Commentaire** : le passage est surligné dans le texte et une **carte de commentaire ancrée** s’affiche directement dans la marge droite de la page avec l’extrait cité, l’auteur, la date et les actions **Résoudre** / **Supprimer**.
   - Cliquer sur **Révisions** pour accéder également aux **Notes de bas de page** (`Note bas`) et **Notes de fin** (`Note fin`).

6. **Utiliser les fonctions avancées (panneau Outils)**
   - Cliquer sur **Outils** dans la barre d’outils :
     - **Publipostage** : coller un CSV (en-tête + lignes, compatible RFC 4180 avec guillemets), cliquer sur **Charger CSV**, choisir un champ puis cliquer sur **MERGEFIELD**, naviguer entre les fiches (`◀ 1 / N ▶`), cliquer sur **Fusionner** pour appliquer la fiche active ou utiliser **Exporter lot .docx** / **Exporter lot .pdf** pour générer un fichier par enregistrement dans un dossier cible.
     - **Formulaires** : insérer un champ **Texte**, **Case** à cocher ou **Liste** déroulante.
     - **Équation (OMML)** : saisir une formule linéaire (`E = mc^2`, `a/b`, `sqrt(x)`, `_` indice, `^` exposant) ou ouvrir la **Palette visuelle…** (structures prêtes `a/b`, `x²`, `√x`, `∑`, `∫`, `lim`, 22 symboles grecs/mathématiques et aperçu MathML en direct), puis cliquer sur **Insérer équation** (export OMML structuré en `.docx`).
     - **Graphique** : choisir le type (**Barres**, **Courbes** ou **Secteurs**), renseigner le titre, les catégories et les séries (`Nom:v1,v2,v3`, séparées par `;`), puis cliquer sur **Insérer graphique** (export `word/charts/chartN.xml`).
     - **Références** : **Insérer TdM**, **Actualiser champs**, **Légende**, **Renvoi**, **Marquer index**, **Insérer index**.
     - **Mise en page** : sélectionner la section cible (ou ajouter une section via **+ Section**) puis régler **1 col** / **2 col** / **3 col**, **Orientation** (portrait/paysage), **Bordures** de page ou **Filigrane** texte (aperçu visuel dans la page et export VML WordArt natif dans `.docx` et PDF).
     - **Comparaison** : cliquer une première fois sur **Comparer / référence** pour mémoriser l’état de référence, modifier le document, puis cliquer à nouveau pour générer les révisions (`+insertions / −suppressions`). Le bouton **Effacer réf.** réinitialise la référence.

7. **Rechercher, remplacer et statistiques**
   - Ouvrir la barre de recherche par `Cmd/Ctrl+F` (ou `Cmd/Ctrl+H` pour le remplacement, ou via l’icône loupe dans l’en-tête). Utiliser **`Aa`** pour respecter la casse, **`◀` / `▶`** (`Entrée` / `Shift+Entrée`) pour naviguer d’occurrence en occurrence (`1 / N`), **Remplacer** pour une occurrence unique ou **Remplacer tout** (préserve la mise en forme des runs). `Échap` referme la barre.
   - Cliquer sur le compteur `N mots · M car.` dans la barre d’état ouvre le dialogue **Statistiques** (pages, mots, caractères avec/sans espaces, paragraphes, tableaux, images, notes, commentaires, temps de lecture estimé).

8. **Palette de commandes, raccourcis et thème**
   - `Cmd/Ctrl+Shift+P` ouvre la **Palette de commandes** filtrable au clavier (`↑` / `↓` / `Entrée` / `Échap`) pour déclencher n’importe quelle commande de fichier, formatage, insertion ou affichage.
   - `Cmd/Ctrl+/` (ou l’icône clavier de l’en-tête) affiche le **guide complet des raccourcis clavier**.
   - Le bouton de thème de l’en-tête bascule entre **Système**, **Clair** et **Sombre** (en conservant la feuille de document blanche pour la fidélité d’impression et d’export PDF).

## Écran principal, menus et raccourcis

### Menus de l’application

| Menu | Commande | Raccourci | Effet |
| --- | --- | --- | --- |
| **PageForge** | À propos / Vérifier les mises à jour… / Quitter | `Cmd+U` · `Cmd+Q` (macOS) | Informations d’application, mise à jour 1-clic et fermeture |
| **Fichier** | Nouveau | `Cmd/Ctrl+N` | Crée un document vierge (demande confirmation si modifié) |
| **Fichier** | Ouvrir… | `Cmd/Ctrl+O` | Ouvre `.docx`, `.odt`, `.rtf`, `.txt`, `.md`, `.html`/`.htm` |
| **Fichier** | Enregistrer | `Cmd/Ctrl+S` | Écrit dans le fichier actif ou ouvre le sélecteur |
| **Fichier** | Enregistrer sous… | `Cmd/Ctrl+Shift+S` | Enregistre sous un nouveau chemin ou format |
| **Fichier** | Exporter PDF… | `Cmd/Ctrl+Alt+P` | Convertit le `.docx` produit en PDF via LibreOffice headless |
| **Fichier** | Imprimer… | `Cmd/Ctrl+P` | Ouvre le dialogue d’impression système |
| **Édition** | Annuler / Rétablir | `Cmd/Ctrl+Z` · `Cmd/Ctrl+Shift+Z` | Navigue dans l’historique du document |
| **Édition** | Couper / Copier / Coller / Tout sélectionner | Raccourcis système | Actions presse-papiers natives |
| **Édition** | Rechercher / Remplacer | `Cmd/Ctrl+F` · `Cmd/Ctrl+H` | Ouvre la barre de recherche et remplacement |
| **Affichage** | Palette de commandes… | `Cmd/Ctrl+Shift+P` | Ouvre le lanceur rapide filtrable au clavier |
| **Affichage** | Raccourcis clavier… | `Cmd/Ctrl+/` | Ouvre le guide des raccourcis clavier |
| **Affichage** | Volet Révisions / Volet Outils | `Cmd/Ctrl+Alt+M` · `Cmd/Ctrl+Shift+O` | Affiche ou masque les panneaux latéraux |
| **Affichage** | Vérifier l’orthographe | `F7` | Lance la vérification Hunspell et grammaire |
| **Affichage** | Zoom avant / arrière / 100 % | `Cmd/Ctrl+=` · `Cmd/Ctrl+-` · `Cmd/Ctrl+0` | Zoom de 50 % à 200 % (pas de 10 %) |
| **Affichage** | Mise en page… | — | Bascule l’orientation portrait/paysage de la section 1 |

Raccourcis d’édition dans la page : `Cmd/Ctrl+B` (Gras), `Cmd/Ctrl+I` (Italique), `Cmd/Ctrl+U` (Souligné), `Cmd/Ctrl+Shift+X` (Barré), `Cmd/Ctrl+K` (Lien), `Cmd/Ctrl+Alt+0..3` (Normal, Titre 1–3), `Cmd/Ctrl+Shift+L/E/R/J` (Alignements), `Cmd/Ctrl+Shift+8/7` (Puces / Numéros), `Cmd/Ctrl+Shift+T` (Tableau), `Cmd/Ctrl+Entrée` (Saut de page).

### Zones de l’interface

- **Bandeau d’alerte** (conditionnel, en haut) : affiche les erreurs d’export PDF (avec lien direct vers le téléchargement de LibreOffice s’il est absent) ou d’opération fichier, avec bouton de fermeture `×`.
- **En-tête Forge** : monogramme `PF`, nom du document avec pastille ambre `•` en cas de modifications non enregistrées, boutons rapides (**Nouveau**, **Modèles**, **Ouvrir**, **Récents**, **Enregistrer**, **PDF**, **Imprimer**), accès recherche, **Palette de commandes** (`Cmd/Ctrl+Shift+P`), guide des raccourcis (`Cmd/Ctrl+/`), **pastille de mise à jour 1-clic** (`v1.0.0` / `À jour` / `MAJ v…`, clic ou `Cmd/Ctrl+U`) et bascule de thème (**Système / Clair / Sombre**).
- **Ruban à onglets Word** : 6 onglets (**Accueil** avec galerie de styles & **Styles…**, **Insertion**, **Mise en page** avec sélecteur de **Thème**, **Références**, **Révision**, **Affichage** avec **Règle graduée** & **Pages (N)**) + accès rapides permanents (**Plan**, **Pages (N)**, **Orthographe**, **Révisions**, **Outils**).
- **Règle graduée (cm)** : barre interactive au-dessus de la feuille pour ajuster marges, retraits et taquets de tabulation (`<w:tabs>`).
- **Volet Navigation (Plan)** (`Cmd/Ctrl+Shift+N`) : panneau escamotable à gauche listant la hiérarchie des titres (`T1`–`T3`) avec saut direct au paragraphe cliqué.
- **Barre de recherche/remplacement** (escamotable via `Cmd/Ctrl+F` ou `Cmd/Ctrl+H`) : recherche incrémentale, remplacement global et compteur d’occurrences.
- **Zone de page** : en mode édition continue (ProseMirror + en-tête, notes de bas de page, pied de page et cartes `CommentMargin`) ou en mode **Aperçu multi-pages** (`MultiPagePreview`) affichant chaque feuille physique numérotée.
- **Panneaux latéraux** : **Révisions** et **Outils**, affichables indépendamment à droite de la page avec bouton de fermeture.
- **Barre d’état** (en bas) : à gauche, indicateur `Page X / N`, style actif, compteur mots/caractères et dernier résultat du correcteur/thésaurus ; à droite, résumé du `CompatibilityReport` (`dégradé: … · perdu: …`) si présent et contrôle interactif du zoom (`− Zoom 100 % +`).
- **Dialogues internes** (`PromptDialog`, `StyleEditorDialog`, `EquationPalette`, `CommandPalette`, `ShortcutsDialog`) : remplacent `window.prompt` et offrent un pilotage clavier complet.

## Gérer les données, sauvegarder et exporter

### Formats pris en charge

| Format | Ouverture | Enregistrement / Export | Particularités |
| --- | --- | --- | --- |
| `.docx` | Oui | Oui (format par défaut) | Format maître avec `CompatibilityReport`, styles, tableaux, DrawingML, charts, OMML, notes, révisions |
| `.odt` | Oui | Oui | Paragraphes, titres, tableaux (`table:table`) |
| `.rtf` | Oui | Oui | Groupes, gras/italique/souligné, Windows-1252/Unicode et tableaux (`\trowd`/`\cell`/`\row`) en aller-retour |
| `.md` | Oui | Oui | Titres ATX, emphase, listes, liens, tableaux GFM |
| `.html` / `.htm` | Oui | Oui | Tableaux, listes, liens ; scripts, styles inline de page, gestionnaires `on*` et schémas dangereux retirés |
| `.txt` | Oui | Oui | Texte brut UTF-8 |
| `.pdf` | Non | Export uniquement | Généré via LibreOffice (`writer_pdf_Export`), sans modifier le chemin actif ni effacer l’état « modifié » |

### Sauvegarde atomique et récupération après incident

- L’enregistrement sur disque utilise une écriture atomique (fichier temporaire dans le dossier cible + `fsync` + renommage atomique) afin d’éviter toute corruption en cas d’interruption.
- Lorsque le document comporte des modifications non enregistrées, PageForge enregistre automatiquement un instantané `.docx` toutes les **20 secondes** dans `<userData>/recovery/` (`recovery.json` + `journal-*.bin`).
- Un enregistrement manuel réussi (hors export PDF) ou l’ouverture d’un nouveau fichier purge automatiquement le journal de récupération.
- Fermer la fenêtre, créer un nouveau document ou ouvrir un fichier avec des modifications non enregistrées déclenche une demande de confirmation.

### Export PDF et impression

- **Exporter PDF…** sérialise le document courant en `.docx` puis invoque LibreOffice en mode headless (`writer_pdf_Export`) avec signets (`/Outlines`), PDF balisé (`UseTaggedPDF`) et incorporation des polices standard (`EmbedStandardFonts`). L’export PDF laisse intact le chemin du document actif et le journal de récupération.
- **Imprimer…** (`Cmd/Ctrl+P`) ouvre la boîte d’impression système sur le rendu courant de la fenêtre.

## Erreurs fréquentes

| Message ou symptôme | Cause probable | Solution |
| --- | --- | --- |
| `LibreOffice est requis pour exporter en PDF.` | Binaire `soffice` introuvable aux emplacements standards et dans le `PATH` | Installer LibreOffice depuis [libreoffice.org](https://www.libreoffice.org/download/) ou définir la variable `PAGEFORGE_SOFFICE` |
| `PAGEFORGE_SOFFICE pointe vers un chemin invalide : …` | Variable d’environnement `PAGEFORGE_SOFFICE` mal renseignée (aucun repli silencieux) | Corriger le chemin vers `soffice` ou supprimer la variable `PAGEFORGE_SOFFICE` |
| `Export PDF LibreOffice dépassé (180000 ms).` | Document très volumineux ou processus `soffice` bloqué | Réessayer après vérification qu’aucune instance LibreOffice n’est figée |
| `Verrou LibreOffice indisponible (timeout).` | Un autre export LibreOffice détient le verrou actif dans le dossier temporaire | Attendre la fin de l’export en cours (un verrou orphelin de processus mort est nettoyé automatiquement) |
| `Chemin de sauvegarde non autorisé : …` | Tentative d’écriture vers un chemin non validé par le sélecteur système | Passer par **Fichier → Enregistrer sous…** pour autoriser explicitement le chemin |
| `Correcteur indisponible (hors process main)` | Composant éditeur exécuté hors coque Electron sans passerelle `spell` | Lancer l’application desktop (`pnpm dev` ou binaire empaqueté) |
| `Ce document .docx est protégé par mot de passe (chiffré)…` | Fichier `.docx` chiffré (conteneur OLE/CFBF) | Retirer la protection par mot de passe dans Word/LibreOffice avant ouverture dans PageForge |
| Résumé `perdu: macros` dans la barre d’état | Le `.docx` ouvert contient un projet VBA (`vbaProject`) | Comportement attendu : PageForge n’exécute ni ne réécrit jamais les macros VBA |

## Bonnes pratiques

- Conserver `.docx` comme format de travail principal afin de préserver les styles, sections multiples, révisions, notes, champs et parties OOXML opaques.
- Consulter la barre d’état après chaque import ou export `.docx` : si rien n’apparaît à droite hormis le zoom, l’opération est sans perte mesurée (`isLossless === true`).
- Après avoir accepté une récupération au démarrage, effectuer rapidement un **Enregistrer** (`Cmd/Ctrl+S`) pour écrire définitivement le document sur son emplacement cible.
- Consulter les fiches détaillées par fonctionnalité dans [docs/utilisateur/README.md](utilisateur/README.md).

## FAQ

**PageForge prend-il en charge les macros Word (`.docm` / VBA) ?**
Non. Par décision de sécurité et de périmètre, les macros VBA ne sont jamais exécutées ni réécrites ; lorsqu’une archive contient `vbaProject`, le rapport signale explicitement `dropped: macros`.

**Pourquoi LibreOffice est-il nécessaire pour exporter en PDF ?**
L’export PDF convertit directement le `.docx` produit par PageForge via `soffice --headless` (`writer_pdf_Export`) afin d’obtenir une pagination, des en-têtes/pieds par section, des signets et des équations fidèles sans moteur HTML parallèle.

**Mes documents ou textes corrigés sont-ils envoyés sur Internet ?**
Non. La lecture/écriture de fichiers, les dictionnaires Hunspell FR/EN/DE, le thésaurus, la récupération locale et la conversion PDF LibreOffice fonctionnent entièrement hors ligne.

**Où trouver les guides détaillés par thème (en-têtes, révisions, publipostage, colonnes) ?**
Les 12 fiches thématiques dédiées sont regroupées dans [docs/utilisateur/README.md](utilisateur/README.md).

## Capture

![Aperçu natif de l’interface — PageForge](apercu.png)

> *Capture d’écran native haute résolution de l’application Electron (ruban Word 6 onglets, règle graduée, volet Plan, modèle Rapport structuré, graphique SVG vectoriel et commentaire ancré en marge).*

