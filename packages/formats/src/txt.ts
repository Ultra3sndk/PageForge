import { documentFromPlainText, documentPlainText, type DocumentModel } from '@pageforge/model';

export function readTxt(text: string, title = 'Untitled'): DocumentModel {
  return documentFromPlainText(text, title);
}

export function writeTxt(doc: DocumentModel): string {
  return documentPlainText(doc);
}
