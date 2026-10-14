/** Minimal OMML wrapper for linear equation text (round-trip when no imported OMML). */

export function linearToOmml(linear: string): string {
  const escaped = linear
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
  return (
    `<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">` +
    `<m:r><m:t xml:space="preserve">${escaped}</m:t></m:r></m:oMath>`
  );
}
