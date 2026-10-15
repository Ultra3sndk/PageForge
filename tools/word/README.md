# Harnais Microsoft Word (AppleScript)

Sur ce Mac, Word est attendu à `/Applications/Microsoft Word.app`.

## Scripts

| Script | Rôle |
| --- | --- |
| `open-check.applescript` | Ouvre un `.docx`, lit `compute statistics` (pages), détecte une réparation (`missing value`), ferme **uniquement** ce document (`saving no`). Timeout harnais : **40 s** puis `pkill -9 -x "Microsoft Word"` si gel (audit 7). |
| `open-roundtrip.applescript` | Ouvre → ré-enregistre → ferme ce document. |
| `word-write.applescript` | Crée un document Word minimal pour lecture PageForge. |
| `pagecount.applescript` | Compte les pages d'un document déjà ouvert. |

## Règles de sécurité

- Ne jamais `close every document`.
- Ne jamais `killall` Word.
- Ne fermer que les documents ouverts par le test (nom de fichier exact).
- Toujours `saving no` sur les copies jetables du test.

```bash
pnpm verify:word
# équivalent : PAGEFORGE_VERIFY_WORD=1 pnpm exec vitest run tools/word/test
# corpus : PAGEFORGE_VERIFY_WORD=1 pnpm exec vitest run tools/differential/test/corpus-equality.test.ts
```

Sans `PAGEFORGE_VERIFY_WORD=1`, les tests passent en no-op (évite de bloquer
`pnpm test` sur un dialogue Word). Ils s'ignorent aussi si Word n'est pas installé.
