# Suivi des modifications en temps réel et comparaison

Depuis l’onglet **Révision** ou le panneau **Révisions** (`Cmd/Ctrl+Alt+M`) :

- **Suivi des modifications** : une fois activé, chaque frappe est automatiquement marquée en insertion soulignée verte (`<ins>` / `w:ins`), et chaque suppression (`Retour arrière` / `Suppr`) barre le texte en rouge (`<del>` / `w:del` + `<w:delText>`) sans l’effacer.
- **Accepter / Refuser** : accepter ou refuser individuellement dans le panneau **Révisions**, ou utiliser **Tout accepter** / **Tout refuser** dans le ruban.
- Les changements de mise en forme importés (`rPrChange`, `pPrChange`) sont conservés sans altération à l’export `.docx`.

Depuis le panneau **Outils → Comparaison** :

1. Cliquer sur **Comparer / référence** pour mémoriser l’état de référence ;
2. Modifier le document ;
3. Cliquer à nouveau sur **Comparer / référence** : le diff LCS génère les révisions (`+insertions / −suppressions`). **Effacer réf.** réinitialise la référence.
