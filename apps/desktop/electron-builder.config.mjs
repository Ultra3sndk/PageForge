/**
 * electron-builder configuration.
 *
 * Unsigned by decision — see docs (private distribution).
 */

const codeSignIdentity = process.env.PAGEFORGE_CSC_NAME ?? null;
const updatePublishUrl = process.env.PAGEFORGE_UPDATE_URL ?? null;
const buildNumber = process.env.PAGEFORGE_BUILD_NUMBER ?? '1';

export default {
  appId: 'com.pageforge.app',
  productName: 'PageForge',
  buildVersion: buildNumber,
  copyright: `Copyright © ${new Date().getFullYear()} PageForge`,
  directories: {
    output: 'release',
    buildResources: 'build',
  },
  // Omit `!node_modules/**/*` so electron-builder bundles production `dependencies`
  // (`nspell`, `dictionary-{fr,en,de}`) marked external in build.mjs while excluding devDependencies.
  files: ['dist/**/*', '!dist/**/*.map', 'package.json'],
  asar: true,
  forceCodeSigning: false,
  fileAssociations: [
    {
      ext: 'docx',
      name: 'Word Document',
      description: 'Document Microsoft Word (.docx)',
      role: 'Editor',
    },
    {
      ext: 'odt',
      name: 'OpenDocument Text',
      description: 'Document OpenDocument (.odt)',
      role: 'Editor',
    },
    {
      ext: 'rtf',
      name: 'Rich Text Format',
      description: 'Document Rich Text (.rtf)',
      role: 'Editor',
    },
  ],
  publish: updatePublishUrl === null ? null : [{ provider: 'generic', url: updatePublishUrl }],
  win: {
    icon: 'build/icon.png',
    target: [
      { target: 'nsis', arch: ['x64'] },
      { target: 'portable', arch: ['x64'] },
    ],
    artifactName: '${productName}-${version}-${arch}.${ext}',
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    shortcutName: 'PageForge',
    artifactName: '${productName}-${version}-${arch}-Setup.${ext}',
  },
  portable: {
    artifactName: '${productName}-${version}-${arch}-Portable.${ext}',
  },
  mac: {
    icon: 'build/icon.icns',
    identity: codeSignIdentity,
    hardenedRuntime: codeSignIdentity !== null,
    entitlements: codeSignIdentity !== null ? 'build/entitlements.mac.plist' : undefined,
    entitlementsInherit: codeSignIdentity !== null ? 'build/entitlements.mac.plist' : undefined,
    gatekeeperAssess: false,
    notarize: false,
    target: [{ target: 'dmg', arch: ['universal'] }],
    category: 'public.app-category.productivity',
    artifactName: '${productName}-${version}-${arch}.${ext}',
  },
  dmg: {
    title: 'PageForge',
  },
  linux: {
    icon: 'build/icon.png',
    target: [
      { target: 'AppImage', arch: ['x64'] },
      { target: 'deb', arch: ['x64'] },
    ],
    category: 'Office',
    artifactName: '${productName}-${version}-${arch}.${ext}',
  },
};
