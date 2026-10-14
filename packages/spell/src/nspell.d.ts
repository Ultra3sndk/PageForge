declare module 'nspell' {
  interface NSpell {
    correct(word: string): boolean;
    suggest(word: string): string[];
    personal(buf: Buffer | Uint8Array | string): NSpell;
    add(word: string, flags?: string): NSpell;
  }

  interface NSpellConstructor {
    (aff: Buffer | Uint8Array | string, dic?: Buffer | Uint8Array | string): NSpell;
    (dictionary: { aff: Buffer | Uint8Array | string; dic: Buffer | Uint8Array | string }): NSpell;
  }

  const nspell: NSpellConstructor;
  export = nspell;
}
