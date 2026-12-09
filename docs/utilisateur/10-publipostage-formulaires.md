# Publipostage en lot, formulaires, équations et graphiques

Depuis le panneau **Outils** (`Cmd/Ctrl+Shift+O`) et l’onglet **Insertion** :

- **Publipostage** : coller un CSV (en-tête + lignes, compatible RFC 4180), cliquer sur **Charger CSV**, insérer des champs **MERGEFIELD**, parcourir les enregistrements avec `◀ 1 / N ▶`, cliquer sur **Fusionner** pour la fiche active ou sur **Exporter lot .docx** / **Exporter lot .pdf** pour générer un fichier par enregistrement dans un dossier choisi.
- **Formulaires** : champ **Texte**, **Case** à cocher et **Liste** déroulante ; les cases modernes Word (`w14:checkbox` / SDT) sont préservées en aller-retour `.docx`.
- **Équation (OMML ↔ MathML)** : saisir une formule linéaire ou ouvrir la **Palette visuelle…** (structures `a/b`, `x²`, `xᵢ`, `√x`, `∑`, `∫`, `lim`, `Quad.`, 22 symboles grecs/maths + aperçu MathML en direct) ; l’export écrit de l’OMML structuré (`m:oMath`).
- **Graphique vectoriel SVG** : choisir **Barres**, **Courbes**, **Aires** ou **Secteurs**, définir titre, catégories et séries ; un clic sur un graphique inséré permet d’en changer le type ou de le **Renommer…** en place. L’export `.docx` génère `word/charts/chartN.xml`.
