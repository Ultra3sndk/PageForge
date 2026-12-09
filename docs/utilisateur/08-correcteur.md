# Correcteur orthographique, grammaire et synonymes

Depuis l’onglet **Révision** (ou touche `F7`) :

- **Langue (`FR / EN / DE`)** : sélectionne le dictionnaire Hunspell réel chargé dans le processus principal Electron (`nspell` + `dictionary-{fr,en,de}`), 100 % hors ligne.
- **Auto-ortho** : activé par défaut, souligne automatiquement en rouge ondulé les mots inconnus au fil de la frappe (déclenchement différé).
- **Clic droit sur un mot souligné** : ouvre un menu contextuel offrant les **suggestions cliquables**, **Ajouter au dictionnaire** (`<userData>/user-dict.txt`, persistant) et **Ignorer**.
- **Barre de suggestions & thésaurus** : affiche également les corrections rapides, les alertes grammaticales et les synonymes du premier mot du paragraphe actif dans la barre d’état.
