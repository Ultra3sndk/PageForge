/**
 * Command Palette (Cmd/Ctrl+Shift+P) and Keyboard Shortcuts modal (Cmd/Ctrl+/).
 *
 * Shared Forge Suite ergonomics: instant keyboard filtering, arrow navigation,
 * and crisp keycap badges.
 */

import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';

import { IconClose, IconKeyboard, IconSearch } from './icons.js';

export interface PaletteCommand {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  keywords?: string;
  run: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  commands: readonly PaletteCommand[];
  onClose: () => void;
}

export function CommandPalette(props: CommandPaletteProps): ReactElement | null {
  const { open, commands, onClose } = props;
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle === '') return commands;
    return commands.filter((cmd) => {
      const hay = `${cmd.label} ${cmd.category} ${cmd.keywords ?? ''} ${cmd.shortcut ?? ''}`.toLowerCase();
      return needle.split(/\s+/).every((part) => hay.includes(part));
    });
  }, [commands, query]);

  const safeIndex = filtered.length === 0 ? 0 : Math.min(activeIndex, filtered.length - 1);

  if (!open) return null;

  const execute = (cmd: PaletteCommand | undefined) => {
    if (cmd === undefined) return;
    onClose();
    cmd.run();
  };

  return (
    <div
      className="pf-dialog-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="pf-dialog pf-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Palette de commandes"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (filtered.length > 0) setActiveIndex((i) => (i + 1) % filtered.length);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (filtered.length > 0) setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
          } else if (e.key === 'Enter') {
            e.preventDefault();
            execute(filtered[safeIndex]);
          }
        }}
      >
        <div className="pf-palette-search">
          <IconSearch size={16} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            placeholder="Rechercher une commande (ex. tableau, PDF, titre, sombre…)"
            aria-label="Filtrer les commandes"
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
          />
          <kbd className="pf-kbd">Échap</kbd>
        </div>
        <div className="pf-palette-list" role="listbox" aria-label="Commandes disponibles">
          {filtered.length === 0 ? (
            <p className="pf-palette-empty">Aucune commande correspondante.</p>
          ) : (
            filtered.map((cmd, idx) => (
              <button
                key={cmd.id}
                type="button"
                role="option"
                aria-selected={idx === safeIndex}
                className={`pf-palette-item${idx === safeIndex ? ' active' : ''}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => execute(cmd)}
              >
                <span className="pf-palette-meta">
                  <span className="pf-palette-cat">{cmd.category}</span>
                  <span className="pf-palette-label">{cmd.label}</span>
                </span>
                {cmd.shortcut !== undefined ? <kbd className="pf-kbd">{cmd.shortcut}</kbd> : null}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export interface ShortcutGroup {
  title: string;
  items: ReadonlyArray<{ label: string; keys: string }>;
}

export interface ShortcutsDialogProps {
  open: boolean;
  groups: readonly ShortcutGroup[];
  onClose: () => void;
}

export function ShortcutsDialog(props: ShortcutsDialogProps): ReactElement | null {
  const { open, groups, onClose } = props;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="pf-dialog-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="pf-dialog pf-shortcuts-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Raccourcis clavier"
      >
        <div className="pf-dialog-head">
          <div className="pf-dialog-title">
            <IconKeyboard size={16} />
            <h3>Raccourcis clavier — PageForge</h3>
          </div>
          <button
            type="button"
            className="pf-icon-btn"
            onClick={onClose}
            aria-label="Fermer les raccourcis"
          >
            <IconClose size={15} />
          </button>
        </div>
        <div className="pf-shortcuts-grid">
          {groups.map((group) => (
            <section key={group.title} className="pf-shortcut-group">
              <h4>{group.title}</h4>
              <ul>
                {group.items.map((item) => (
                  <li key={`${group.title}-${item.label}`}>
                    <span>{item.label}</span>
                    <kbd className="pf-kbd">{item.keys}</kbd>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
