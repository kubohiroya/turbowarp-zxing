import DecodeWorker from './decode-worker?worker&inline';
import {wasmBinary} from './decoder';
import type {QrRead} from './decode';
import type {FromWorker, ToWorker} from './worker-messages';

/** A worker that has not answered for this long is replaced. */
const ANSWER_MS = 10_000;

/** After so many failures in a row, the worker is not tried again. */
const FAILURES_ALLOWED = 3;

interface Waiting {
  resolve(read: QrRead | null): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Takes the pixels of a frame and reads them in a worker, so that neither holds up the stage.
 *
 * A browser or a page may not allow that. The caller then reads the frame itself, and after a few
 * failures in a row every later one.
 */
export class WorkerDecoder {
  private worker: Worker | undefined;
  private failures = 0;
  private readonly supported =
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap !== 'undefined';
  private readonly waiting = new Map<number, Waiting>();
  private lastId = 0;

  public get available(): boolean {
    return this.supported && this.failures < FAILURES_ALLOWED;
  }

  /** Starts the worker ahead of the first frame, which otherwise waits for it. */
  public prepare(): void {
    if (!this.available) return;
    try {
      this.start();
    } catch (error) {
      this.replace(String(error));
    }
  }

  public async read(source: HTMLVideoElement, width: number, height: number): Promise<QrRead | null> {
    let frame: ImageBitmap;
    try {
      frame = await createImageBitmap(source, 0, 0, width, height);
    } catch (error) {
      this.failures += 1;
      throw error;
    }
    let worker: Worker;
    try {
      worker = this.start();
    } catch (error) {
      frame.close();
      this.replace(String(error));
      throw error;
    }
    const id = (this.lastId += 1);
    return new Promise<QrRead | null>((resolve, reject) => {
      const timer = setTimeout(() => this.replace('The QR decoding worker does not answer.'), ANSWER_MS);
      this.waiting.set(id, {resolve, reject, timer});
      worker.postMessage({id, frame} satisfies ToWorker, [frame]);
    });
  }

  private start(): Worker {
    if (this.worker) return this.worker;
    const worker = new DecodeWorker();
    this.worker = worker;
    worker.onmessage = ({data}: MessageEvent<FromWorker>) => this.answer(data);
    worker.onerror = (event) => {
      if (this.worker === worker) this.replace(event.message || 'The QR decoding worker failed.');
    };
    const binary = wasmBinary();
    worker.postMessage({wasmBinary: binary} satisfies ToWorker, [binary]);
    return worker;
  }

  private answer(data: FromWorker): void {
    const waiting = this.waiting.get(data.id);
    if (!waiting) return;
    this.waiting.delete(data.id);
    clearTimeout(waiting.timer);
    if ('error' in data) {
      this.failures += 1;
      waiting.reject(new Error(data.error));
      return;
    }
    this.failures = 0;
    waiting.resolve(data.read);
  }

  /** Gives up this worker and every frame it has. The next frame starts another one. */
  private replace(message: string): void {
    this.failures += 1;
    this.worker?.terminate();
    this.worker = undefined;
    for (const {reject, timer} of this.waiting.values()) {
      clearTimeout(timer);
      reject(new Error(message));
    }
    this.waiting.clear();
  }
}
