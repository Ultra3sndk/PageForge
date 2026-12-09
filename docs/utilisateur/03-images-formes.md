# Images, formes et zones de texte

Depuis l’onglet **Insertion** (ou par glisser-déposer direct d’une image `.png`/`.jpg`/`.gif`/`.webp`/`.svg` sur la fenêtre) :

- **Image** : insère une image locale dans le corps du document (stockée dans `word/media/` à l’enregistrement `.docx`).
- **Forme** : rectangle ou ellipse DrawingML avec couleur de fond et contour.
- **Zone** : zone de texte flottante (`textBox`).

Sélectionner un dessin affiche sa barre contextuelle d’habillage (**Aligné**, **Carré**, **Rapproché**, **Haut/Bas**), les boutons **−** / **+** et une **poignée de redimensionnement à la souris** en bas à droite. À l’export `.docx`, PageForge écrit du DrawingML réel (y compris pour les images placées dans les en-têtes/pieds via `headerN.xml.rels`).
