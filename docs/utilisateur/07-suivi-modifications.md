# Suivi des modifications et comparaison

Panneau **Révisions** :

- Lister, accepter ou refuser les insertions / suppressions
- Les suppressions ne reçoivent plus de barré artificiel à l’export
- Les changements de format (`rPrChange`) sont conservés
- Notes de bas de page, notes de fin, commentaires

Panneau **Outils** → **Comparaison** :

1. Enregistrer une référence
2. Modifier le document
3. Comparer à nouveau — les différences deviennent des révisions

À l’import Word, les balises `w:ins` / `w:del` / `rPrChange` sont lues et réécrites.
