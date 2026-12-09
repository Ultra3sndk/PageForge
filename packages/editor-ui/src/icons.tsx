/**
 * Inline vector icons shared across PageForge chrome.
 *
 * Every icon sets `aria-hidden="true"` and contains no text nodes so button
 * `textContent` remains exact for accessibility and automated checks.
 */

import type { ReactElement } from 'react';

interface IconProps {
  size?: number;
}

function svgProps(size = 14) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.85,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    className: 'pf-icon',
  };
}

export function IconFilePlus({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M12 18v-6" />
      <path d="M9 15h6" />
    </svg>
  );
}

export function IconFolderOpen({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H3V7z" />
      <path d="M3 10h18l-1.5 9a2 2 0 0 1-2 1.7H6.5a2 2 0 0 1-2-1.7L3 10z" />
    </svg>
  );
}

export function IconSave({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
      <path d="M17 21v-8H7v8" />
      <path d="M7 3v5h8" />
    </svg>
  );
}

export function IconPdf({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M8 15h8" />
      <path d="M8 11h3" />
    </svg>
  );
}

export function IconPrint({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M6 9V2h12v7" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="8" />
    </svg>
  );
}

export function IconUndo({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </svg>
  );
}

export function IconRedo({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="m15 14 5-5-5-5" />
      <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
    </svg>
  );
}

export function IconSearch({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

export function IconCommand({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z" />
    </svg>
  );
}

export function IconKeyboard({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M8 16h8" />
    </svg>
  );
}

export function IconSun({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  );
}

export function IconMoon({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  );
}

export function IconContrast({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 3v18" />
      <path d="M12 8l5-3M12 12l7-4M12 16l6-3" />
    </svg>
  );
}

export function IconAlignLeft({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M3 6h18M3 12h12M3 18h15" />
    </svg>
  );
}

export function IconAlignCenter({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M3 6h18M6 12h12M4 18h16" />
    </svg>
  );
}

export function IconAlignRight({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M3 6h18M9 12h12M6 18h15" />
    </svg>
  );
}

export function IconAlignJustify({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M3 6h18M3 12h18M3 18h18" />
    </svg>
  );
}

export function IconListBullet({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M8 6h13M8 12h13M8 18h13" />
      <circle cx="4" cy="6" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="18" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconListNumber({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M10 6h11M10 12h11M10 18h11" />
      <path d="M4 6h1v4M4 10h2M4 15h2l-2 3h2" />
    </svg>
  );
}

export function IconIndent({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M11 6h10M11 12h10M11 18h10M3 8l4 4-4 4" />
    </svg>
  );
}

export function IconLineSpacing({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M11 6h10M11 12h10M11 18h10M5 6v12M3 8l2-2 2 2M3 16l2 2 2-2" />
    </svg>
  );
}

export function IconTable({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 10h18M3 15h18M12 4v16" />
    </svg>
  );
}

export function IconLink({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

export function IconPageBreak({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M5 4h14v5H5zM5 15h14v5H5z" />
      <path d="M3 12h3M10 12h4M18 12h3" />
    </svg>
  );
}

export function IconImage({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9" r="1.5" />
      <path d="m21 16-5-5-5 5-3-3-5 5" />
    </svg>
  );
}

export function IconShape({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <rect x="3" y="10" width="10" height="10" rx="2" />
      <circle cx="15.5" cy="8.5" r="5" />
    </svg>
  );
}

export function IconTextBox({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M8 9h8M12 9v7" />
    </svg>
  );
}

export function IconSpell({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="m4 14 4-10 4 10M5.5 11h5" />
      <path d="m14 17 2.5 2.5L21 15" />
    </svg>
  );
}

export function IconReviews({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  );
}

export function IconTools({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M12 3v3M12 18v3M4.22 6.22l2.12 2.12M17.66 17.66l2.12 2.12M3 12h3M18 12h3M4.22 17.78l2.12-2.12M17.66 6.34l2.12-2.12" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function IconClose({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

export function IconOutline({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M4 6h16M8 12h12M12 18h8" />
      <circle cx="4" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="8" cy="18" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconColumns({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M12 4v16" />
    </svg>
  );
}

export function IconOrientation({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M9 12h6M12 9v6" />
    </svg>
  );
}

export function IconTemplate({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M3 9h18M9 9v11" />
    </svg>
  );
}

export function IconRecent({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

export function IconChart({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M3 20h18" />
      <rect x="5" y="11" width="3" height="7" />
      <rect x="10.5" y="7" width="3" height="11" />
      <rect x="16" y="4" width="3" height="14" />
    </svg>
  );
}

export function IconEquation({ size }: IconProps): ReactElement {
  return (
    <svg {...svgProps(size)}>
      <path d="M18 5H7l5 7-5 7h11" />
    </svg>
  );
}
