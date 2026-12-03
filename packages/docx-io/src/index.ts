export type { CompatibilityReport, ReportFeature } from './report.js';
export { emptyReport, isLossless, mark } from './report.js';

export type { ReadResult } from './read.js';
export { EncryptedDocumentError, isOleCompoundFile, readDocument } from './read.js';

export type { WriteResult } from './write.js';
export { writeDocument } from './write.js';

export type { DocxSchemaValidation, SectPrValidationIssue } from './schema.js';
export {
  SECTPR_CHILD_ORDER,
  extractSectPrChildSequences,
  isSectPrOrderValid,
  validateDocumentSectPr,
  validateDocxSchema,
  validateDocxPackageParts,
} from './schema.js';
