/**
 * In-app modal prompt dialog replacing `window.prompt()` (unsupported in Electron).
 */

import { useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react';

import { IconClose } from './icons.js';

export interface PromptRequest {
  title: string;
  defaultValue?: string;
  placeholder?: string;
  onSubmit: (value: string) => void;
}

export interface PromptDialogProps {
  request: PromptRequest | null;
  onClose: () => void;
}

export function PromptDialog(props: PromptDialogProps): ReactElement | null {
  const { request, onClose } = props;
  const [value, setValue] = useState(request?.defaultValue ?? '');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setValue(request?.defaultValue ?? '');
    if (request !== null) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [request]);

  if (request === null) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    onClose();
    if (trimmed !== '') request.onSubmit(trimmed);
  };

  return (
    <div
      className="pf-dialog-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <form
        className="pf-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={request.title}
        onSubmit={handleSubmit}
      >
        <div className="pf-dialog-head">
          <h3>{request.title}</h3>
          <button type="button" className="pf-icon-btn" onClick={onClose} aria-label="Fermer">
            <IconClose size={14} />
          </button>
        </div>
        <div className="pf-dialog-body">
          <input
            ref={inputRef}
            type="text"
            value={value}
            placeholder={request.placeholder}
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
        <div className="pf-dialog-actions">
          <button type="button" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="pf-primary">
            Valider
          </button>
        </div>
      </form>
    </div>
  );
}
