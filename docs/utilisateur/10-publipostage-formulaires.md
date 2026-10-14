# Publipostage, formulaires, équations, graphiques

Ouvrez le panneau **Outils** dans la barre d’outils :

- **Publipostage** : coller un CSV (en-tête + lignes), charger la source,
  insérer un `MERGEFIELD`, fusionner l’enregistrement actif
- **Formulaires** : champ texte, case à cocher, liste déroulante — le texte
  autour d’une case à cocher est conservé ; les cases modernes Word
  (`w14:checkbox` / SDT) sont préservées à l’import/export
- **Équation** : saisir une forme linéaire (`E = mc^2`, `a/b`, `sqrt(x)`) ;
  l’export écrit de l’OMML structuré (`m:sSup`, `m:f`, `m:rad`), pas un seul
  run linéaire
- **Graphique** : titre, catégories et séries éditables ; l’export écrit une
  partie `word/charts/chartN.xml` **avec** les séries et catégories (pas un
  `plotArea` vide)
- **Table des matières** : insertion TdM depuis le panneau Outils

Les champs MERGEFIELD / DATE / FORM* et l’OMML importés sont conservés.
