# Table des matières, index, légendes et champs dynamiques

Depuis l’onglet **Références** (et le panneau **Outils**) :

- **Table des matières (TdM)** : générée automatiquement depuis les titres (niveaux 1 à 3) avec signets cibles, champ `TOC` et prise en charge de la **numérotation hiérarchique automatique `1.1.1`** lorsqu’elle est activée dans l’onglet *Accueil*. Le volet **Navigation (Plan)** (`Cmd/Ctrl+Shift+N`) affiche la même arborescence en direct pour sauter d’une section à l’autre.
- **Légendes & Renvois** : style `Caption` (`Figure 1. …`) avec signet automatique et blocs `crossRef` résolus vers signet, titre, note ou légende.
- **Index** : marques `XE` (**Marquer index**) et bloc `INDEX` trié (**Insérer index**).
- **Actualiser champs** : rafraîchit en une passe la TdM, l’index, les renvois ainsi que les champs dynamiques **`IF`** (`IF 10 >= 10 "Oui" "Non"`), **`STYLEREF`** (`STYLEREF "Heading1"`) et les **formules de tableau** (`=SUM(ABOVE)`, `=AVERAGE(LEFT)`, `=COUNT(ABOVE)`, `=MIN`/`=MAX`).
