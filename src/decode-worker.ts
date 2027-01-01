import {decodeQrCode, prepareDecoder, type QrRead} from './decode';
import type {FromWorker, ToWorker} from './worker-messages';

interface WorkerScope {
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
  postMessage(message: FromWorker): void;
}
const scope = globalThis as unknown as WorkerScope;

let prepared: Promise<unknown> | undefined;
let canvas: OffscreenCanvas | undefined;

scope.onmessage = ({data}) => {
  if ('wasmBinary' in data) {
    prepared = prepareDecoder(() => data.wasmBinary);
    // Each frame tells of the failure.
    prepared.catch(() => undefined);
    return;
  }
  const {id, frame} = data;
  read(frame).then(
    (result) => scope.postMessage({id, read: result}),
    (error: unknown) => scope.postMessage({id, error: String(error)})
  );
};

async function read(frame: ImageBitmap): Promise<QrRead | null> {
  try {
    await prepared;
    const {width, height} = frame;
    canvas ??= new OffscreenCanvas(width, height);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext('2d', {willReadFrequently: true});
    if (!context) throw new Error('2D canvas context is unavailable.');
    context.drawImage(frame, 0, 0);
    return await decodeQrCode(context.getImageData(0, 0, width, height));
  } finally {
    frame.close();
  }
}
