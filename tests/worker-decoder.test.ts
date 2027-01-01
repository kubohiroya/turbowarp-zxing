import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {FromWorker, ToWorker} from '../src/worker-messages.js';

const {workers, FakeWorker} = vi.hoisted(() => {
  const workers: InstanceType<typeof FakeWorker>[] = [];
  /** Answers as the test says. */
  class FakeWorker {
    public static answer: ((message: ToWorker & {id: number}) => FromWorker | undefined) | undefined;
    public static blocked = false;
    public readonly received: ToWorker[] = [];
    public terminated = false;
    public onmessage: ((event: {data: FromWorker}) => void) | null = null;
    public onerror: ((event: {message: string}) => void) | null = null;
    public constructor() {
      if (FakeWorker.blocked) throw new Error('Workers are not allowed here.');
      workers.push(this);
    }
    public postMessage(message: ToWorker): void {
      this.received.push(message);
      if (!('id' in message)) return;
      const answer = FakeWorker.answer?.(message);
      if (answer) queueMicrotask(() => this.onmessage?.({data: answer}));
    }
    public terminate(): void {
      this.terminated = true;
    }
  }
  return {workers, FakeWorker};
});
vi.mock('../src/decode-worker?worker&inline', () => ({default: FakeWorker}));

const {WorkerDecoder} = await import('../src/worker-decoder.js');
const video = {} as HTMLVideoElement;
const read = {text: 'hello', bytes: new Uint8Array([1]), structuredAppend: null};
const close = vi.fn();

describe('reading in a worker', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('OffscreenCanvas', class {});
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({close})));
    FakeWorker.blocked = false;
    FakeWorker.answer = ({id}) => ({id, read});
    workers.length = 0;
    close.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('starts one worker ahead, gives it the WebAssembly first, and uses it for every frame', async () => {
    const decoder = new WorkerDecoder();
    decoder.prepare();
    expect(workers).toHaveLength(1);
    await expect(decoder.read(video, 4, 3)).resolves.toEqual(read);
    await expect(decoder.read(video, 4, 3)).resolves.toEqual(read);
    expect(workers).toHaveLength(1);
    expect(workers[0]!.received.map((message) => Object.keys(message)[0])).toEqual(['wasmBinary', 'id', 'id']);
  });

  it('gives each of several frames its own answer, in whatever order they come', async () => {
    FakeWorker.answer = undefined;
    const decoder = new WorkerDecoder();
    const both = Promise.all([decoder.read(video, 4, 3), decoder.read(video, 4, 3)]);
    await vi.advanceTimersByTimeAsync(0);
    workers[0]!.onmessage?.({data: {id: 2, read: null}});
    workers[0]!.onmessage?.({data: {id: 1, read}});
    await expect(both).resolves.toEqual([read, null]);
  });

  it('goes on after a passing failure, and stops trying after three in a row', async () => {
    const decoder = new WorkerDecoder();
    const fail = ({id}: {id: number}): FromWorker => ({id, error: 'no pixels'});
    for (let round = 0; round < 2; round += 1) {
      FakeWorker.answer = fail;
      await expect(decoder.read(video, 4, 3)).rejects.toThrow('no pixels');
      await expect(decoder.read(video, 4, 3)).rejects.toThrow('no pixels');
      FakeWorker.answer = ({id}) => ({id, read});
      await expect(decoder.read(video, 4, 3)).resolves.toEqual(read);
    }
    vi.mocked(createImageBitmap).mockRejectedValue(new Error('no frame yet'));
    for (let time = 0; time < 3; time += 1) {
      expect(decoder.available).toBe(true);
      await expect(decoder.read(video, 4, 3)).rejects.toThrow('no frame yet');
    }
    expect(decoder.available).toBe(false);
  });

  it('replaces a worker that fails or does not answer', async () => {
    FakeWorker.answer = undefined;
    const decoder = new WorkerDecoder();
    const failing = expect(decoder.read(video, 4, 3)).rejects.toThrow('broken');
    await vi.advanceTimersByTimeAsync(0);
    workers[0]!.onerror?.({message: 'broken'});
    await failing;
    const silent = expect(decoder.read(video, 4, 3)).rejects.toThrow('does not answer');
    await vi.advanceTimersByTimeAsync(10_000);
    await silent;
    expect(workers.map(({terminated}) => terminated)).toEqual([true, true]);
    FakeWorker.answer = ({id}) => ({id, read});
    await expect(decoder.read(video, 4, 3)).resolves.toEqual(read);
  });

  it('is not available where workers are blocked or missing', async () => {
    FakeWorker.blocked = true;
    const decoder = new WorkerDecoder();
    decoder.prepare();
    await expect(decoder.read(video, 4, 3)).rejects.toThrow('not allowed');
    await expect(decoder.read(video, 4, 3)).rejects.toThrow('not allowed');
    expect(decoder.available).toBe(false);
    expect(close).toHaveBeenCalledTimes(2);
    vi.stubGlobal('Worker', undefined);
    expect(new WorkerDecoder().available).toBe(false);
  });
});
