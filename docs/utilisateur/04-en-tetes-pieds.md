# En-têtes, pieds de page, Mode Page et aperçu multi-pages

## Édition directe sur la feuille

Il n’est pas nécessaire d’ouvrir une boîte de dialogue : survolez le haut ou le bas de la feuille (ou utilisez **Insertion → En-tête / Pied**) puis cliquez pour saisir directement votre en-tête ou pied de page. Une micro-barre contextuelle s’affiche automatiquement avec :

- **`+ Page`** : insère le champ dynamique `PAGE` ;
- **`+ Nb pages`** : insère le champ dynamique `NUMPAGES` ;
- **`+ Date`** : insère la date du jour ;
- **`1re page diff.`** (`titlePage`) : en-tête et pied distincts sur la page de couverture ;
- **`Paires / Impaires`** (`differentOddEven`) : variantes paires et impaires.

La **numérotation personnalisée** (`pgNumType`) est également réglable depuis l’onglet **Mise en page** et conservée à l’export `.docx` et PDF.

## Mode Page en direct et aperçu multi-pages

- **Mode Page en direct** (*Affichage → Mode Page*, activé par défaut) : affiche les séparateurs physiques de pages avec leurs en-têtes et pieds (`Page X / N`) recalculés en direct pendant la frappe dans ProseMirror, en respectant les sauts manuels et les propriétés `Solidaire` (`keepNext`).
- **Aperçu WYSIWYG multi-pages (`Pages (N)`)** (barre rapide et onglet **Affichage**) : affiche chaque feuille physique séparée avec sa propre orientation (portrait/paysage par section), ses marges, son en-tête/pied évalué (`PAGE`/`NUMPAGES`), ses notes de bas de page et son filigrane. Cliquer sur un bloc ramène directement le curseur ProseMirror dessus.
