import wasmDataUri from 'zxing-wasm/reader/zxing_reader.wasm?inline';
import {decodeQrCode, prepareDecoder, type QrRead} from './decode';

export type {QrRead, StructuredAppendInfo} from './decode';

/** Reads the first QR code in an image in this thread, or nothing. */
export async function readQrCode(image: ImageData): Promise<QrRead | null> {
  await prepareDecoder(wasmBinary);
  return decodeQrCode(image);
}

/**
 * The WebAssembly this bundle carries.
 *
 * The module is inlined rather than fetched: a packaged TurboWarp project runs from a single file,
 * often offline, and has no server beside it to fetch a `.wasm` from.
 */
export function wasmBinary(): ArrayBuffer {
  return bytesOfDataUri(wasmDataUri).buffer as ArrayBuffer;
}

function bytesOfDataUri(uri: string): Uint8Array {
  const base64 = uri.slice(uri.indexOf(',') + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}
