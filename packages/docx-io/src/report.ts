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
  | 'watermark'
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

/**
 * Adds a feature to a bucket monotonically: `dropped` > `degraded` > `preserved`.
 *
 * Honesty rule: once a feature has been marked `degraded` or `dropped` anywhere
 * in a document, a later `preserved` instance of that same feature must never
 * erase the earlier loss.
 */
export function mark(
  report: CompatibilityReport,
  bucket: 'preserved' | 'degraded' | 'dropped',
  feature: ReportFeature,
): void {
  if (bucket === 'preserved') {
    if (report.degraded.includes(feature) || report.dropped.includes(feature)) {
      return;
    }
    if (!report.preserved.includes(feature)) report.preserved.push(feature);
    return;
  }

  if (bucket === 'degraded') {
    if (report.dropped.includes(feature)) return;
    report.preserved = report.preserved.filter((f) => f !== feature);
    if (!report.degraded.includes(feature)) report.degraded.push(feature);
    return;
  }

  // bucket === 'dropped'
  report.preserved = report.preserved.filter((f) => f !== feature);
  report.degraded = report.degraded.filter((f) => f !== feature);
  if (!report.dropped.includes(feature)) report.dropped.push(feature);
}

/** True when nothing was degraded or dropped. */
export function isLossless(report: CompatibilityReport): boolean {
  return report.degraded.length === 0 && report.dropped.length === 0;
}
