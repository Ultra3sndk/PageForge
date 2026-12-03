/**
 * Off-main-thread `.docx` serializer used for periodic autosave so heavy
 * documents (100+ pages or embedded media) never stutter the editor UI thread.
 */

import { writeDocument } from '@pageforge/docx-io';
import type { DocumentModel } from '@pageforge/model';

interface WorkerRequest {
  id: number;
  document: DocumentModel;
}

interface WorkerResponse {
  id: number;
  bytes?: Uint8Array;
  error?: string;
}

interface DedicatedWorkerLike {
  onmessage: ((event: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (message: WorkerResponse, transfer?: Transferable[]) => void;
}

const scope = globalThis as unknown as DedicatedWorkerLike;

scope.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, document } = event.data;
  try {
    const { bytes } = writeDocument(document);
    // Transfer a clean standalone ArrayBuffer copy zero-copy back to the renderer.
    const standalone = new Uint8Array(bytes.byteLength);
    standalone.set(bytes);
    scope.postMessage({ id, bytes: standalone }, [standalone.buffer]);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    scope.postMessage({ id, error });
  }
};
