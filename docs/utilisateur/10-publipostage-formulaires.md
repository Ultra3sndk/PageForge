# Publipostage, formulaires, équations, graphiques

Ouvrez le panneau **Outils** dans la barre d’outils :

- **Publipostage** : coller un CSV (en-tête + lignes), charger la source,
  insérer un `MERGEFIELD`, fusionner l’enregistrement actif
- **Formulaires** : champ texte, case à cocher, liste déroulante — le texte
  autour d’une case à cocher est conservé
- **Équation** : saisir une forme linéaire (`a^2+b^2=c^2`) ; l’export écrit de
  l’OMML (`m:oMath`), pas seulement du texte brut
- **Graphique** : insérer un graphique ; l’export écrit une partie
  `word/charts/chartN.xml` et un `c:chart` DrawingML

Les champs MERGEFIELD / DATE / FORM* et l’OMML importés sont conservés.
