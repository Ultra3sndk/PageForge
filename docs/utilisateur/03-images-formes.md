# Images, formes et zones de texte

Boutons **Image**, **Forme** et **Zone** :

- **Image** : ouvre un sélecteur de fichier (`PNG`, `JPEG`, `GIF`, `WebP`, `SVG`) et intègre l’image dans le document (ainsi que les images importées via `.docx`)
- **Forme** : rectangle / ellipse flottante avec couleur de fond
- **Zone** : cadre de texte flottant

L’habillage (wrap) suit Word : inline, carré, serré, transparent, haut et bas,
derrière / devant le texte. À l’enregistrement `.docx`, PageForge écrit du
DrawingML réel avec les fichiers dans `word/media/`.
