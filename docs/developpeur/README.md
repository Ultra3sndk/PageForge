# Guide développeur PageForge

## Monorepo

```
apps/desktop          Electron (main + renderer + IPC spell + PDF LibreOffice)
  src/main/libreoffice-pdf.ts   Export PDF (docx → soffice writer_pdf_Export)
packages/model        DocumentModel pur + ommlToMathMl (nary, matrices)
packages/docx-io      DOM OOXML + validateDocxSchema (CT_SectPr) + DrawingML
packages/spell        /node = Hunspell ; /browser = thésaurus (safe renderer)
packages/formats      txt/md/html/rtf/odt (tableaux)
packages/editor-ui    React : éditeur, ReviewsPanel, ToolsPanel, PromptDialog
tools/*               Harnais Word (open-check) / LibreOffice / égalité
fixtures/corpus       25 docx de non-régression
resources/fonts       Carlito (OFL) + Noto Sans (éditeur)
```

## Commandes

```bash
pnpm install
pnpm setup:verify
pnpm test              # Vitest + smoke Electron (inclut LO PDF si soffice dispo)
pnpm test:unit         # Vitest seul
pnpm smoke             # Démarrage PAGEFORGE_READY
pnpm e2e               # 6 scénarios interactifs Electron via CDP natif
pnpm typecheck
pnpm lint              # ESLint TypeScript + contrôles packaging
pnpm dev
pnpm verify:docx
pnpm exec vitest run tools/differential/test/corpus-equality.test.ts
```

Désactiver LO : `PAGEFORGE_VERIFY_LIBREOFFICE=0`.
Chemin soffice : `PAGEFORGE_SOFFICE=/chemin/vers/soffice` (chemin invalide =
erreur immédiate, pas de repli). Verrou : `<os.tmpdir()>/pageforge-soffice.lock`
(création atomique `linkSync`, attente `Atomics.wait`, PID ; orphelins nettoyés).
Word : `PAGEFORGE_VERIFY_WORD=1` (utilise `tools/word/open-check.applescript`).

## Règles

1. Toute vérité documentaire vit dans `DocumentModel`.
2. Les pertes se mesurent via `CompatibilityReport` (pas de faux `preserved`).
3. Pas de VBA. Le parseur OOXML est un vrai DOM (`packages/docx-io/src/xml.ts`).
4. **Ne jamais** importer `@pageforge/spell` (entrée Node) dans le renderer —
   utiliser `@pageforge/spell/browser` + IPC `spellCheck`.
5. **Ne jamais** `close every document` / `killall` Word — fermer uniquement
   les documents ouverts par le test, par nom exact, avec `saving no`.
6. Commits locaux uniquement vers le bare `/Volumes/X/repos/pageforge.git`
   (hook `post-commit`) — jamais GitHub.
7. Les tests PDF doivent appeler **`docxBytesToPdf` de `libreoffice-pdf.ts`**,
   pas une copie des arguments `soffice`.
8. Écrire `w:sectPr` dans l’ordre CT_SectPr ; valider avec `validateDocxSchema`.
9. **Interdit** de calibrer les tests PDF sur le corpus : pas d’exception /
   seuil / regex sur un nom de fichier. Assertions = contenu du modèle
   (titres, HF, PAGE/NUMPAGES, paysage, accents, équations, notes).

## Parseur OOXML

`read.ts` / `write.ts` : hyperliens, sections, styles, numbering, tableaux
imbriqués, drawings (corps + **header/footer rels**), charts `c:chart`,
SDT/`w14:checkbox`, `w:ins`/`w:del`/`rPrChange`, `w:dstrike`, `w:shd` run,
notes, commentaires, champs mixtes, OMML, tabs, vertAlign, smallCaps, sauts.

## PDF

`writeDocument` (docx) → IPC `exportPdf` → `libreoffice-pdf.ts`
(`docxBytesToPdf` : temp + `UserInstallation` isolé + filtre
`writer_pdf_Export` avec ExportBookmarks / UseTaggedPDF / EmbedStandardFonts).
LibreOffice **requis** ; UI : bandeau d’erreur + lien de téléchargement si
absent. Timeout et nettoyage des temporaires à chaque export.

## Correcteur

Dictionnaires Hunspell FR/EN/DE (licences libres) chargés uniquement dans le
main (`ensureDictionaries`). Thésaurus dans `@pageforge/spell/browser`.

## Corpus d’audit

`tools/differential/test/corpus-equality.test.ts` : égalité des compteurs
OOXML + textes paragraphes + PDF PageForge (pages = LO directe du `.docx`
original du corpus, signets si titres, Page N sur M, HF, paysage, accents,
équations, notes).
