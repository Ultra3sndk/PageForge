import { describe, expect, it } from 'vitest';

describe('PageForge Windows packaging config', () => {
  it('uses distinct artifact names for Windows NSIS and portable targets', async () => {
    const configUrl = new URL('../electron-builder.config.mjs', import.meta.url).href;
    const { default: config } = (await import(configUrl)) as {
      default: { nsis?: { artifactName?: string }; portable?: { artifactName?: string } };
    };
    expect(config.nsis?.artifactName).toBeTruthy();
    expect(config.portable?.artifactName).toBeTruthy();
    expect(config.nsis?.artifactName).not.toBe(config.portable?.artifactName);
  });
});
