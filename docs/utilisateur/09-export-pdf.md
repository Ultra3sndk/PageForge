# Exporter en PDF

Dans l’application desktop, l’export PDF utilise le moteur Chromium
(`printToPDF`) : polices Unicode (accents, CJK selon le système), images,
vraie pagination (sauts de page et sections), tableaux et liens.

Menu Fichier → Exporter PDF.

Les signets (outlines) suivent les styles Titre / Heading. Le dernier signet
n’a pas de `/Next` nul.
