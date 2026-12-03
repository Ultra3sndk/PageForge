/**
 * Application menu.
 */

import { Menu, type BrowserWindow, type MenuItemConstructorOptions } from 'electron';

import { IPC, type MenuCommand } from '../shared/ipc.cjs';

/** Installs the application menu and forwards commands to the focused window. */
export function installApplicationMenu(getWindow: () => BrowserWindow | null): void {
  const send = (command: MenuCommand): void => {
    getWindow()?.webContents.send(IPC.menuCommand, command);
  };

  const template: MenuItemConstructorOptions[] = [
    {
      label: 'PageForge',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    {
      label: 'Fichier',
      submenu: [
        { label: 'Nouveau', accelerator: 'CmdOrCtrl+N', click: () => send({ command: 'new' }) },
        { label: 'Ouvrir…', accelerator: 'CmdOrCtrl+O', click: () => send({ command: 'open' }) },
        { label: 'Enregistrer', accelerator: 'CmdOrCtrl+S', click: () => send({ command: 'save' }) },
        {
          label: 'Enregistrer sous…',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => send({ command: 'save-as' }),
        },
        { type: 'separator' },
        {
          label: 'Exporter PDF…',
          click: () => send({ command: 'export-pdf' }),
        },
        { label: 'Imprimer…', accelerator: 'CmdOrCtrl+P', click: () => send({ command: 'print' }) },
      ],
    },
    {
      label: 'Affichage',
      submenu: [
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
      label: 'Édition',
      submenu: [
        { label: 'Annuler', accelerator: 'CmdOrCtrl+Z', click: () => send({ command: 'undo' }) },
        { label: 'Rétablir', accelerator: 'CmdOrCtrl+Shift+Z', click: () => send({ command: 'redo' }) },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
