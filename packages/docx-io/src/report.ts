/**
 * Compatibility measurement for a read or write.
 *
 * Feature keys are stable identifiers; UI dictionaries map them to locale
 * strings. Never put user-facing French/English sentences in this layer.
 */

/** Features the report can name. */
export type ReportFeature =
  | 'paragraphs'
  | 'runs'
  | 'styles'
  | 'alignment'
  | 'lists'
  | 'tables'
  | 'images'
  | 'headersFooters'
  | 'pageSetup'
  | 'footnotes'
  | 'endnotes'
  | 'comments'
  | 'trackedChanges'
  | 'fields'
  | 'toc'
  | 'hyperlinks'
  | 'macros'
  | 'embeddedObjects'
  | 'themes'
  | 'otherParts';

export interface CompatibilityReport {
  preserved: ReportFeature[];
  degraded: ReportFeature[];
  dropped: ReportFeature[];
  /** Package part names touched or skipped, for diagnostics. */
  parts: string[];
}

/** Empty report builder. */
export function emptyReport(): CompatibilityReport {
  return { preserved: [], degraded: [], dropped: [], parts: [] };
}

/** Adds a feature to a list if not already present. */
export function mark(
  report: CompatibilityReport,
  bucket: 'preserved' | 'degraded' | 'dropped',
  feature: ReportFeature,
): void {
  // Honesty: a feature cannot be both preserved and degraded/dropped.
  if (bucket === 'preserved') {
    report.degraded = report.degraded.filter((f) => f !== feature);
    report.dropped = report.dropped.filter((f) => f !== feature);
  } else {
    report.preserved = report.preserved.filter((f) => f !== feature);
    if (bucket === 'dropped') {
      report.degraded = report.degraded.filter((f) => f !== feature);
    }
  }
  if (!report[bucket].includes(feature)) report[bucket].push(feature);
}

/**
 * Downgrades a feature that was optimistically marked preserved when evidence
 * shows loss (e.g. empty text boxes, tables without any cell text).
 */
export function demote(
  report: CompatibilityReport,
  feature: ReportFeature,
  to: 'degraded' | 'dropped' = 'degraded',
): void {
  mark(report, to, feature);
}

/** True when nothing was degraded or dropped. */
export function isLossless(report: CompatibilityReport): boolean {
  return report.degraded.length === 0 && report.dropped.length === 0;
}
