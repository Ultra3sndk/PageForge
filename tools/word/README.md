# Harnais Microsoft Word (AppleScript)

Sur ce Mac, Word est attendu à `/Applications/Microsoft Word.app`.

Le script `open-roundtrip.applescript` :

1. ouvre un `.docx` écrit par PageForge ;
2. le ré-enregistre sous un autre chemin ;
3. quitte Word.

Inversement, `word-write.applescript` crée un document Word minimal et
l'enregistre pour que PageForge le lise.

```bash
pnpm verify:word
# équivalent : PAGEFORGE_VERIFY_WORD=1 pnpm exec vitest run tools/word/test
```

Sans `PAGEFORGE_VERIFY_WORD=1`, les tests passent en no-op (évite de bloquer
`pnpm test` sur un dialogue Word). Ils s'ignorent aussi si Word n'est pas installé.
