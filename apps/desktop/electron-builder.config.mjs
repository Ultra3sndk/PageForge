/**
 * electron-builder configuration.
 *
 * Unsigned by decision — see docs (private distribution).
 */

const codeSignIdentity = process.env.PAGEFORGE_CSC_NAME ?? null;
const updatePublishUrl = process.env.PAGEFORGE_UPDATE_URL ?? null;

export default {
  appId: 'com.pageforge.app',
  productName: 'PageForge',
  copyright: `Copyright © ${new Date().getFullYear()} PageForge`,
  directories: {
    output: 'release',
    buildResources: 'build',
  },
  files: ['dist/**/*', '!dist/**/*.map', '!node_modules/**/*', 'package.json'],
  asar: true,
  forceCodeSigning: false,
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
  },
  mac: {
    icon: 'build/icon.icns',
    identity: codeSignIdentity,
    hardenedRuntime: codeSignIdentity !== null,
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
