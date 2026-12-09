/**
 * Application menu.
 */

import path from 'node:path';

import { Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';

import { IPC, type MenuCommand } from '../shared/ipc.cjs';

export interface MenuOptions {
  recentFiles?: readonly string[];
  onClearRecentFiles?: () => void;
  onCheckUpdates?: () => void;
}

/** Installs the application menu and forwards commands to the focused window. */
export function installApplicationMenu(
  getWindow: () => BrowserWindow | null,
  options: MenuOptions = {},
): void {
  const send = (command: MenuCommand): void => {
    getWindow()?.webContents.send(IPC.menuCommand, command);
  };
  const recentFiles = options.recentFiles ?? [];
  const recentSubmenu: MenuItemConstructorOptions[] =
    recentFiles.length === 0
      ? [{ label: 'Aucun document récent', enabled: false }]
      : [
          ...recentFiles.map((filePath) => ({
            label: path.basename(filePath),
            sublabel: filePath,
            click: () => send({ command: 'open-recent', path: filePath }),
          })),
          { type: 'separator' },
          {
            label: 'Effacer les documents récents',
            click: () => options.onClearRecentFiles?.(),
          },
        ];

  const template: MenuItemConstructorOptions[] = [
    {
      label: 'PageForge',
      submenu: [
        { role: 'about' },
        {
          label: 'Vérifier les mises à jour…',
          accelerator: 'CmdOrCtrl+U',
          click: () => options.onCheckUpdates?.(),
        },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Fichier',
      submenu: [
        { label: 'Nouveau', accelerator: 'CmdOrCtrl+N', click: () => send({ command: 'new' }) },
        {
          label: 'Nouveau depuis modèle',
          submenu: [
            {
              label: 'Document vierge',
              click: () => send({ command: 'new-template', templateId: 'blank' }),
            },
            {
              label: 'Lettre professionnelle',
              click: () => send({ command: 'new-template', templateId: 'letter' }),
            },
            {
              label: 'Rapport structuré',
              click: () => send({ command: 'new-template', templateId: 'report' }),
            },
            {
              label: 'Curriculum vitæ',
              click: () => send({ command: 'new-template', templateId: 'cv' }),
            },
          ],
        },
        { label: 'Ouvrir…', accelerator: 'CmdOrCtrl+O', click: () => send({ command: 'open' }) },
        { label: 'Ouvrir un document récent', submenu: recentSubmenu },
        { label: 'Enregistrer', accelerator: 'CmdOrCtrl+S', click: () => send({ command: 'save' }) },
        {
          label: 'Enregistrer sous…',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => send({ command: 'save-as' }),
        },
        { type: 'separator' },
        {
          label: 'Exporter PDF…',
          accelerator: 'CmdOrCtrl+Alt+P',
          click: () => send({ command: 'export-pdf' }),
        },
        { label: 'Imprimer…', accelerator: 'CmdOrCtrl+P', click: () => send({ command: 'print' }) },
        { type: 'separator' },
        process.platform === 'darwin'
          ? { role: 'close', label: 'Fermer la fenêtre' }
          : { role: 'quit', label: 'Quitter' },
      ],
    },
    {
      label: 'Édition',
      submenu: [
        { label: 'Annuler', accelerator: 'CmdOrCtrl+Z', click: () => send({ command: 'undo' }) },
        { label: 'Rétablir', accelerator: 'CmdOrCtrl+Shift+Z', click: () => send({ command: 'redo' }) },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        { label: 'Rechercher…', accelerator: 'CmdOrCtrl+F', click: () => send({ command: 'find' }) },
        {
          label: 'Rechercher et remplacer…',
          accelerator: 'CmdOrCtrl+H',
          click: () => send({ command: 'replace' }),
        },
      ],
    },
    {
      label: 'Affichage',
      submenu: [
        {
          label: 'Palette de commandes…',
          accelerator: 'CmdOrCtrl+Shift+P',
          click: () => send({ command: 'command-palette' }),
        },
        {
          label: 'Raccourcis clavier…',
          accelerator: 'CmdOrCtrl+/',
          click: () => send({ command: 'shortcuts' }),
        },
        { type: 'separator' },
        {
          label: 'Volet Navigation (Plan)',
          accelerator: 'CmdOrCtrl+Shift+N',
          click: () => send({ command: 'toggle-navigation' }),
        },
        {
          label: 'Volet Révisions',
          accelerator: 'CmdOrCtrl+Alt+M',
          click: () => send({ command: 'toggle-reviews' }),
        },
        {
          label: 'Volet Outils',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => send({ command: 'toggle-tools' }),
        },
        {
          label: 'Vérifier l’orthographe',
          accelerator: 'F7',
          click: () => send({ command: 'spell-check' }),
        },
        { type: 'separator' },
        { label: 'Zoom avant', accelerator: 'CmdOrCtrl+=', click: () => send({ command: 'zoom-in' }) },
        { label: 'Zoom arrière', accelerator: 'CmdOrCtrl+-', click: () => send({ command: 'zoom-out' }) },
        { label: 'Zoom 100 %', accelerator: 'CmdOrCtrl+0', click: () => send({ command: 'zoom-reset' }) },
        { type: 'separator' },
        {
          label: 'Mise en page…',
          click: () => send({ command: 'page-setup' }),
        },
      ],
    },
    {
      label: 'Fenêtre',
      submenu: [
        { role: 'minimize', label: 'Réduire' },
        { role: 'zoom', label: 'Agrandir la fenêtre' },
        { type: 'separator' },
        { role: 'front', label: 'Tout ramener au premier plan' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
