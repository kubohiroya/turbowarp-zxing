import type {QrRead} from './decode';

/** The first message carries the WebAssembly, every other one a frame. */
export type ToWorker =
  | {readonly wasmBinary: ArrayBuffer}
  | {readonly id: number; readonly frame: ImageBitmap};

export type FromWorker =
  | {readonly id: number; readonly read: QrRead | null}
  | {readonly id: number; readonly error: string};
