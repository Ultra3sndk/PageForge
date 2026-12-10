# Démarrer

1. **Installation macOS (recommandée)** : ouvrir `PageForge-1.2.0-universal.dmg` (application signée Developer ID et notarisée Apple) puis glisser `PageForge.app` dans `/Applications`. Depuis les sources : `pnpm install` puis `pnpm dev`.
2. **Mise à jour automatique 1-clic** : PageForge vérifie automatiquement les nouvelles versions sur GitHub Releases (au démarrage puis toutes les 6 h, ou manuellement via `Cmd/Ctrl+U` / la pastille de version dans l’en-tête). Quand une version est disponible, un clic télécharge le DMG, vérifie son empreinte SHA-256 et sa signature Apple, met à jour l’application et la relance.
3. **Créer ou ouvrir un document** : nouveau document (`Cmd/Ctrl+N`), **modèle prêt à l’emploi** (**Modèles** : *Vierge*, *Lettre*, *Rapport structuré*, *CV*), ouvrir un fichier existant (`Cmd/Ctrl+O`, liste **Récents**, double-clic Finder `.docx`/`.odt`/`.rtf`), ou **glisser-déposer** un document directement sur la fenêtre.
4. **Mode Page en direct** : activé par défaut (*Affichage → Mode Page*), il affiche directement les coupures de pages physiques (`Page X / N`) au fil de la frappe, avec édition sur la feuille des en-têtes, pieds de page et notes de bas de page.

La barre d’état inférieure affiche le style actif, l’indicateur `Page X / N`, le compteur de mots/caractères (cliquable pour ouvrir les **Statistiques détaillées**), les informations du correcteur, le résumé du `CompatibilityReport` en cas de perte/dégradation et le contrôle de zoom (`50 %` à `200 %`).

Raccourcis utiles : `Cmd/Ctrl+Shift+P` (**Palette de commandes**), `Cmd/Ctrl+/` (**Raccourcis clavier**), `Cmd/Ctrl+Shift+N` (**Volet Navigation / Plan**), `Cmd/Ctrl+Shift+.` (**Marques de mise en forme `¶`**), `Cmd/Ctrl+U` (**Vérifier les mises à jour**).
