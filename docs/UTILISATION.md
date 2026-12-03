# Guide utilisateur — PageForge

> Mis à jour le 03/12/2026. Voir aussi [README](../README.md), [FORMAT-DONNEES](FORMAT-DONNEES.md), [EXPLOITATION](EXPLOITATION.md), [COMPATIBILITY](COMPATIBILITY.md) et les fiches détaillées dans [docs/utilisateur/](utilisateur/README.md).

## Ouvrir l’application

### Depuis les sources (développement)

Prérequis : Node.js ≥ 22.19, `pnpm`, et **LibreOffice** pour l’export PDF.

```bash
pnpm install
pnpm dev
```

`pnpm dev` compile le processus principal Electron et le preload, démarre le serveur de rendu Vite local puis ouvre la fenêtre PageForge (1200 × 860 px).

### Depuis un paquet installé

Sur macOS, Windows 11 ou Linux, ouvrir l’application **PageForge** construite via `pnpm package:mac`, `pnpm package:win` ou `pnpm package:linux` (voir [EXPLOITATION](EXPLOITATION.md)).

## Utilisation pas à pas

1. **Créer ou ouvrir un document**
   - Au démarrage, PageForge ouvre un document vierge nommé `Sans titre` (format A4 portrait, marges 2,54 cm, styles intégrés `Normal`, `Titre 1` à `Titre 3`, `Caption`).
   - Pour ouvrir un fichier existant : menu **Fichier → Ouvrir…** (`Cmd/Ctrl+O`). Les formats acceptés sont `.docx`, `.odt`, `.rtf`, `.txt`, `.md`, `.html` et `.htm`.
   - Si une copie de récupération après incident existe dans `<userData>/recovery`, une boîte de confirmation propose de la restaurer au démarrage.

2. **Saisir et mettre en forme le texte**
   - Cliquer dans la page et saisir le texte. La touche `Entrée` insère un nouveau paragraphe. Le paragraphe actif est encadré en vert discret et le compteur mots/caractères se met à jour en direct dans la barre d’état.
   - Sélectionner une plage de texte dans un paragraphe pour appliquer le formatage uniquement sur la sélection (sinon sur le paragraphe entier) : style (**Normal**, **Titre 1** à **Titre 3** ou style importé), police, taille (`9` à `36` pt), couleur, **G** (`Cmd/Ctrl+B`), **I** (`Cmd/Ctrl+I`), **S** (`Cmd/Ctrl+U`), lien (`Cmd/Ctrl+K`), recherche (`Cmd/Ctrl+F`).
   - Ajuster l’alignement (**Gauche**, **Centre**, **Droite**, **Justifier**), les listes (**Puces**, **Numéros**), le retrait (**Retrait+**, +720 twips par clic) et l’interligne (**Interligne**, double interligne automatique).
   - Annuler / rétablir via la barre d’outils ou `Cmd/Ctrl+Z` / `Cmd/Ctrl+Shift+Z` (historique borné à 100 états par défaut).

3. **Insérer et éditer des objets**
   - **Tableau** : insère un tableau 2 × 2 dont les cellules sont éditables directement dans la page ; sélectionner le tableau affiche les contrôles **+ Ligne**, **− Ligne**, **+ Col**, **− Col**.
   - **Lien** (`Cmd/Ctrl+K`) : ouvre un dialogue interne pour saisir l’URL et l’appliquer à la sélection ou au paragraphe.
   - **Saut de page** / **TdM** : insère un saut de page explicite ou une table des matières générée à partir des titres (niveaux 1 à 3).
   - **Image** / **Forme** / **Zone** : insère une image (`PNG`, `JPEG`, `GIF`, `WebP`, `SVG`), une forme DrawingML ou une zone de texte flottante ; sélectionner l’objet affiche les contrôles d’habillage (**Aligné**, **Carré**, **Rapproché**, **Haut/Bas**) et de taille (**−** / **+**).
   - **En-tête** : crée l’en-tête et le pied de page de la section courante (éditables directement dans la zone de page).

4. **Vérifier l’orthographe, la grammaire et les synonymes**
   - Choisir la langue dans le sélecteur **FR / EN / DE**, puis cliquer sur **Orthographe**.
   - La vérification Hunspell et les règles de grammaire s’exécutent dans le processus principal Electron : les mots inconnus sont soulignés en rouge ondulé dans la page et listés dans une barre de suggestions cliquables (remplacement en un clic ou bouton **+ Dico** pour les enregistrer durablement dans `<userData>/user-dict.txt`). Les synonymes du premier mot du paragraphe sélectionné s’affichent dans la barre d’état.

5. **Gérer les notes, commentaires et révisions (panneau Révisions)**
   - Cliquer sur **Révisions** dans la barre d’outils pour afficher le panneau latéral :
     - **Note bas** / **Note fin** : ajoute une note de bas de page ou de fin ancrée au bloc sélectionné.
     - **Commentaire** : ajoute un commentaire (actions **Résoudre** et **Supprimer** sur chaque entrée).
     - **Modifications** : liste les révisions `insert`, `delete` et `format`, avec actions individuelles (**Accepter**, **Refuser**) ou globales (**Tout accepter**, **Tout refuser**).

6. **Utiliser les fonctions avancées (panneau Outils)**
   - Cliquer sur **Outils** dans la barre d’outils :
     - **Publipostage** : coller un CSV (en-tête + lignes, compatible RFC 4180 avec guillemets), cliquer sur **Charger CSV**, choisir un champ puis cliquer sur **MERGEFIELD**, et enfin **Fusionner** pour appliquer l’enregistrement actif.
     - **Formulaires** : insérer un champ **Texte**, **Case** à cocher ou **Liste** déroulante.
     - **Équation (OMML)** : saisir une formule linéaire (`E = mc^2`, `a/b`, `sqrt(x)`, `_` indice, `^` exposant) puis cliquer sur **Insérer équation** (rendu MathML à l’écran, export OMML structuré en `.docx`).
     - **Graphique** : choisir le type (**Barres**, **Courbes** ou **Secteurs**), renseigner le titre, les catégories et les séries (`Nom:v1,v2,v3`, séparées par `;`), puis cliquer sur **Insérer graphique** (export `word/charts/chartN.xml`).
     - **Références** : **Insérer TdM**, **Actualiser champs**, **Légende**, **Renvoi**, **Marquer index**, **Insérer index**.
     - **Mise en page** : sélectionner la section cible (ou ajouter une section via **+ Section**) puis régler **1 col** / **2 col** / **3 col**, **Orientation** (portrait/paysage), **Bordures** de page ou **Filigrane** texte (aperçu visuel dans la page et export VML WordArt natif dans `.docx` et PDF).
     - **Comparaison** : cliquer une première fois sur **Comparer / référence** pour mémoriser l’état de référence, modifier le document, puis cliquer à nouveau pour générer les révisions (`+insertions / −suppressions`). Le bouton **Effacer réf.** réinitialise la référence.

7. **Rechercher et remplacer**
   - Saisir le texte dans les champs **Rechercher** et **Remplacer** à droite de la barre d’outils, puis cliquer sur **Chercher** (sélectionne le premier bloc correspondant et affiche le nombre d’occurrences) ou **Remplacer tout** (insensible à la casse, préserve la mise en forme des runs).

## Écran principal, menus et raccourcis

### Menus de l’application

| Menu | Commande | Raccourci | Effet |
| --- | --- | --- | --- |
| **PageForge** | À propos / Quitter | `Cmd+Q` (macOS) | Informations d’application et fermeture |
| **Fichier** | Nouveau | `Cmd/Ctrl+N` | Crée un document vierge (demande confirmation si modifié) |
| **Fichier** | Ouvrir… | `Cmd/Ctrl+O` | Ouvre `.docx`, `.odt`, `.rtf`, `.txt`, `.md`, `.html`/`.htm` |
| **Fichier** | Enregistrer | `Cmd/Ctrl+S` | Écrit dans le fichier actif ou ouvre le sélecteur |
| **Fichier** | Enregistrer sous… | `Cmd/Ctrl+Shift+S` | Enregistre sous un nouveau chemin ou format |
| **Fichier** | Exporter PDF… | — | Convertit le `.docx` produit en PDF via LibreOffice headless |
| **Fichier** | Imprimer… | `Cmd/Ctrl+P` | Ouvre le dialogue d’impression système |
| **Affichage** | Zoom avant / arrière / 100 % | `Cmd/Ctrl+=` · `Cmd/Ctrl+-` · `Cmd/Ctrl+0` | Zoom de 50 % à 200 % (pas de 10 %) |
| **Affichage** | Mise en page… | — | Bascule l’orientation portrait/paysage de la section 1 |
| **Édition** | Annuler / Rétablir | `Cmd/Ctrl+Z` · `Cmd/Ctrl+Shift+Z` | Navigue dans l’historique du document |
| **Édition** | Couper / Copier / Coller / Tout sélectionner | Raccourcis système | Actions presse-papiers natives |

### Zones de l’interface

- **Bandeau d’alerte** (conditionnel, en haut) : affiche les erreurs d’export PDF (avec lien direct vers le téléchargement de LibreOffice s’il est absent) ou d’opération fichier, avec bouton de fermeture `×`.
- **Barre d’outils** : historique, styles, police, taille, couleur, gras/italique/souligné, alignement, listes, retrait/interligne, insertions (tableau, lien, saut de page, TdM, image, forme, zone, en-tête), langue et bouton **Orthographe**, bascules **Révisions** et **Outils**, bloc **Rechercher / Remplacer**.
- **Barre d’état** : à gauche, nom du fichier actif, pastille `•` s’il existe des modifications non enregistrées, et dernier résultat du correcteur/thésaurus ; à droite, résumé du `CompatibilityReport` (`dégradé: … · perdu: …`) si un import/export `.docx` a signalé une perte, sinon le niveau de zoom courant (`Zoom 100 %`).
- **Zone de page** : en-tête de section (lecture seule dans la zone de page), corps éditable, pied de page.
- **Panneaux latéraux** : **Révisions** et **Outils**, affichables indépendamment à droite de la page.
- **Dialogues internes** (`PromptDialog`) : remplacent `window.prompt` pour la saisie d’URL, commentaires, notes, noms de champs ou filigrane.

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

![Aperçu visuel et architecture — pageforge](apercu.png)

> *Fiche visuelle générée depuis la documentation vérifiée (remplaçable par une capture d'écran native lors d'un lancement interactif).*

