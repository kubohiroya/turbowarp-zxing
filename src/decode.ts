import {prepareZXingModule, readBarcodes} from 'zxing-wasm/reader';

/**
 * Where a symbol sits in a Structured Append message (ISO/IEC 18004): its 0-based position, how many
 * symbols the message has, and the parity byte they share.
 */
export interface StructuredAppendInfo {
  readonly index: number;
  readonly count: number;
  readonly parity: number;
}

/** One QR code read from a frame. */
export interface QrRead {
  /** The symbol's content as text. For a Structured Append symbol, only this symbol's share. */
  readonly text: string;
  /** The symbol's content as bytes, exactly as encoded. Join Structured Append symbols by these. */
  readonly bytes: Uint8Array;
  /** Present when the symbol is part of a Structured Append message. */
  readonly structuredAppend: StructuredAppendInfo | null;
}

let prepared: Promise<unknown> | undefined;

/** Loads zxing-cpp once in this thread. */
export function prepareDecoder(wasmBinary: () => ArrayBuffer): Promise<unknown> {
  prepared ??= Promise.resolve(
    prepareZXingModule({overrides: {wasmBinary: wasmBinary()}, fireImmediately: true})
  );
  return prepared;
}

/**
 * Reads the first QR code in an image with zxing-cpp, or nothing.
 *
 * `tryHarder` is on: a code on a projection or a phone held up to a camera is small, blurred and seen
 * at an angle, and a frame that reads slowly is better than one that does not read.
 */
export async function decodeQrCode(image: ImageData): Promise<QrRead | null> {
  const [result] = await readBarcodes(image, {
    formats: ['QRCode'],
    tryHarder: true,
    maxNumberOfSymbols: 1
  });
  if (!result || !result.isValid) return null;
  const parity = Number.parseInt(result.sequenceId, 10);
  return {
    text: result.text,
    bytes: result.bytes,
    structuredAppend:
      result.sequenceSize > 0 && result.sequenceIndex >= 0 && Number.isInteger(parity)
        ? {index: result.sequenceIndex, count: result.sequenceSize, parity}
        : null
  };
}
