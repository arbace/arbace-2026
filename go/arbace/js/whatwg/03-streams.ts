// The Streams standard (streams.spec.whatwg.org): ReadableStream with its default and BYOB readers, its default and byte
// controllers and the BYOB request, tee, pipeTo, pipeThrough, async iteration and ReadableStream.from; WritableStream with
// its writer and controller; TransformStream with its controller; the queuing strategies. The abstract operations keep
// the standard's names; each public object holds its internal record (its slots) in a private field.

const faults: Set<string> = new Set(host.faults || []);

type Cap = { promise: any; resolve: (v?: any) => void; reject: (e: any) => void; state: string };

function cap(): Cap {
  const c: any = newPromise();
  c.state = "pending";
  const res = c.resolve, rej = c.reject;
  c.resolve = (v?: any) => {
    if (c.state === "pending") {
      c.state = "fulfilled";
      res(v);
    }
  };
  c.reject = (e: any) => {
    if (c.state === "pending") {
      c.state = "rejected";
      rej(e);
    }
  };
  return c;
}

function capResolved(v?: any): Cap {
  const c = cap();
  c.resolve(v);
  return c;
}

function capRejected(e: any): Cap {
  const c = cap();
  c.reject(e);
  markHandled(c.promise);
  return c;
}

function iterResult(value: any, done: boolean): any {
  return { value, done };
}

// the queue with sizes (EnqueueValueWithSize and the rest)
function resetQueue(c: any) {
  c.queue = [];
  c.queueTotalSize = 0;
}

function enqueueValueWithSize(c: any, value: any, size: number) {
  if (typeof size !== "number" || !(size >= 0) || size === Infinity) {
    throw new $RangeError("The return value of a queuing strategy's size function must be a finite, non-NaN, non-negative number");
  }
  c.queue.push({ value, size });
  c.queueTotalSize += size;
}

function dequeueValue(c: any): any {
  const p = c.queue.shift();
  c.queueTotalSize -= p.size;
  if (c.queueTotalSize < 0) c.queueTotalSize = 0;
  return p.value;
}

function peekQueueValue(c: any): any {
  return c.queue[0].value;
}

function extractHighWaterMark(strategy: any, def: number): number {
  if (strategy.highWaterMark === undefined) return def;
  const h = Number(strategy.highWaterMark);
  if (Number.isNaN(h) || h < 0) {
    throw new $RangeError("Invalid highWaterMark");
  }
  return h;
}

function extractSizeAlgorithm(strategy: any): (c: any) => number {
  const size = strategy.size;
  if (size === undefined) return () => 1;
  if (typeof size !== "function") throw new $TypeError("The strategy's size is not a function");
  return (chunk: any) => $apply(size, undefined, [chunk]);
}

function convertStrategy(s: any): any {
  if (s === undefined || s === null) return {};
  if (!isObject(s)) throw new $TypeError("The strategy is not an object");
  const hwm = s.highWaterMark;
  const size = s.size;
  if (size !== undefined && typeof size !== "function") throw new $TypeError("The strategy's size is not a function");
  return { highWaterMark: hwm === undefined ? undefined : Number(hwm), size };
}

// promise-calling a method of an underlying object (undefined: a promise of undefined)
function promiseCall(f: any, self: any, args: any[]): any {
  if (f === undefined) return resolvedWith(undefined);
  try {
    return resolvedWith($apply(f, self, args));
  } catch (e) {
    return rejectedWith(e);
  }
}

function getMethod(o: any, name: string): any {
  const f = o[name];
  if (f === undefined || f === null) return undefined;
  if (typeof f !== "function") throw new $TypeError("The underlying " + name + " is not a function");
  return f;
}

function canTransfer(ab: any): boolean {
  return isArrayBuffer(ab) && !isDetached(ab);
}

function transferBuffer(ab: any): ArrayBuffer {
  return $apply($abTransfer, ab, []);
}

function cloneAsUint8Array(v: any): Uint8Array {
  return bytesCopy(v);
}

// ---------------------------------------------------------------------------------------------------------------
// ReadableStream

const rsSlot = new WeakMap<object, any>();

function rsOf(o: any): any {
  const s = rsSlot.get(o);
  if (!s) illegal("ReadableStream");
  return s;
}

function newRSRecord(obj: any): any {
  const s = { state: "readable", reader: undefined, storedError: undefined, disturbed: false, controller: undefined, obj };
  rsSlot.set(obj, s);
  return s;
}

let constructingInternal = false;

function internalNew(C: any): any {
  constructingInternal = true;
  try {
    return new C(undefined, undefined, true);
  } finally {
    constructingInternal = false;
  }
}

class ReadableStream {
  constructor(underlyingSource: any = undefined, strategy: any = undefined) {
    if (constructingInternal) {
      newRSRecord(this);
      return;
    }
    if (underlyingSource === null) underlyingSource = undefined;
    if (underlyingSource !== undefined && !isObject(underlyingSource)) {
      throw new $TypeError("Failed to construct 'ReadableStream': The provided value is not an object");
    }
    const st = convertStrategy(strategy);
    const src = underlyingSource === undefined ? {} : underlyingSource;
    const type = src.type;
    const s = newRSRecord(this);
    if (type !== undefined && toDOMString(type) === "bytes") {
      if (st.size !== undefined) throw new $RangeError("The strategy for a byte stream cannot have a size function");
      setUpReadableByteStreamControllerFromUnderlyingSource(s, src, extractHighWaterMark(st, 0));
    } else if (type !== undefined && host.bun && toDOMString(type) === "direct") {
      setUpDirectStream(s, src, extractHighWaterMark(st, directDefaultHWM), Math.max(directSinkHWM, extractHighWaterMark(st, directSinkHWM)));
    } else if (type !== undefined) {
      throw new $TypeError("Failed to construct 'ReadableStream': Invalid type is specified");
    } else {
      setUpReadableStreamDefaultControllerFromUnderlyingSource(s, src, extractHighWaterMark(st, 1), extractSizeAlgorithm(st));
    }
  }
  get locked() {
    return isReadableStreamLocked(rsOf(this));
  }
  cancel(reason: any = undefined) {
    const s = rsSlot.get(this);
    if (!s) return rejectedWith(new $TypeError("Illegal invocation: not a ReadableStream"));
    if (isReadableStreamLocked(s)) {
      // the Bun host's is Bun's own (JSReadableStream.cpp: ERR_INVALID_STATE; JS11.4 D2)
      if (!host.bun) return rejectedWith(new $TypeError("Cannot cancel a stream that already has a reader"));
      const e: any = new $TypeError("Invalid state: ReadableStream is locked");
      e.code = "ERR_INVALID_STATE";
      return rejectedWith(e);
    }
    return readableStreamCancel(s, reason);
  }
  getReader(options: any = undefined) {
    const s = rsOf(this);
    if (options !== undefined && options !== null && !isObject(options)) throw new $TypeError("The options are not an object");
    const mode = options ? options.mode : undefined;
    if (mode === undefined) return acquireReadableStreamDefaultReader(s).obj;
    if (toDOMString(mode) !== "byob") throw new $TypeError("Failed to execute 'getReader' on 'ReadableStream': Invalid mode is specified");
    return acquireReadableStreamBYOBReader(s).obj;
  }
  pipeThrough(transform: any, options: any = undefined) {
    const s = rsOf(this);
    if (!isObject(transform)) throw new $TypeError("The transform is not an object");
    const readable = transform.readable;
    if (!rsSlot.has(readable)) throw new $TypeError("The transform's readable is not a ReadableStream");
    const writable = transform.writable;
    if (!wsSlot.has(writable)) throw new $TypeError("The transform's writable is not a WritableStream");
    const o = pipeOptions(options);
    if (isReadableStreamLocked(s)) throw new $TypeError("Cannot pipe a locked ReadableStream");
    if (isWritableStreamLocked(wsSlot.get(writable))) throw new $TypeError("Cannot pipe to a locked WritableStream");
    const p = readableStreamPipeTo(s, wsSlot.get(writable), o.preventClose, o.preventAbort, o.preventCancel, o.signal);
    markHandled(p);
    return readable;
  }
  pipeTo(destination: any, options: any = undefined) {
    const s = rsSlot.get(this);
    if (!s) return rejectedWith(new $TypeError("Illegal invocation: not a ReadableStream"));
    if (!wsSlot.has(destination)) return rejectedWith(new $TypeError("Failed to execute 'pipeTo' on 'ReadableStream': parameter 1 is not of type 'WritableStream'."));
    let o: any;
    try {
      o = pipeOptions(options);
    } catch (e) {
      return rejectedWith(e);
    }
    if (isReadableStreamLocked(s)) return rejectedWith(new $TypeError("Cannot pipe a locked ReadableStream"));
    const d = wsSlot.get(destination);
    if (isWritableStreamLocked(d)) return rejectedWith(new $TypeError("Cannot pipe to a locked WritableStream"));
    return readableStreamPipeTo(s, d, o.preventClose, o.preventAbort, o.preventCancel, o.signal);
  }
  tee() {
    // the Bun host's brand check is Bun's own (JSReadableStream.cpp: ERR_INVALID_THIS; JS11.4 D2)
    if (host.bun && !rsSlot.has(this)) {
      const e: any = new $TypeError("Value of \"this\" must be of type ReadableStream");
      e.code = "ERR_INVALID_THIS";
      throw e;
    }
    const s = rsOf(this);
    const [a, b] = readableStreamTee(s, false);
    return [a.obj, b.obj];
  }
  values(options: any = undefined) {
    const s = rsOf(this);
    const preventCancel = !!(isObject(options) && options.preventCancel);
    return newAsyncIterator(s, preventCancel);
  }
  static from(asyncIterable: any) {
    return readableStreamFromIterable(asyncIterable).obj;
  }
}
$defineProperty(ReadableStream.prototype, $Symbol.asyncIterator, { value: ReadableStream.prototype.values, writable: true, configurable: true });
idlEnumerable(ReadableStream);
setToStringTag(ReadableStream, "ReadableStream");

function pipeOptions(options: any): any {
  if (options !== undefined && options !== null && !isObject(options)) throw new $TypeError("The options are not an object");
  const o = options || {};
  const signal = o.signal;
  if (signal !== undefined && !isAbortSignal(signal)) {
    throw new $TypeError("Failed to execute 'pipeTo' on 'ReadableStream': Failed to read the 'signal' property from 'StreamPipeOptions': Failed to convert value to 'AbortSignal'.");
  }
  return { preventClose: !!o.preventClose, preventAbort: !!o.preventAbort, preventCancel: !!o.preventCancel, signal };
}

function isReadableStreamLocked(s: any): boolean {
  return s.reader !== undefined;
}

function createReadableStream(start: any, pull: any, cancel: any, hwm = 1, size: any = () => 1): any {
  const obj = internalNew(ReadableStream);
  const s = rsOf(obj);
  const c = newDefaultControllerRecord();
  setUpReadableStreamDefaultController(s, c, start, pull, cancel, hwm, size);
  return s;
}

function createReadableByteStream(start: any, pull: any, cancel: any): any {
  const obj = internalNew(ReadableStream);
  const s = rsOf(obj);
  const c = newByteControllerRecord();
  setUpReadableByteStreamController(s, c, start, pull, cancel, 0, undefined);
  return s;
}

function readableStreamCancel(s: any, reason: any): any {
  s.disturbed = true;
  if (s.state === "closed") return resolvedWith(undefined);
  if (s.state === "errored") return rejectedWith(s.storedError);
  readableStreamClose(s);
  const r = s.reader;
  if (r !== undefined && r.kind === "byob") {
    const reqs = r.readIntoRequests;
    r.readIntoRequests = [];
    for (const q of reqs) q.close(undefined);
  }
  const p = s.controller.cancelSteps(reason);
  return then(p, () => undefined);
}

// watchers (the Bun host's node:stream finished(), JS10.16): callbacks told when the stream closes (no argument) or errors
// (its error), on a microtask
function settleWatchers(s: any) {
  const ws = s.watchers;
  s.watchers = undefined;
  for (const w of ws) queueTask(() => (s.state === "errored" ? w(s.storedError) : w()));
}

function readableStreamClose(s: any) {
  s.state = "closed";
  if (s.watchers !== undefined) settleWatchers(s);
  const r = s.reader;
  if (r === undefined) return;
  r.closed.resolve(undefined);
  if (r.kind === "default") {
    const reqs = r.readRequests;
    r.readRequests = [];
    for (const q of reqs) q.close();
  }
}

function readableStreamError(s: any, e: any) {
  s.state = "errored";
  s.storedError = e;
  if (s.watchers !== undefined) settleWatchers(s);
  const r = s.reader;
  if (r === undefined) return;
  r.closed.reject(e);
  markHandled(r.closed.promise);
  if (r.kind === "default") {
    readableStreamDefaultReaderErrorReadRequests(r, e);
  } else {
    readableStreamBYOBReaderErrorReadIntoRequests(r, e);
  }
}

function readableStreamAddReadRequest(s: any, req: any) {
  s.reader.readRequests.push(req);
}

function readableStreamAddReadIntoRequest(s: any, req: any) {
  s.reader.readIntoRequests.push(req);
}

function readableStreamFulfillReadRequest(s: any, chunk: any, done: boolean) {
  const req = s.reader.readRequests.shift();
  if (done) req.close();
  else req.chunk(chunk);
}

function readableStreamFulfillReadIntoRequest(s: any, chunk: any, done: boolean) {
  const req = s.reader.readIntoRequests.shift();
  if (done) req.close(chunk);
  else req.chunk(chunk);
}

function readableStreamGetNumReadRequests(s: any): number {
  return s.reader.readRequests.length;
}

function readableStreamGetNumReadIntoRequests(s: any): number {
  return s.reader.readIntoRequests.length;
}

function readableStreamHasDefaultReader(s: any): boolean {
  return s.reader !== undefined && s.reader.kind === "default";
}

function readableStreamHasBYOBReader(s: any): boolean {
  return s.reader !== undefined && s.reader.kind === "byob";
}

// ---------------------------------------------------------------------------------------------------------------
// The readers

const readerSlot = new WeakMap<object, any>();

function readerOf(o: any, kind: string): any {
  const r = readerSlot.get(o);
  if (!r || r.kind !== kind) illegal(kind === "default" ? "ReadableStreamDefaultReader" : "ReadableStreamBYOBReader");
  return r;
}

function readableStreamReaderGenericInitialize(r: any, s: any) {
  r.stream = s;
  s.reader = r;
  if (s.state === "readable") {
    r.closed = cap();
  } else if (s.state === "closed") {
    r.closed = capResolved(undefined);
  } else {
    r.closed = capRejected(s.storedError);
  }
}

function readableStreamReaderGenericCancel(r: any, reason: any): any {
  return readableStreamCancel(r.stream, reason);
}

function readableStreamReaderGenericRelease(r: any) {
  const s = r.stream;
  const e = new $TypeError("Reader was released");
  if (s.state === "readable") {
    r.closed.reject(e);
  } else {
    r.closed = capRejected(e);
  }
  markHandled(r.closed.promise);
  s.controller.releaseSteps();
  s.reader = undefined;
  r.stream = undefined;
}

class ReadableStreamDefaultReader {
  constructor(stream: any) {
    const s = rsSlot.get(stream);
    if (!s) throw new $TypeError("Failed to construct 'ReadableStreamDefaultReader': parameter 1 is not of type 'ReadableStream'.");
    setUpReadableStreamDefaultReader(this, s);
  }
  get closed() {
    return readerOf(this, "default").closed.promise;
  }
  cancel(reason: any = undefined) {
    const r = readerSlot.get(this);
    if (!r || r.kind !== "default") return rejectedWith(new $TypeError("Illegal invocation"));
    if (r.stream === undefined) return rejectedWith(new $TypeError("The reader is released"));
    return readableStreamReaderGenericCancel(r, reason);
  }
  read() {
    const r = readerSlot.get(this);
    if (!r || r.kind !== "default") return rejectedWith(new $TypeError("Illegal invocation"));
    if (r.stream === undefined) return rejectedWith(new $TypeError("The reader is released"));
    const c = cap();
    readableStreamDefaultReaderRead(r, {
      chunk: (v: any) => c.resolve(iterResult(v, false)),
      close: () => c.resolve(iterResult(undefined, true)),
      error: (e: any) => c.reject(e),
    });
    return c.promise;
  }
  releaseLock() {
    const r = readerOf(this, "default");
    if (r.stream === undefined) return;
    readableStreamDefaultReaderRelease(r);
  }
}
idlEnumerable(ReadableStreamDefaultReader);
setToStringTag(ReadableStreamDefaultReader, "ReadableStreamDefaultReader");

function setUpReadableStreamDefaultReader(obj: any, s: any): any {
  if (isReadableStreamLocked(s)) throw lockedReaderError("ReadableStreamDefaultReader");
  const r = { kind: "default", stream: undefined, closed: undefined as any, readRequests: [] as any[], obj };
  readerSlot.set(obj, r);
  readableStreamReaderGenericInitialize(r, s);
  return r;
}

function acquireReadableStreamDefaultReader(s: any): any {
  const obj = Object.create(ReadableStreamDefaultReader.prototype);
  return setUpReadableStreamDefaultReader(obj, s);
}

function readableStreamDefaultReaderRead(r: any, req: any) {
  const s = r.stream;
  s.disturbed = true;
  if (s.state === "closed") req.close();
  else if (s.state === "errored") req.error(s.storedError);
  else s.controller.pullSteps(req);
}

function readableStreamDefaultReaderRelease(r: any) {
  readableStreamReaderGenericRelease(r);
  readableStreamDefaultReaderErrorReadRequests(r, new $TypeError("Reader was released"));
}

function readableStreamDefaultReaderErrorReadRequests(r: any, e: any) {
  const reqs = r.readRequests;
  r.readRequests = [];
  for (const q of reqs) q.error(e);
}

class ReadableStreamBYOBReader {
  constructor(stream: any) {
    const s = rsSlot.get(stream);
    if (!s) throw new $TypeError("Failed to construct 'ReadableStreamBYOBReader': parameter 1 is not of type 'ReadableStream'.");
    setUpReadableStreamBYOBReader(this, s);
  }
  get closed() {
    return readerOf(this, "byob").closed.promise;
  }
  cancel(reason: any = undefined) {
    const r = readerSlot.get(this);
    if (!r || r.kind !== "byob") return rejectedWith(new $TypeError("Illegal invocation"));
    if (r.stream === undefined) return rejectedWith(new $TypeError("The reader is released"));
    return readableStreamReaderGenericCancel(r, reason);
  }
  read(view: any = undefined, options: any = undefined) {
    const r = readerSlot.get(this);
    if (!r || r.kind !== "byob") return rejectedWith(new $TypeError("Illegal invocation"));
    if (!$isView(view)) return rejectedWith(new $TypeError("Failed to execute 'read' on 'ReadableStreamBYOBReader': parameter 1 is not of type 'ArrayBufferView'."));
    if (viewByteLength(view) === 0) return rejectedWith(new $TypeError("The view's byte length is 0"));
    const buf = viewBuffer(view);
    if ($apply($abByteLength, buf, []) === 0) return rejectedWith(new $TypeError("The view's buffer's byte length is 0"));
    if (isDetached(buf)) return rejectedWith(new $TypeError("The view's buffer is detached"));
    let min = 1;
    if (isObject(options) && options.min !== undefined) {
      min = Number(options.min);
      if (!Number.isFinite(min) || min < 0) return rejectedWith(new $TypeError("Invalid min"));
      min = Math.trunc(min);
    }
    if (min === 0) return rejectedWith(new $TypeError("The min is 0"));
    if (isTypedArray(view)) {
      if (min > $apply($taLength, view, [])) return rejectedWith(new $RangeError("The min exceeds the view's length"));
    } else if (min > viewByteLength(view)) {
      return rejectedWith(new $RangeError("The min exceeds the view's byte length"));
    }
    if (r.stream === undefined) return rejectedWith(new $TypeError("The reader is released"));
    const c = cap();
    readableStreamBYOBReaderRead(r, view, min, {
      chunk: (v: any) => c.resolve(iterResult(v, false)),
      close: (v: any) => c.resolve(iterResult(v, true)),
      error: (e: any) => c.reject(e),
    });
    return c.promise;
  }
  releaseLock() {
    const r = readerOf(this, "byob");
    if (r.stream === undefined) return;
    readableStreamReaderGenericRelease(r);
    readableStreamBYOBReaderErrorReadIntoRequests(r, new $TypeError("Reader was released"));
  }
}
idlEnumerable(ReadableStreamBYOBReader);
setToStringTag(ReadableStreamBYOBReader, "ReadableStreamBYOBReader");

function setUpReadableStreamBYOBReader(obj: any, s: any): any {
  if (isReadableStreamLocked(s)) throw lockedReaderError("ReadableStreamBYOBReader");
  if (s.controller.kind !== "byte") throw new $TypeError("Cannot construct a ReadableStreamBYOBReader for a stream not constructed with a byte source");
  const r = { kind: "byob", stream: undefined, closed: undefined as any, readIntoRequests: [] as any[], obj };
  readerSlot.set(obj, r);
  readableStreamReaderGenericInitialize(r, s);
  return r;
}

function acquireReadableStreamBYOBReader(s: any): any {
  const obj = Object.create(ReadableStreamBYOBReader.prototype);
  return setUpReadableStreamBYOBReader(obj, s);
}

function readableStreamBYOBReaderRead(r: any, view: any, min: number, req: any) {
  const s = r.stream;
  s.disturbed = true;
  if (s.state === "errored") req.error(s.storedError);
  else readableByteStreamControllerPullInto(s.controller, view, min, req);
}

function readableStreamBYOBReaderErrorReadIntoRequests(r: any, e: any) {
  const reqs = r.readIntoRequests;
  r.readIntoRequests = [];
  for (const q of reqs) q.error(e);
}

// ---------------------------------------------------------------------------------------------------------------
// ReadableStreamDefaultController

const controllerSlot = new WeakMap<object, any>();

function controllerOf(o: any, kind: string, name: string): any {
  const c = controllerSlot.get(o);
  if (!c || c.kind !== kind) illegal(name);
  return c;
}

// controllerClosedError: close() or enqueue() on a default controller that can do neither: the standard's TypeError, worded as
// lockedReaderError: a reader of a locked stream refused; the Bun host's is Bun's own (ReadableStreamOperations.cpp's
// setUpReadableStreamDefaultReader: ERR_INVALID_STATE, "Invalid state: ReadableStream is locked"; JS11.4 F1)
function lockedReaderError(kind: string): any {
  if (!host.bun) return new $TypeError(kind + " constructor can only accept readable streams that are not yet locked to a reader");
  const e: any = new $TypeError("Invalid state: ReadableStream is locked");
  e.code = "ERR_INVALID_STATE";
  return e;
}

// Bun words it on the Bun host (JS11.4s: ERR_INVALID_STATE, "Invalid state: Controller is already closed";
// serve-async-stream-client-abort.test.ts's late close; the deliberate fault controller-closed-standard: the standard's words)
function controllerClosedError(what: string): any {
  if (!host.bun || faults.has("controller-closed-standard")) return new $TypeError("The stream is not in a state that permits " + what);
  const e: any = new $TypeError("Invalid state: Controller is already closed");
  e.code = "ERR_INVALID_STATE";
  return e;
}

class ReadableStreamDefaultController {
  constructor() {
    throw new $TypeError("Illegal constructor");
  }
  get desiredSize() {
    return readableStreamDefaultControllerGetDesiredSize(controllerOf(this, "default", "ReadableStreamDefaultController"));
  }
  close() {
    const c = controllerOf(this, "default", "ReadableStreamDefaultController");
    if (!readableStreamDefaultControllerCanCloseOrEnqueue(c)) throw controllerClosedError("close");
    readableStreamDefaultControllerClose(c);
  }
  enqueue(chunk: any = undefined) {
    const c = controllerOf(this, "default", "ReadableStreamDefaultController");
    if (!readableStreamDefaultControllerCanCloseOrEnqueue(c)) throw controllerClosedError("enqueue");
    readableStreamDefaultControllerEnqueue(c, chunk);
  }
  error(e: any = undefined) {
    readableStreamDefaultControllerError(controllerOf(this, "default", "ReadableStreamDefaultController"), e);
  }
}
idlEnumerable(ReadableStreamDefaultController);
setToStringTag(ReadableStreamDefaultController, "ReadableStreamDefaultController");

function newDefaultControllerRecord(): any {
  const obj = Object.create(ReadableStreamDefaultController.prototype);
  const c: any = { kind: "default", obj };
  controllerSlot.set(obj, c);
  c.cancelSteps = (reason: any) => {
    resetQueue(c);
    const r = c.cancelAlgorithm(reason);
    readableStreamDefaultControllerClearAlgorithms(c);
    return r;
  };
  c.pullSteps = (req: any) => {
    const s = c.stream;
    if (c.queue.length > 0) {
      const chunk = dequeueValue(c);
      if (c.closeRequested && c.queue.length === 0) {
        readableStreamDefaultControllerClearAlgorithms(c);
        readableStreamClose(s);
      } else {
        readableStreamDefaultControllerCallPullIfNeeded(c);
      }
      req.chunk(chunk);
    } else {
      readableStreamAddReadRequest(s, req);
      readableStreamDefaultControllerCallPullIfNeeded(c);
    }
  };
  c.releaseSteps = () => {};
  return c;
}

function readableStreamDefaultControllerCallPullIfNeeded(c: any) {
  if (!readableStreamDefaultControllerShouldCallPull(c)) return;
  if (c.pulling) {
    c.pullAgain = true;
    return;
  }
  c.pulling = true;
  upon(c.pullAlgorithm(), () => {
    c.pulling = false;
    if (c.pullAgain) {
      c.pullAgain = false;
      readableStreamDefaultControllerCallPullIfNeeded(c);
    }
  }, (e: any) => readableStreamDefaultControllerError(c, e));
}

function readableStreamDefaultControllerShouldCallPull(c: any): boolean {
  const s = c.stream;
  if (!readableStreamDefaultControllerCanCloseOrEnqueue(c)) return false;
  if (!c.started && !faults.has("pull-before-start")) return false;
  if (isReadableStreamLocked(s) && readableStreamGetNumReadRequests(s) > 0) return true;
  return readableStreamDefaultControllerGetDesiredSize(c) > 0;
}

function readableStreamDefaultControllerClearAlgorithms(c: any) {
  c.pullAlgorithm = undefined;
  c.cancelAlgorithm = undefined;
  c.strategySizeAlgorithm = undefined;
}

function readableStreamDefaultControllerClose(c: any) {
  if (!readableStreamDefaultControllerCanCloseOrEnqueue(c)) return;
  c.closeRequested = true;
  if (c.queue.length === 0) {
    readableStreamDefaultControllerClearAlgorithms(c);
    readableStreamClose(c.stream);
  }
}

function readableStreamDefaultControllerEnqueue(c: any, chunk: any) {
  if (!readableStreamDefaultControllerCanCloseOrEnqueue(c)) return;
  const s = c.stream;
  if (isReadableStreamLocked(s) && readableStreamGetNumReadRequests(s) > 0) {
    readableStreamFulfillReadRequest(s, chunk, false);
  } else {
    let size: number;
    try {
      size = c.strategySizeAlgorithm(chunk);
    } catch (e) {
      readableStreamDefaultControllerError(c, e);
      throw e;
    }
    try {
      enqueueValueWithSize(c, chunk, size);
    } catch (e) {
      readableStreamDefaultControllerError(c, e);
      throw e;
    }
  }
  readableStreamDefaultControllerCallPullIfNeeded(c);
}

function readableStreamDefaultControllerError(c: any, e: any) {
  const s = c.stream;
  if (s.state !== "readable") return;
  resetQueue(c);
  readableStreamDefaultControllerClearAlgorithms(c);
  readableStreamError(s, e);
}

function readableStreamDefaultControllerGetDesiredSize(c: any): number | null {
  const st = c.stream.state;
  if (st === "errored") return null;
  if (st === "closed") return 0;
  return c.strategyHWM - c.queueTotalSize;
}

function readableStreamDefaultControllerHasBackpressure(c: any): boolean {
  return !readableStreamDefaultControllerShouldCallPull(c);
}

function readableStreamDefaultControllerCanCloseOrEnqueue(c: any): boolean {
  return !c.closeRequested && c.stream.state === "readable";
}

function setUpReadableStreamDefaultController(s: any, c: any, start: any, pull: any, cancel: any, hwm: number, size: any) {
  c.stream = s;
  resetQueue(c);
  c.started = c.closeRequested = c.pullAgain = c.pulling = false;
  c.strategySizeAlgorithm = size;
  c.strategyHWM = hwm;
  c.pullAlgorithm = pull;
  c.cancelAlgorithm = cancel;
  s.controller = c;
  const startResult = start();
  upon(resolvedWith(startResult), () => {
    c.started = true;
    readableStreamDefaultControllerCallPullIfNeeded(c);
  }, (e: any) => readableStreamDefaultControllerError(c, e));
  if (faults.has("pull-before-start")) readableStreamDefaultControllerCallPullIfNeeded(c);
}

function setUpReadableStreamDefaultControllerFromUnderlyingSource(s: any, src: any, hwm: number, size: any) {
  const c = newDefaultControllerRecord();
  const start = getMethod(src, "start");
  const pull = getMethod(src, "pull");
  const cancel = getMethod(src, "cancel");
  setUpReadableStreamDefaultController(s, c,
    () => (start ? $apply(start, src, [c.obj]) : undefined),
    () => promiseCall(pull, src, [c.obj]),
    (r: any) => promiseCall(cancel, src, [r]), hwm, size);
}

// ---------------------------------------------------------------------------------------------------------------
// Bun's direct ReadableStream (the Bun host's alone, host.bun; Bun's docs/runtime/streams.mdx, "Direct ReadableStream"): the
// source's pull gets a controller that writes (write, flush, end, close) instead of enqueuing; what it writes (a string UTF-8
// encoded) reaches a reader as Uint8Arrays. Read through a reader, pull is a demand signal: called again for a later read, never
// while a previous call's promise is pending, nor before a write or the end answers the read it was called for. A destination
// that takes the whole body (directWhole: Bun.serve's response, fetch's request body, a body's text(), bytes() and the like)
// calls it once: the stream stays open while the promise it returns is pending and ends when it resolves, as if pull had called
// close last; a pull that returns no promise keeps the stream open until something calls close.

const directSlot = new WeakMap<object, any>();

// JS11.4d, the backpressure of a reader (Bun's docs/runtime/streams.mdx, "Direct ReadableStream", and its tests' contract): the
// bytes written that no read has taken are held, at most a high water mark (the strategy's, in bytes, 64 KiB by default) before
// write() parks: once they reach it, write() returns a promise (the same for every write until a read takes them, and flush(true)
// returns it too) that resolves with the bytes written since it armed when a read drains them, or with false when the stream is
// canceled. A read takes everything held as one chunk: at once when it finds bytes held, else at the end of the tick of the
// writes (or at flush()). The end queues what is held behind it. A destination taking the whole body never parks a write.
// Read through a reader, the source's pull runs at the read (the stream starts at once), and again for a later read only once
// it settled and a delivery answered the read it was called for. The source's methods are read once, at construction; cancel
// after the end (the source saw close) does not reach the source's cancel. write() refuses null and undefined
// (ERR_STREAM_NULL_VALUES) and what is neither a string nor a buffer source (ERR_INVALID_ARG_TYPE), as a native sink does.
const directDefaultHWM = 64 * 1024;
// JS11.4 last-S, a host's native sink ($directSink with an out: Bun.serve's response, HTTPResponseSink): its writes go to the
// transport as Bun's sink sends them. A write of at least the sink's high water mark (the strategy's, at least 256 bytes: Bun's
// BunStreamSource.cpp hands the sink at least 64, its HTTPServerWritable start at least 256) goes to
// the transport at once, a smaller one is held until flush() or the end of its tick (the auto-flush); the transport's
// backpressure (out.write false) parks write() and flush(true) on a promise until it drains (out.drain), what is written
// meanwhile held behind. The end hands what is held to out.end: the whole body when nothing went before it (Bun's tryEnd: a
// Content-Length), and end() returns a promise when the transport has not taken it all (it resolves when it has).
const directSinkHWM = 256;

function directChunkError(chunk: any): any {
  let e: any;
  if (chunk === null || chunk === undefined) {
    e = new $TypeError("May not write null values to stream");
    e.code = "ERR_STREAM_NULL_VALUES";
  } else {
    e = new $TypeError("The \"chunk\" argument must be of type string or an instance of Buffer, TypedArray, or DataView. Received " +
      (typeof chunk === "object" ? "an instance of " + ((chunk.constructor && chunk.constructor.name) || "Object") : "type " + typeof chunk + " (" + $String(chunk) + ")"));
    e.code = "ERR_INVALID_ARG_TYPE";
  }
  return e;
}

function setUpDirectStream(s: any, src: any, hwm: number, sinkHwm: number) {
  // the source and its methods are held by the record alone (the closures below read them there), let go once the stream is
  // terminal (JS11.4s: a canceled or ended direct stream that stays reachable keeps its source no longer, as Bun's releases its
  // WriteBarriers once terminal; readable-stream-terminal-barrier-release.test.ts)
  const d: any = {
    src, pull: getMethod(src, "pull"), cancelM: getMethod(src, "cancel"), closeM: getMethod(src, "close"), mode: "", ended: false,
    writes: 0, wake: null, c: null, pending: [] as Uint8Array[], pendingBytes: 0, scheduled: false, hwm: hwm, park: null, parkBytes: 0,
    pullBusy: false, answered: true, inPull: false, out: null, sinkHwm: sinkHwm, pullP: null, endP: undefined,
  };
  src = undefined;
  // the deliberate fault direct-keeps-source: never let go
  const release = () => {
    if (faults.has("direct-keeps-source")) return;
    d.src = d.pull = d.cancelM = d.closeM = undefined;
  };
  const wakeUp = () => {
    if (d.wake !== null) {
      const w = d.wake;
      d.wake = null;
      w.resolve();
    }
  };
  const unpark = (v: any) => {
    if (d.park !== null) {
      const p = d.park;
      d.park = null;
      p.resolve(v);
    }
  };
  // what is held, as one chunk into the controller's queue (to a waiting read, or behind the end)
  const enqueueHeld = () => {
    const parts = d.pending;
    d.pending = [];
    d.pendingBytes = 0;
    if (readableStreamDefaultControllerCanCloseOrEnqueue(d.c)) readableStreamDefaultControllerEnqueue(d.c, parts.length === 1 ? parts[0] : concatBytes(parts));
  };
  // a delivery: what is held to a waiting read (to the queue at once for a destination taking the whole body)
  const flushPending = () => {
    d.scheduled = false;
    if (d.out !== null) {
      deliver();
      return;
    }
    if (d.pending.length === 0) return;
    if (d.mode !== "whole" && readableStreamGetNumReadRequests(s) === 0) return;
    enqueueHeld();
    d.answered = true;
    unpark(d.parkBytes);
    wakeUp();
  };
  // the sink's delivery: what is held to the transport, unless it is parked (then it waits for the drain)
  const deliver = () => {
    if (d.park !== null || d.pending.length === 0 || d.detached) return;
    const parts = d.pending;
    d.pending = [];
    d.pendingBytes = 0;
    if (d.out.write(parts.length === 1 ? parts[0] : concatBytes(parts)) === false) {
      d.park = cap();
      d.parkBytes = 0;
      d.out.drain(() => {
        const p = d.park;
        d.park = null;
        if (!d.ended) deliver();
        if (p !== null) p.resolve(d.detached ? false : d.parkBytes);
      });
    }
  };
  const finish = (failed: boolean, e: any) => {
    if (d.ended) return;
    d.ended = true;
    // a host's sink the source ended (end(), close(), its pull settled) is closed: a later write throws (Bun's sinks); Bun.write's
    // FileSink is released when the pump fails too (JS11.4 QA: bun-write.test.ts's "survives a GC after a direct stream ... fails")
    if (!failed || d.sink === "FileSink") d.closed = true;
    release();
    if (d.out !== null) {
      // the sink's end: what is held to the transport behind what it holds, then the response's end
      if (!failed && !d.detached) {
        const parts = d.pending;
        d.pending = [];
        d.pendingBytes = 0;
        const all = d.out.end(parts.length === 0 ? null : parts.length === 1 ? parts[0] : concatBytes(parts));
        const p = d.park;
        d.park = null;
        if (all === false || p !== null) {
          const ended = cap();
          d.endP = ended.promise;
          d.out.drain(() => {
            if (p !== null) p.resolve(d.parkBytes);
            ended.resolve(undefined);
          }, true);
        }
      }
      d.pending = [];
      d.pendingBytes = 0;
      unpark(false);
      if (readableStreamDefaultControllerCanCloseOrEnqueue(d.c)) {
        if (failed) readableStreamDefaultControllerError(d.c, e);
        else readableStreamDefaultControllerClose(d.c);
      }
      wakeUp();
      return;
    }
    if (!failed && d.pending.length > 0) enqueueHeld();
    d.pending = [];
    d.pendingBytes = 0;
    unpark(failed ? false : d.parkBytes);
    if (readableStreamDefaultControllerCanCloseOrEnqueue(d.c)) {
      if (failed) readableStreamDefaultControllerError(d.c, e);
      else readableStreamDefaultControllerClose(d.c);
    }
    wakeUp();
  };
  d.finish = finish;
  // the source's close() hook (Bun's), run when the controller closes; what it throws errors the stream and leaves close()
  let hooked = false;
  const closeHook = () => {
    if (hooked || d.ended) return;
    hooked = true;
    if (d.closeM === undefined) return;
    try {
      $apply(d.closeM, d.src, []);
    } catch (e) {
      // inside pull it fails the pull (the stream errors); outside, the stream still closes and the closer gets it
      if (d.inPull) finish(true, e);
      else finish(false, undefined);
      throw e;
    }
  };
  // the pull() of a stream taken whole settled: the end as if pull() had called close() last (Bun's docs/runtime/streams.mdx),
  // the source's close() hook run, and what it throws an error of the pull
  d.settled = () => {
    d.inPull = true;
    try {
      closeHook();
    } catch {
      return; // the hook's error failed the stream
    } finally {
      d.inPull = false;
    }
    finish(false, undefined);
  };
  const ctl = {
    write(this: any, chunk: any) {
      // a host's native sink (directSink's: Bun's HTTPResponseSink) checks its receiver, and refuses a write once it closed
      if (d.sink !== undefined) {
        if (this !== ctl) throw new $TypeError("Expected " + d.sink);
        if (d.closed) throw new $TypeError("This " + d.sink + " has already been closed. A \"direct\" ReadableStream terminates its underlying socket once `async pull()` returns.");
      }
      let u: Uint8Array;
      if (typeof chunk === "string") u = utf8Encode(chunk);
      else if (isBufferSource(chunk)) u = bytesCopy(chunk);
      else throw directChunkError(chunk);
      if (d.ended || d.detached || !readableStreamDefaultControllerCanCloseOrEnqueue(d.c)) return 0;
      d.writes++;
      if (d.out !== null) {
        if (u.length > 0) {
          d.pending.push(u);
          d.pendingBytes += u.length;
        }
        if (d.park !== null) {
          d.parkBytes += u.length;
          return d.park.promise;
        }
        if (d.pendingBytes > 0 && d.pendingBytes >= d.sinkHwm) {
          deliver();
          if (d.park !== null) {
            d.parkBytes = u.length;
            return d.park.promise;
          }
        } else if (u.length > 0 && !d.scheduled) {
          // the auto-flush, once the tick's microtasks ran (Bun's deferred task): the host's next check-phase task, ahead of
          // a setImmediate the source queues later
          d.scheduled = true;
          const si = (host.global as any).setImmediate;
          if (typeof si === "function") si(flushPending);
          else queueMacrotask(flushPending);
        }
        return u.length;
      }
      if (u.length > 0) {
        d.pending.push(u);
        d.pendingBytes += u.length;
        if (faults.has("direct-per-write")) flushPending();
        if (!d.scheduled) {
          d.scheduled = true;
          queueTask(flushPending);
        }
      }
      if (d.mode === "whole" || faults.has("direct-no-park")) return u.length;
      if (d.park !== null) {
        d.parkBytes += u.length;
        return d.park.promise;
      }
      if (d.pendingBytes > 0 && d.pendingBytes >= d.hwm) {
        d.park = cap();
        d.parkBytes = u.length;
        return d.park.promise;
      }
      return u.length;
    },
    flush(wait: any = undefined) {
      // Bun.write's FileSink refuses a flush once it closed, as its write (JS11.4 QA)
      if (d.sink === "FileSink" && d.closed) throw new $TypeError("This " + d.sink + " has already been closed. A \"direct\" ReadableStream terminates its underlying socket once `async pull()` returns.");
      if (d.ended) return undefined;
      if (d.out !== null) {
        deliver();
        if (wait === true) return d.park !== null ? d.park.promise : undefined;
        return 0;
      }
      flushPending();
      if (wait === true) return d.park !== null ? d.park.promise : undefined;
      return 0;
    },
    error(e: any = undefined) {
      if (d.ended) return undefined;
      finish(true, e);
      return undefined;
    },
    end() {
      closeHook();
      finish(false, undefined);
      // a sink's end that the transport has not taken all of yet: its drain (Bun's tryEnd parked)
      const p = d.endP;
      d.endP = undefined;
      return p;
    },
    // close(error): a falsy error is the clean close (Bun's controller close); the deliberate fault direct-close-falsy-errors:
    // any argument but undefined fails the stream
    close(error: any = undefined) {
      closeHook();
      finish(faults.has("direct-close-falsy-errors") ? arguments.length > 0 && error !== undefined : !!error, error);
    },
    get desiredSize() {
      if (d.ended) return 0;
      if (d.mode === "whole") return readableStreamDefaultControllerGetDesiredSize(d.c);
      return d.hwm - d.pendingBytes;
    },
  };
  d.ctl = ctl;
  const waitWake = () => {
    if (d.ended) return resolvedWith(undefined);
    if (d.wake === null) d.wake = cap();
    return d.wake.promise;
  };
  // the source's pull, called for a read; called again when it settles if a delivery answered its read and another waits
  const callSource = () => {
    d.pullBusy = true;
    d.answered = false;
    let p: any;
    d.inPull = true;
    try {
      p = promiseCall(d.pull, d.src, [ctl]);
    } finally {
      d.inPull = false;
    }
    upon(p, () => {
      d.pullBusy = false;
      flushPending();
      if (!d.ended && d.answered && d.pending.length === 0 && readableStreamGetNumReadRequests(s) > 0) callSource();
    }, (e: any) => {
      d.pullBusy = false;
      finish(true, e);
    });
  };
  const c = newDefaultControllerRecord();
  d.c = c;
  directSlot.set(s, d);
  setUpReadableStreamDefaultController(s, c, () => undefined,
    () => {
      if (d.ended) return resolvedWith(undefined);
      if (d.mode === "whole") return waitWake();
      d.mode = "reader";
      if (d.pending.length > 0) {
        flushPending();
        return resolvedWith(undefined);
      }
      if (d.pullBusy || !d.answered || d.pull === undefined) return waitWake();
      callSource();
      return d.ended || d.answered ? resolvedWith(undefined) : waitWake();
    },
    (r: any) => {
      const sawEnd = d.ended;
      d.ended = true;
      d.pending = [];
      d.pendingBytes = 0;
      unpark(false);
      wakeUp();
      const cancelM = d.cancelM, src = d.src;
      release();
      if (sawEnd) return resolvedWith(undefined);
      return promiseCall(cancelM, src, [r]);
    }, 0, () => 1);
  // nothing to start: a read calls pull at once
  c.started = true;
}

// $directSink (the Bun host's seam, JS11.4 D2): a direct stream taken whole by a host's native sink named NAME (Bun.serve's
// response, "HTTPResponseSink"): its controller then is that sink, which refuses a write after the source ended it. It
// returns the sink's detach: once its destination is gone (the client hung up), a write takes nothing (0) before the stream
// is cancelled
// With OUT (JS11.4 last-S), the sink's transport (write, drain, end: see directSinkHWM): the detach then has sink true and
// pending(), the source's pull while it has not settled and the stream not ended (a promise; else null), which holds the
// request after its client went away
exported("$directSink", (o: any, name: string, out: any = undefined) => {
  const s = isObject(o) ? rsSlot.get(o) : undefined;
  if (s === undefined) return undefined;
  const d = directSlot.get(s);
  // the deliberate fault direct-sink-off: no transport (every response streamed chunked, as before last-S)
  const sink = d !== undefined && d.mode === "" && isObject(out) && !faults.has("direct-sink-off");
  if (d !== undefined && d.mode === "") d.sink = name;
  // the sink's transport takes the stream: it is disturbed, as a stream a native consumer took is in Bun (node:stream's
  // isDisturbed; web-stream-state.test.ts), though no read of a reader of its own takes its chunks
  if (sink) {
    d.out = out;
    s.disturbed = true;
  }
  directWhole(s);
  const detach: any = () => {
    if (d !== undefined) {
      d.detached = true;
      d.pending = [];
      d.pendingBytes = 0;
    }
  };
  if (sink) {
    detach.sink = true;
    detach.pending = () => (d.ended ? null : d.pullP);
  }
  return detach;
});

// $directWhole (the Bun host's seam): an unread direct stream taken whole by Bun.readableStreamTo*, whose reader then finds what
// the one pull() wrote; the deliberate fault direct-whole-off reads it as a reader does, a pull() for each read
exported("$directWhole", (o: any) => {
  const s = isObject(o) ? rsSlot.get(o) : undefined;
  if (s !== undefined && !faults.has("direct-whole-off")) directWhole(s);
});

// directWhole: a direct stream (its record) taken whole by a destination: its pull called once (see above); other streams
// unchanged
function directWhole(s: any) {
  const d = directSlot.get(s);
  if (d === undefined || d.mode !== "") return;
  d.mode = "whole";
  if (d.pull === undefined) return;
  let r: any;
  d.inPull = true;
  try {
    r = $apply(d.pull, d.src, [d.ctl]);
  } catch (e) {
    d.finish(true, e);
    return;
  } finally {
    d.inPull = false;
  }
  if (isObject(r) && typeof r.then === "function") {
    const p = resolvedWith(r);
    d.pullP = p;
    upon(p, () => {
      d.pullP = null;
      d.settled();
    }, (e: any) => {
      d.pullP = null;
      d.finish(true, e);
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------
// ReadableByteStreamController and ReadableStreamBYOBRequest

class ReadableStreamBYOBRequest {
  constructor() {
    throw new $TypeError("Illegal constructor");
  }
  get view() {
    return controllerOf(this, "byobRequest", "ReadableStreamBYOBRequest").view;
  }
  respond(bytesWritten: any) {
    const q = controllerOf(this, "byobRequest", "ReadableStreamBYOBRequest");
    const n = enforceRange(bytesWritten, Number.MAX_SAFE_INTEGER, "bytesWritten");
    if (q.controller === undefined) throw new $TypeError("This BYOB request has been invalidated");
    if (isDetached(viewBuffer(q.view))) throw new $TypeError("The view's buffer is detached");
    readableByteStreamControllerRespond(q.controller, n);
  }
  respondWithNewView(view: any) {
    const q = controllerOf(this, "byobRequest", "ReadableStreamBYOBRequest");
    if (!$isView(view)) throw new $TypeError("The view is not an ArrayBufferView");
    if (q.controller === undefined) throw new $TypeError("This BYOB request has been invalidated");
    if (isDetached(viewBuffer(view))) throw new $TypeError("The view's buffer is detached");
    readableByteStreamControllerRespondWithNewView(q.controller, view);
  }
}
idlEnumerable(ReadableStreamBYOBRequest);
setToStringTag(ReadableStreamBYOBRequest, "ReadableStreamBYOBRequest");

class ReadableByteStreamController {
  constructor() {
    throw new $TypeError("Illegal constructor");
  }
  get byobRequest() {
    return readableByteStreamControllerGetBYOBRequest(controllerOf(this, "byte", "ReadableByteStreamController"));
  }
  get desiredSize() {
    return readableByteStreamControllerGetDesiredSize(controllerOf(this, "byte", "ReadableByteStreamController"));
  }
  close() {
    const c = controllerOf(this, "byte", "ReadableByteStreamController");
    if (c.closeRequested) throw new $TypeError("The stream is already closing");
    if (c.stream.state !== "readable") throw new $TypeError("The stream is not readable");
    readableByteStreamControllerClose(c);
  }
  enqueue(chunk: any) {
    const c = controllerOf(this, "byte", "ReadableByteStreamController");
    if (!$isView(chunk)) throw new $TypeError("Failed to execute 'enqueue' on 'ReadableByteStreamController': parameter 1 is not of type 'ArrayBufferView'.");
    if (viewByteLength(chunk) === 0) throw new $TypeError("The chunk's byte length is 0");
    if ($apply($abByteLength, viewBuffer(chunk), []) === 0) throw new $TypeError("The chunk's buffer's byte length is 0");
    if (c.closeRequested) throw new $TypeError("The stream is closing");
    if (c.stream.state !== "readable") throw new $TypeError("The stream is not readable");
    readableByteStreamControllerEnqueue(c, chunk);
  }
  error(e: any = undefined) {
    readableByteStreamControllerError(controllerOf(this, "byte", "ReadableByteStreamController"), e);
  }
}
idlEnumerable(ReadableByteStreamController);
setToStringTag(ReadableByteStreamController, "ReadableByteStreamController");

function newByteControllerRecord(): any {
  const obj = Object.create(ReadableByteStreamController.prototype);
  const c: any = { kind: "byte", obj, pendingPullIntos: [], byobRequest: null };
  controllerSlot.set(obj, c);
  c.cancelSteps = (reason: any) => {
    readableByteStreamControllerClearPendingPullIntos(c);
    resetQueue(c);
    const r = c.cancelAlgorithm(reason);
    readableByteStreamControllerClearAlgorithms(c);
    return r;
  };
  c.pullSteps = (req: any) => {
    const s = c.stream;
    if (c.queueTotalSize > 0) {
      readableByteStreamControllerFillReadRequestFromQueue(c, req);
      return;
    }
    const size = c.autoAllocateChunkSize;
    if (size !== undefined) {
      let buffer: ArrayBuffer;
      try {
        buffer = new $ArrayBuffer(size);
      } catch (e) {
        req.error(e);
        return;
      }
      c.pendingPullIntos.push({ buffer, bufferByteLength: size, byteOffset: 0, byteLength: size, bytesFilled: 0, minimumFill: 1, elementSize: 1, viewConstructor: $Uint8Array, readerType: "default" });
    }
    readableStreamAddReadRequest(s, req);
    readableByteStreamControllerCallPullIfNeeded(c);
  };
  c.releaseSteps = () => {
    if (c.pendingPullIntos.length > 0) {
      const first = c.pendingPullIntos[0];
      first.readerType = "none";
      c.pendingPullIntos = [first];
    }
  };
  return c;
}

function readableByteStreamControllerCallPullIfNeeded(c: any) {
  if (!readableByteStreamControllerShouldCallPull(c)) return;
  if (c.pulling) {
    c.pullAgain = true;
    return;
  }
  c.pulling = true;
  upon(c.pullAlgorithm(), () => {
    c.pulling = false;
    if (c.pullAgain) {
      c.pullAgain = false;
      readableByteStreamControllerCallPullIfNeeded(c);
    }
  }, (e: any) => readableByteStreamControllerError(c, e));
}

function readableByteStreamControllerClearAlgorithms(c: any) {
  c.pullAlgorithm = undefined;
  c.cancelAlgorithm = undefined;
}

function readableByteStreamControllerClearPendingPullIntos(c: any) {
  readableByteStreamControllerInvalidateBYOBRequest(c);
  c.pendingPullIntos = [];
}

function readableByteStreamControllerClose(c: any) {
  const s = c.stream;
  if (c.closeRequested || s.state !== "readable") return;
  if (c.queueTotalSize > 0) {
    c.closeRequested = true;
    return;
  }
  if (c.pendingPullIntos.length > 0) {
    const first = c.pendingPullIntos[0];
    if (first.bytesFilled % first.elementSize !== 0) {
      const e = new $TypeError("Insufficient bytes to fill elements in the given buffer");
      readableByteStreamControllerError(c, e);
      throw e;
    }
  }
  readableByteStreamControllerClearAlgorithms(c);
  readableStreamClose(s);
}

function readableByteStreamControllerCommitPullIntoDescriptor(s: any, d: any) {
  let done = false;
  if (s.state === "closed") done = true;
  const filled = readableByteStreamControllerConvertPullIntoDescriptor(d);
  if (d.readerType === "default") readableStreamFulfillReadRequest(s, filled, done);
  else readableStreamFulfillReadIntoRequest(s, filled, done);
}

function readableByteStreamControllerConvertPullIntoDescriptor(d: any): any {
  const elementSize = d.elementSize;
  const buffer = transferBuffer(d.buffer);
  return new d.viewConstructor(buffer, d.byteOffset, (d.bytesFilled / elementSize) | 0);
}

function readableByteStreamControllerEnqueue(c: any, chunk: any) {
  const s = c.stream;
  if (c.closeRequested || s.state !== "readable") return;
  const buffer = viewBuffer(chunk);
  const byteOffset = viewByteOffset(chunk);
  const byteLength = viewByteLength(chunk);
  if (isDetached(buffer)) throw new $TypeError("The chunk's buffer is detached");
  const transferred = transferBuffer(buffer);
  if (c.pendingPullIntos.length > 0) {
    const first = c.pendingPullIntos[0];
    if (isDetached(first.buffer)) throw new $TypeError("The BYOB request's buffer is detached");
    readableByteStreamControllerInvalidateBYOBRequest(c);
    first.buffer = transferBuffer(first.buffer);
    if (first.readerType === "none") readableByteStreamControllerEnqueueDetachedPullIntoToQueue(c, first);
  }
  if (readableStreamHasDefaultReader(s)) {
    readableByteStreamControllerProcessReadRequestsUsingQueue(c);
    if (readableStreamGetNumReadRequests(s) === 0) {
      readableByteStreamControllerEnqueueChunkToQueue(c, transferred, byteOffset, byteLength);
    } else {
      if (c.pendingPullIntos.length > 0) readableByteStreamControllerShiftPendingPullInto(c);
      readableStreamFulfillReadRequest(s, new $Uint8Array(transferred, byteOffset, byteLength), false);
    }
  } else if (readableStreamHasBYOBReader(s)) {
    readableByteStreamControllerEnqueueChunkToQueue(c, transferred, byteOffset, byteLength);
    const filled = readableByteStreamControllerProcessPullIntoDescriptorsUsingQueue(c);
    for (const d of filled) readableByteStreamControllerCommitPullIntoDescriptor(s, d);
  } else {
    readableByteStreamControllerEnqueueChunkToQueue(c, transferred, byteOffset, byteLength);
  }
  readableByteStreamControllerCallPullIfNeeded(c);
}

function readableByteStreamControllerEnqueueChunkToQueue(c: any, buffer: any, byteOffset: number, byteLength: number) {
  c.queue.push({ buffer, byteOffset, byteLength });
  c.queueTotalSize += byteLength;
}

function readableByteStreamControllerEnqueueClonedChunkToQueue(c: any, buffer: any, byteOffset: number, byteLength: number) {
  let clone: ArrayBuffer;
  try {
    clone = $apply($abSlice, buffer, [byteOffset, byteOffset + byteLength]);
  } catch (e) {
    readableByteStreamControllerError(c, e);
    throw e;
  }
  readableByteStreamControllerEnqueueChunkToQueue(c, clone, 0, byteLength);
}

function readableByteStreamControllerEnqueueDetachedPullIntoToQueue(c: any, d: any) {
  if (d.bytesFilled > 0) readableByteStreamControllerEnqueueClonedChunkToQueue(c, d.buffer, d.byteOffset, d.bytesFilled);
  readableByteStreamControllerShiftPendingPullInto(c);
}

function readableByteStreamControllerFillPullIntoDescriptorFromQueue(c: any, d: any): boolean {
  const maxBytesToCopy = Math.min(c.queueTotalSize, d.byteLength - d.bytesFilled);
  const maxBytesFilled = d.bytesFilled + maxBytesToCopy;
  let totalBytesToCopyRemaining = maxBytesToCopy;
  let ready = false;
  const remainderBytes = maxBytesFilled % d.elementSize;
  const maxAlignedBytes = maxBytesFilled - remainderBytes;
  if (maxAlignedBytes >= d.minimumFill) {
    totalBytesToCopyRemaining = maxAlignedBytes - d.bytesFilled;
    ready = true;
  }
  const q = c.queue;
  while (totalBytesToCopyRemaining > 0) {
    const head = q[0];
    const bytesToCopy = Math.min(totalBytesToCopyRemaining, head.byteLength);
    const destStart = d.byteOffset + d.bytesFilled;
    new $Uint8Array(d.buffer, destStart, bytesToCopy).set(new $Uint8Array(head.buffer, head.byteOffset, bytesToCopy));
    if (head.byteLength === bytesToCopy) {
      q.shift();
    } else {
      head.byteOffset += bytesToCopy;
      head.byteLength -= bytesToCopy;
    }
    c.queueTotalSize -= bytesToCopy;
    readableByteStreamControllerFillHeadPullIntoDescriptor(c, bytesToCopy, d);
    totalBytesToCopyRemaining -= bytesToCopy;
  }
  return ready;
}

function readableByteStreamControllerFillReadRequestFromQueue(c: any, req: any) {
  const entry = c.queue.shift();
  c.queueTotalSize -= entry.byteLength;
  readableByteStreamControllerHandleQueueDrain(c);
  req.chunk(new $Uint8Array(entry.buffer, entry.byteOffset, entry.byteLength));
}

function readableByteStreamControllerGetBYOBRequest(c: any): any {
  if (c.byobRequest === null && c.pendingPullIntos.length > 0) {
    const first = c.pendingPullIntos[0];
    const view = new $Uint8Array(first.buffer, first.byteOffset + first.bytesFilled, first.byteLength - first.bytesFilled);
    const obj = Object.create(ReadableStreamBYOBRequest.prototype);
    controllerSlot.set(obj, { kind: "byobRequest", controller: c, view, obj });
    c.byobRequest = obj;
  }
  return c.byobRequest;
}

function readableByteStreamControllerGetDesiredSize(c: any): number | null {
  const st = c.stream.state;
  if (st === "errored") return null;
  if (st === "closed") return 0;
  return c.strategyHWM - c.queueTotalSize;
}

function readableByteStreamControllerHandleQueueDrain(c: any) {
  if (c.queueTotalSize === 0 && c.closeRequested) {
    readableByteStreamControllerClearAlgorithms(c);
    readableStreamClose(c.stream);
  } else {
    readableByteStreamControllerCallPullIfNeeded(c);
  }
}

function readableByteStreamControllerInvalidateBYOBRequest(c: any) {
  if (c.byobRequest === null) return;
  const q = controllerSlot.get(c.byobRequest);
  q.controller = undefined;
  q.view = null;
  c.byobRequest = null;
}

function readableByteStreamControllerProcessPullIntoDescriptorsUsingQueue(c: any): any[] {
  const filled: any[] = [];
  while (c.pendingPullIntos.length > 0) {
    if (c.queueTotalSize === 0) break;
    const d = c.pendingPullIntos[0];
    if (readableByteStreamControllerFillPullIntoDescriptorFromQueue(c, d)) {
      readableByteStreamControllerShiftPendingPullInto(c);
      filled.push(d);
    }
  }
  return filled;
}

function readableByteStreamControllerProcessReadRequestsUsingQueue(c: any) {
  const r = c.stream.reader;
  while (r.readRequests.length > 0) {
    if (c.queueTotalSize === 0) return;
    const req = r.readRequests.shift();
    readableByteStreamControllerFillReadRequestFromQueue(c, req);
  }
}

function readableByteStreamControllerPullInto(c: any, view: any, min: number, req: any) {
  const s = c.stream;
  let elementSize = 1;
  let ctor: any = DataView;
  if (isTypedArray(view)) {
    ctor = view.constructor;
    elementSize = (view as any).BYTES_PER_ELEMENT;
  }
  const minimumFill = min * elementSize;
  const byteOffset = viewByteOffset(view);
  const byteLength = viewByteLength(view);
  let buffer: any;
  try {
    buffer = transferBuffer(viewBuffer(view));
  } catch (e) {
    req.error(e);
    return;
  }
  const d = { buffer, bufferByteLength: $apply($abByteLength, buffer, []), byteOffset, byteLength, bytesFilled: 0, minimumFill, elementSize, viewConstructor: ctor, readerType: "byob" };
  if (c.pendingPullIntos.length > 0) {
    c.pendingPullIntos.push(d);
    readableStreamAddReadIntoRequest(s, req);
    return;
  }
  if (s.state === "closed") {
    req.close(new ctor(d.buffer, d.byteOffset, 0));
    return;
  }
  if (c.queueTotalSize > 0) {
    if (readableByteStreamControllerFillPullIntoDescriptorFromQueue(c, d)) {
      const filled = readableByteStreamControllerConvertPullIntoDescriptor(d);
      readableByteStreamControllerHandleQueueDrain(c);
      req.chunk(filled);
      return;
    }
    if (c.closeRequested) {
      const e = new $TypeError("Insufficient bytes to fill elements in the given buffer");
      readableByteStreamControllerError(c, e);
      req.error(e);
      return;
    }
  }
  c.pendingPullIntos.push(d);
  readableStreamAddReadIntoRequest(s, req);
  readableByteStreamControllerCallPullIfNeeded(c);
}

function readableByteStreamControllerRespond(c: any, bytesWritten: number) {
  const first = c.pendingPullIntos[0];
  const st = c.stream.state;
  if (st === "closed") {
    if (bytesWritten !== 0) throw new $TypeError("bytesWritten must be 0 when calling respond() on a closed stream");
  } else {
    if (bytesWritten === 0) throw new $TypeError("bytesWritten must be greater than 0 when calling respond() on a readable stream");
    if (first.bytesFilled + bytesWritten > first.byteLength) throw new $RangeError("bytesWritten out of range");
  }
  first.buffer = transferBuffer(first.buffer);
  readableByteStreamControllerRespondInternal(c, bytesWritten);
}

function readableByteStreamControllerRespondInClosedState(c: any, first: any) {
  if (first.readerType === "none") readableByteStreamControllerShiftPendingPullInto(c);
  const s = c.stream;
  if (readableStreamHasBYOBReader(s)) {
    const filled: any[] = [];
    while (filled.length < readableStreamGetNumReadIntoRequests(s)) filled.push(readableByteStreamControllerShiftPendingPullInto(c));
    for (const d of filled) readableByteStreamControllerCommitPullIntoDescriptor(s, d);
  }
}

function readableByteStreamControllerRespondInReadableState(c: any, bytesWritten: number, d: any) {
  readableByteStreamControllerFillHeadPullIntoDescriptor(c, bytesWritten, d);
  if (d.readerType === "none") {
    readableByteStreamControllerEnqueueDetachedPullIntoToQueue(c, d);
    const filled = readableByteStreamControllerProcessPullIntoDescriptorsUsingQueue(c);
    for (const x of filled) readableByteStreamControllerCommitPullIntoDescriptor(c.stream, x);
    return;
  }
  if (d.bytesFilled < d.minimumFill) return;
  readableByteStreamControllerShiftPendingPullInto(c);
  const remainderSize = d.bytesFilled % d.elementSize;
  if (remainderSize > 0) {
    const end = d.byteOffset + d.bytesFilled;
    readableByteStreamControllerEnqueueClonedChunkToQueue(c, d.buffer, end - remainderSize, remainderSize);
  }
  d.bytesFilled -= remainderSize;
  const filled = readableByteStreamControllerProcessPullIntoDescriptorsUsingQueue(c);
  readableByteStreamControllerCommitPullIntoDescriptor(c.stream, d);
  for (const x of filled) readableByteStreamControllerCommitPullIntoDescriptor(c.stream, x);
}

function readableByteStreamControllerFillHeadPullIntoDescriptor(c: any, size: number, d: any) {
  d.bytesFilled += size;
}

function readableByteStreamControllerRespondInternal(c: any, bytesWritten: number) {
  const first = c.pendingPullIntos[0];
  readableByteStreamControllerInvalidateBYOBRequest(c);
  if (c.stream.state === "closed") readableByteStreamControllerRespondInClosedState(c, first);
  else readableByteStreamControllerRespondInReadableState(c, bytesWritten, first);
  readableByteStreamControllerCallPullIfNeeded(c);
}

function readableByteStreamControllerRespondWithNewView(c: any, view: any) {
  const first = c.pendingPullIntos[0];
  const st = c.stream.state;
  const vlen = viewByteLength(view);
  if (st === "closed") {
    if (vlen !== 0) throw new $TypeError("The view's length must be 0 when calling respondWithNewView() on a closed stream");
  } else if (vlen === 0) {
    throw new $TypeError("The view's length must be greater than 0 when calling respondWithNewView() on a readable stream");
  }
  if (first.byteOffset + first.bytesFilled !== viewByteOffset(view)) throw new $RangeError("The region specified by view does not match byobRequest");
  const vb = viewBuffer(view);
  if (first.bufferByteLength !== $apply($abByteLength, vb, [])) throw new $RangeError("The buffer of view has different capacity than byobRequest");
  if (first.bytesFilled + vlen > first.byteLength) throw new $RangeError("The region specified by view is larger than byobRequest");
  first.buffer = transferBuffer(vb);
  readableByteStreamControllerRespondInternal(c, vlen);
}

function readableByteStreamControllerShiftPendingPullInto(c: any): any {
  return c.pendingPullIntos.shift();
}

function readableByteStreamControllerShouldCallPull(c: any): boolean {
  const s = c.stream;
  if (s.state !== "readable" || c.closeRequested) return false;
  if (!c.started && !faults.has("pull-before-start")) return false;
  if (readableStreamHasDefaultReader(s) && readableStreamGetNumReadRequests(s) > 0) return true;
  if (readableStreamHasBYOBReader(s) && readableStreamGetNumReadIntoRequests(s) > 0) return true;
  return readableByteStreamControllerGetDesiredSize(c) > 0;
}

function readableByteStreamControllerError(c: any, e: any) {
  const s = c.stream;
  if (s.state !== "readable") return;
  readableByteStreamControllerClearPendingPullIntos(c);
  resetQueue(c);
  readableByteStreamControllerClearAlgorithms(c);
  readableStreamError(s, e);
}

function setUpReadableByteStreamController(s: any, c: any, start: any, pull: any, cancel: any, hwm: number, autoAllocateChunkSize: any) {
  c.stream = s;
  c.pullAgain = c.pulling = false;
  c.byobRequest = null;
  resetQueue(c);
  c.closeRequested = c.started = false;
  c.strategyHWM = hwm;
  c.pullAlgorithm = pull;
  c.cancelAlgorithm = cancel;
  c.autoAllocateChunkSize = autoAllocateChunkSize;
  c.pendingPullIntos = [];
  s.controller = c;
  const startResult = start();
  upon(resolvedWith(startResult), () => {
    c.started = true;
    readableByteStreamControllerCallPullIfNeeded(c);
  }, (e: any) => readableByteStreamControllerError(c, e));
  if (faults.has("pull-before-start")) readableByteStreamControllerCallPullIfNeeded(c);
}

function setUpReadableByteStreamControllerFromUnderlyingSource(s: any, src: any, hwm: number) {
  const c = newByteControllerRecord();
  const start = getMethod(src, "start");
  const pull = getMethod(src, "pull");
  const cancel = getMethod(src, "cancel");
  let auto = src.autoAllocateChunkSize;
  if (auto !== undefined) {
    auto = enforceRange(auto, Number.MAX_SAFE_INTEGER, "autoAllocateChunkSize");
    if (auto === 0) throw new $TypeError("autoAllocateChunkSize must be greater than 0");
  }
  setUpReadableByteStreamController(s, c,
    () => (start ? $apply(start, src, [c.obj]) : undefined),
    () => promiseCall(pull, src, [c.obj]),
    (r: any) => promiseCall(cancel, src, [r]), hwm, auto);
}

// ---------------------------------------------------------------------------------------------------------------
// tee

function readableStreamTee(s: any, cloneForBranch2: boolean): any[] {
  // Bun's host gives the second branch the same chunk objects (JS11.4o: Bun's clone shares chunk references), as the
  // standard's tee() does and its clone (cloneForBranch2) does not
  if (host.bun) cloneForBranch2 = false;
  if (s.controller.kind === "byte") return readableByteStreamTee(s);
  return readableStreamDefaultTee(s, cloneForBranch2);
}

// teeStep: a step of a tee that reaches the next link of a chain (a read of its source, its close steps, its source's cancel) run
// on the spot up to a depth, then a microtask later (JS11.4d): a chain of tees 50,000 deep closes, reads and cancels without
// recursing through every link; the order of a short chain's steps is the standard's
let teeDepth = 0;
function teeStep(f: () => void) {
  if (teeDepth >= 128 && !faults.has("tee-recursive")) {
    queueTask(() => teeStep(f));
    return;
  }
  teeDepth++;
  try {
    f();
  } finally {
    teeDepth--;
  }
}

function readableStreamDefaultTee(s: any, cloneForBranch2: boolean): any[] {
  const reader = acquireReadableStreamDefaultReader(s);
  let reading = false, readAgain = false, canceled1 = false, canceled2 = false;
  let reason1: any, reason2: any, branch1: any, branch2: any;
  const cancelPromise = cap();
  const pull = () => {
    if (reading) {
      readAgain = true;
      return resolvedWith(undefined);
    }
    reading = true;
    teeStep(() => readableStreamDefaultReaderRead(reader, {
      chunk: (chunk: any) => {
        queueTask(() => {
          readAgain = false;
          const chunk1 = chunk;
          let chunk2 = chunk;
          if (!canceled2 && cloneForBranch2) {
            try {
              chunk2 = structuredCloneInternal(chunk);
            } catch (e) {
              readableStreamDefaultControllerError(branch1.controller, e);
              readableStreamDefaultControllerError(branch2.controller, e);
              cancelPromise.resolve(readableStreamCancel(s, e));
              return;
            }
          }
          if (!canceled1) readableStreamDefaultControllerEnqueue(branch1.controller, chunk1);
          if (!canceled2) readableStreamDefaultControllerEnqueue(branch2.controller, chunk2);
          reading = false;
          if (readAgain) pull();
        });
      },
      close: () => {
        reading = false;
        teeStep(() => {
          if (!canceled1) readableStreamDefaultControllerClose(branch1.controller);
          if (!canceled2) readableStreamDefaultControllerClose(branch2.controller);
          if (!canceled1 || !canceled2) cancelPromise.resolve(undefined);
        });
      },
      error: () => {
        reading = false;
      },
    }));
    return resolvedWith(undefined);
  };
  const cancel1 = (reason: any) => {
    canceled1 = true;
    reason1 = reason;
    if (canceled2) teeStep(() => cancelPromise.resolve(readableStreamCancel(s, [reason1, reason2])));
    return cancelPromise.promise;
  };
  const cancel2 = (reason: any) => {
    canceled2 = true;
    reason2 = reason;
    if (canceled1) teeStep(() => cancelPromise.resolve(readableStreamCancel(s, [reason1, reason2])));
    return cancelPromise.promise;
  };
  const start = () => undefined;
  branch1 = createReadableStream(start, pull, cancel1);
  branch2 = createReadableStream(start, pull, cancel2);
  upon(reader.closed.promise, undefined, (e: any) => {
    readableStreamDefaultControllerError(branch1.controller, e);
    readableStreamDefaultControllerError(branch2.controller, e);
    if (!canceled1 || !canceled2) cancelPromise.resolve(undefined);
  });
  return [branch1, branch2];
}

function readableByteStreamTee(s: any): any[] {
  let reader = acquireReadableStreamDefaultReader(s);
  let reading = false, readAgainForBranch1 = false, readAgainForBranch2 = false, canceled1 = false, canceled2 = false;
  let reason1: any, reason2: any, branch1: any, branch2: any;
  const cancelPromise = cap();
  const forwardReaderError = (thisReader: any) => {
    upon(thisReader.closed.promise, undefined, (e: any) => {
      if (thisReader !== reader) return;
      readableByteStreamControllerError(branch1.controller, e);
      readableByteStreamControllerError(branch2.controller, e);
      if (!canceled1 || !canceled2) cancelPromise.resolve(undefined);
    });
  };
  const pullWithDefaultReader = () => {
    if (reader.kind === "byob") {
      readableStreamReaderGenericRelease(reader);
      readableStreamBYOBReaderErrorReadIntoRequests(reader, new $TypeError("Reader was released"));
      reader = acquireReadableStreamDefaultReader(s);
      forwardReaderError(reader);
    }
    readableStreamDefaultReaderRead(reader, {
      chunk: (chunk: any) => {
        queueTask(() => {
          readAgainForBranch1 = readAgainForBranch2 = false;
          const chunk1 = chunk;
          let chunk2 = chunk;
          if (!canceled1 && !canceled2) {
            try {
              chunk2 = cloneAsUint8Array(chunk);
            } catch (e) {
              readableByteStreamControllerError(branch1.controller, e);
              readableByteStreamControllerError(branch2.controller, e);
              cancelPromise.resolve(readableStreamCancel(s, e));
              return;
            }
          }
          if (!canceled1) readableByteStreamControllerEnqueue(branch1.controller, chunk1);
          if (!canceled2) readableByteStreamControllerEnqueue(branch2.controller, chunk2);
          reading = false;
          if (readAgainForBranch1) pull1();
          else if (readAgainForBranch2) pull2();
        });
      },
      close: () => {
        reading = false;
        teeStep(() => {
          if (!canceled1) readableByteStreamControllerClose(branch1.controller);
          if (!canceled2) readableByteStreamControllerClose(branch2.controller);
          if (branch1.controller.pendingPullIntos.length > 0) readableByteStreamControllerRespond(branch1.controller, 0);
          if (branch2.controller.pendingPullIntos.length > 0) readableByteStreamControllerRespond(branch2.controller, 0);
          if (!canceled1 || !canceled2) cancelPromise.resolve(undefined);
        });
      },
      error: () => {
        reading = false;
      },
    });
  };
  const pullWithBYOBReader = (view: any, forBranch2: boolean) => {
    if (reader.kind === "default") {
      readableStreamDefaultReaderRelease(reader);
      reader = acquireReadableStreamBYOBReader(s);
      forwardReaderError(reader);
    }
    const byobBranch = forBranch2 ? branch2 : branch1;
    const otherBranch = forBranch2 ? branch1 : branch2;
    readableStreamBYOBReaderRead(reader, view, 1, {
      chunk: (chunk: any) => {
        queueTask(() => {
          readAgainForBranch1 = readAgainForBranch2 = false;
          const byobCanceled = forBranch2 ? canceled2 : canceled1;
          const otherCanceled = forBranch2 ? canceled1 : canceled2;
          if (!otherCanceled) {
            let clonedChunk: any;
            try {
              clonedChunk = cloneAsUint8Array(chunk);
            } catch (e) {
              readableByteStreamControllerError(byobBranch.controller, e);
              readableByteStreamControllerError(otherBranch.controller, e);
              cancelPromise.resolve(readableStreamCancel(s, e));
              return;
            }
            if (!byobCanceled) readableByteStreamControllerRespondWithNewView(byobBranch.controller, chunk);
            readableByteStreamControllerEnqueue(otherBranch.controller, clonedChunk);
          } else if (!byobCanceled) {
            readableByteStreamControllerRespondWithNewView(byobBranch.controller, chunk);
          }
          reading = false;
          if (readAgainForBranch1) pull1();
          else if (readAgainForBranch2) pull2();
        });
      },
      close: (chunk: any) => {
        reading = false;
        teeStep(() => {
          const byobCanceled = forBranch2 ? canceled2 : canceled1;
          const otherCanceled = forBranch2 ? canceled1 : canceled2;
          if (!byobCanceled) readableByteStreamControllerClose(byobBranch.controller);
          if (!otherCanceled) readableByteStreamControllerClose(otherBranch.controller);
          if (chunk !== undefined) {
            if (!byobCanceled) readableByteStreamControllerRespondWithNewView(byobBranch.controller, chunk);
            if (!otherCanceled && otherBranch.controller.pendingPullIntos.length > 0) readableByteStreamControllerRespond(otherBranch.controller, 0);
          }
          if (!byobCanceled || !otherCanceled) cancelPromise.resolve(undefined);
        });
      },
      error: () => {
        reading = false;
      },
    });
  };
  const pull1 = () => {
    if (reading) {
      readAgainForBranch1 = true;
      return resolvedWith(undefined);
    }
    reading = true;
    const req = readableByteStreamControllerGetBYOBRequest(branch1.controller);
    if (req === null) teeStep(pullWithDefaultReader);
    else teeStep(() => pullWithBYOBReader(controllerSlot.get(req).view, false));
    return resolvedWith(undefined);
  };
  const pull2 = () => {
    if (reading) {
      readAgainForBranch2 = true;
      return resolvedWith(undefined);
    }
    reading = true;
    const req = readableByteStreamControllerGetBYOBRequest(branch2.controller);
    if (req === null) teeStep(pullWithDefaultReader);
    else teeStep(() => pullWithBYOBReader(controllerSlot.get(req).view, true));
    return resolvedWith(undefined);
  };
  const cancel1 = (reason: any) => {
    canceled1 = true;
    reason1 = reason;
    if (canceled2) teeStep(() => cancelPromise.resolve(readableStreamCancel(s, [reason1, reason2])));
    return cancelPromise.promise;
  };
  const cancel2 = (reason: any) => {
    canceled2 = true;
    reason2 = reason;
    if (canceled1) teeStep(() => cancelPromise.resolve(readableStreamCancel(s, [reason1, reason2])));
    return cancelPromise.promise;
  };
  const start = () => undefined;
  branch1 = createReadableByteStream(start, pull1, cancel1);
  branch2 = createReadableByteStream(start, pull2, cancel2);
  forwardReaderError(reader);
  return [branch1, branch2];
}

// ---------------------------------------------------------------------------------------------------------------
// async iteration and ReadableStream.from

const AsyncIteratorPrototype = Object.getPrototypeOf(Object.getPrototypeOf(async function* () {}).prototype);
const rsIteratorProto = Object.create(AsyncIteratorPrototype);
const iterSlot = new WeakMap<object, any>();

function newAsyncIterator(s: any, preventCancel: boolean): any {
  const reader = acquireReadableStreamDefaultReader(s);
  const it = Object.create(rsIteratorProto);
  iterSlot.set(it, { reader, preventCancel, ongoing: undefined, finished: false });
  return it;
}

function iterNext(st: any): any {
  if (st.finished) return resolvedWith(iterResult(undefined, true));
  const r = st.reader;
  const c = cap();
  readableStreamDefaultReaderRead(r, {
    chunk: (v: any) => c.resolve(iterResult(v, false)),
    close: () => {
      readableStreamDefaultReaderRelease(r);
      st.finished = true;
      c.resolve(iterResult(undefined, true));
    },
    error: (e: any) => {
      readableStreamDefaultReaderRelease(r);
      st.finished = true;
      c.reject(e);
    },
  });
  return c.promise;
}

function iterReturn(st: any, value: any): any {
  if (st.finished) return resolvedWith(iterResult(value, true));
  st.finished = true;
  const r = st.reader;
  if (!st.preventCancel) {
    const p = readableStreamReaderGenericCancel(r, value);
    readableStreamDefaultReaderRelease(r);
    return then(p, () => iterResult(value, true));
  }
  readableStreamDefaultReaderRelease(r);
  return resolvedWith(iterResult(value, true));
}

$defineProperty(rsIteratorProto, "next", {
  value: function next(this: any) {
    const st = iterSlot.get(this);
    if (!st) return rejectedWith(new $TypeError("Illegal invocation: not a ReadableStream async iterator"));
    const p = st.ongoing ? then(st.ongoing, () => iterNext(st), () => iterNext(st)) : iterNext(st);
    st.ongoing = p;
    return p;
  },
  writable: true, configurable: true,
});
$defineProperty(rsIteratorProto, "return", {
  value: function (this: any, value: any) {
    const st = iterSlot.get(this);
    if (!st) return rejectedWith(new $TypeError("Illegal invocation: not a ReadableStream async iterator"));
    const p = st.ongoing ? then(st.ongoing, () => iterReturn(st, value), () => iterReturn(st, value)) : iterReturn(st, value);
    st.ongoing = p;
    return p;
  },
  writable: true, configurable: true,
});
$defineProperty(rsIteratorProto, $Symbol.toStringTag, { value: "ReadableStream AsyncIterator", configurable: true });

let iterableSinks = 0;
function readableStreamFromIterable(asyncIterable: any, asBytes = false): any {
  let method = asyncIterable == null ? undefined : asyncIterable[$Symbol.asyncIterator];
  let sync = false;
  if (method === undefined || method === null) {
    method = asyncIterable == null ? undefined : asyncIterable[$Symbol.iterator];
    sync = true;
  }
  if (typeof method !== "function") throw new $TypeError("ReadableStream.from: the argument is not iterable");
  const iterator = $apply(method, asyncIterable, []);
  if (!isObject(iterator)) throw new $TypeError("The iterator is not an object");
  const nextMethod = iterator.next;
  let s: any;
  // a Bun body (asBytes) hands each next() the body's sink, as Bun's direct stream does (sinkId, write, flush, end; the value of
  // a generator's yield: async-iterator-stream.test.ts), one object for the stream (JS11.4 D2)
  const sink: any = asBytes ? {
    sinkId: ++iterableSinks,
    write(chunk: any) {
      if (!readableStreamDefaultControllerCanCloseOrEnqueue(s.controller)) return 0;
      const u = typeof chunk === "string" ? utf8Encode(chunk) : bytesCopy(chunk);
      readableStreamDefaultControllerEnqueue(s.controller, u);
      return u.length;
    },
    flush() { return 0; },
    end() { if (readableStreamDefaultControllerCanCloseOrEnqueue(s.controller)) readableStreamDefaultControllerClose(s.controller); },
  } : undefined;
  const pull = () => {
    let r: any;
    try {
      r = $apply(nextMethod, iterator, asBytes ? [sink] : []);
    } catch (e) {
      return rejectedWith(e);
    }
    let p = resolvedWith(r);
    if (sync) {
      p = then(p, (res: any) => {
        if (!isObject(res)) throw new $TypeError("The iterator result is not an object");
        return then(resolvedWith(res.value), (v: any) => ({ done: res.done, value: v }));
      });
    }
    return then(p, (res: any) => {
      if (!isObject(res)) throw new $TypeError("The iterator result is not an object");
      // a Bun body (asBytes) closes its iterator at its end too, and awaits what return() gives back (a thenable whose work
      // starts in then(): async-iterator-stream.test.ts) before the stream closes (JS11.4 D2)
      const close = () => {
        if (readableStreamDefaultControllerCanCloseOrEnqueue(s.controller)) readableStreamDefaultControllerClose(s.controller);
      };
      if (res.done && asBytes) {
        const ret = iterator.return;
        if (typeof ret === "function") return then(resolvedWith($apply(ret, iterator, [])), close, close);
      }
      if (res.done) close();
      // a chunk after the sink's end() is dropped
      else if (asBytes && !readableStreamDefaultControllerCanCloseOrEnqueue(s.controller)) return;
      // asBytes (a Bun body of an async iterable, JS10.16): a string yielded as its UTF-8, a buffer source as a Uint8Array
      else if (asBytes && typeof res.value === "string") readableStreamDefaultControllerEnqueue(s.controller, utf8Encode(res.value));
      else if (asBytes && isBufferSource(res.value) && !(res.value instanceof $Uint8Array)) readableStreamDefaultControllerEnqueue(s.controller, bytesCopy(res.value));
      else readableStreamDefaultControllerEnqueue(s.controller, res.value);
    });
  };
  const cancel = (reason: any) => {
    let ret: any;
    try {
      ret = iterator.return;
    } catch (e) {
      return rejectedWith(e);
    }
    if (ret === undefined || ret === null) return resolvedWith(undefined);
    let r: any;
    try {
      // a Bun body (asBytes) closes its iterator as for await leaves one: return() with no argument (JS11.4o)
      r = $apply(ret, iterator, asBytes ? [] : [reason]);
    } catch (e) {
      if (asBytes) s.cancelThrew = { e };
      return rejectedWith(e);
    }
    return then(resolvedWith(r), (x: any) => {
      if (!isObject(x)) throw new $TypeError("The iterator's return result is not an object");
    });
  };
  s = createReadableStream(() => undefined, pull, cancel, 0);
  return s;
}

// ---------------------------------------------------------------------------------------------------------------
// pipeTo

function readableStreamPipeTo(source: any, dest: any, preventClose: boolean, preventAbort: boolean, preventCancel: boolean, signal: any): any {
  const reader = acquireReadableStreamDefaultReader(source);
  const writer = acquireWritableStreamDefaultWriter(dest);
  source.disturbed = true;
  let shuttingDown = false;
  let currentWrite: any = resolvedWith(undefined);
  const result = cap();
  let abortAlgorithm: any;
  const finalize = (isError: boolean, error?: any) => {
    writableStreamDefaultWriterRelease(writer);
    readableStreamDefaultReaderRelease(reader);
    if (signal !== undefined) removeAbortAlgorithm(signal, abortAlgorithm);
    if (isError) result.reject(error);
    else result.resolve(undefined);
  };
  const waitForWrites = (): any => {
    const old = currentWrite;
    return then(old, () => (old !== currentWrite ? waitForWrites() : undefined), () => (old !== currentWrite ? waitForWrites() : undefined));
  };
  const shutdownWithAction = (action: () => any, originalIsError: boolean, originalError?: any) => {
    if (shuttingDown) return;
    shuttingDown = true;
    const doAction = () => {
      upon(action(), () => finalize(originalIsError, originalError), (e: any) => finalize(true, e));
    };
    if (dest.state === "writable" && !writableStreamCloseQueuedOrInFlight(dest)) upon(waitForWrites(), doAction);
    else doAction();
  };
  const shutdown = (isError: boolean, error?: any) => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (dest.state === "writable" && !writableStreamCloseQueuedOrInFlight(dest)) upon(waitForWrites(), () => finalize(isError, error));
    else finalize(isError, error);
  };
  if (signal !== undefined) {
    abortAlgorithm = () => {
      const error = signalOf(signal).reason;
      const actions: (() => any)[] = [];
      if (!preventAbort) {
        actions.push(() => (dest.state === "writable" ? writableStreamAbort(dest, error) : resolvedWith(undefined)));
      }
      if (!preventCancel) {
        actions.push(() => (source.state === "readable" ? readableStreamCancel(source, error) : resolvedWith(undefined)));
      }
      shutdownWithAction(() => $Promise.all(actions.map((a) => a())), true, error);
    };
    if (signalOf(signal).aborted) {
      abortAlgorithm();
      return result.promise;
    }
    addAbortAlgorithm(signal, abortAlgorithm);
  }
  // the error and close conditions, checked as the states change
  const onSourceErrored = (e: any) => {
    if (!preventAbort) shutdownWithAction(() => writableStreamAbort(dest, e), true, e);
    else shutdown(true, e);
  };
  const onDestErrored = (e: any) => {
    if (!preventCancel) shutdownWithAction(() => readableStreamCancel(source, e), true, e);
    else shutdown(true, e);
  };
  const onSourceClosed = () => {
    if (!preventClose) shutdownWithAction(() => writableStreamDefaultWriterCloseWithErrorPropagation(writer), false);
    else shutdown(false);
  };
  const onDestClosed = () => {
    const e = new $TypeError("The destination writable stream closed before all the data could be piped to it.");
    if (!preventCancel) shutdownWithAction(() => readableStreamCancel(source, e), true, e);
    else shutdown(true, e);
  };
  upon(reader.closed.promise, () => {
    if (!shuttingDown) onSourceClosed();
  }, (e: any) => {
    if (!shuttingDown) onSourceErrored(e);
  });
  upon(writer.closed.promise, undefined, (e: any) => {
    if (!shuttingDown) onDestErrored(e);
  });
  if (source.state === "errored") {
    onSourceErrored(source.storedError);
  } else if (dest.state === "errored" || dest.state === "erroring") {
    onDestErrored(dest.storedError);
  } else if (source.state === "closed") {
    onSourceClosed();
  } else if (writableStreamCloseQueuedOrInFlight(dest) || dest.state === "closed") {
    onDestClosed();
  }
  const step = () => {
    if (shuttingDown) return;
    upon(writer.ready.promise, () => {
      if (shuttingDown) return;
      readableStreamDefaultReaderRead(reader, {
        chunk: (chunk: any) => {
          currentWrite = writableStreamDefaultWriterWrite(writer, chunk);
          markHandled(currentWrite);
          step();
        },
        close: () => {},
        error: () => {},
      });
    });
  };
  step();
  return result.promise;
}

// ---------------------------------------------------------------------------------------------------------------
// WritableStream

const wsSlot = new WeakMap<object, any>();

function wsOf(o: any): any {
  const s = wsSlot.get(o);
  if (!s) illegal("WritableStream");
  return s;
}

function newWSRecord(obj: any): any {
  const s = {
    state: "writable", storedError: undefined, writer: undefined, controller: undefined, inFlightWriteRequest: undefined,
    closeRequest: undefined, inFlightCloseRequest: undefined, pendingAbortRequest: undefined, writeRequests: [] as any[],
    backpressure: false, obj,
  };
  wsSlot.set(obj, s);
  return s;
}

class WritableStream {
  constructor(underlyingSink: any = undefined, strategy: any = undefined) {
    if (constructingInternal) {
      newWSRecord(this);
      return;
    }
    if (underlyingSink === null) underlyingSink = undefined;
    if (underlyingSink !== undefined && !isObject(underlyingSink)) throw new $TypeError("Failed to construct 'WritableStream': The provided value is not an object");
    const st = convertStrategy(strategy);
    const sink = underlyingSink === undefined ? {} : underlyingSink;
    if (sink.type !== undefined) throw new $RangeError("Invalid type is specified");
    const s = newWSRecord(this);
    setUpWritableStreamDefaultControllerFromUnderlyingSink(s, sink, extractHighWaterMark(st, 1), extractSizeAlgorithm(st));
  }
  get locked() {
    return isWritableStreamLocked(wsOf(this));
  }
  abort(reason: any = undefined) {
    const s = wsSlot.get(this);
    if (!s) return rejectedWith(new $TypeError("Illegal invocation: not a WritableStream"));
    if (isWritableStreamLocked(s)) return rejectedWith(new $TypeError("Cannot abort a stream that already has a writer"));
    return writableStreamAbort(s, reason);
  }
  close() {
    const s = wsSlot.get(this);
    if (!s) return rejectedWith(new $TypeError("Illegal invocation: not a WritableStream"));
    if (isWritableStreamLocked(s)) return rejectedWith(new $TypeError("Cannot close a stream that already has a writer"));
    if (writableStreamCloseQueuedOrInFlight(s)) return rejectedWith(new $TypeError("Cannot close an already-closing stream"));
    return writableStreamClose(s);
  }
  getWriter() {
    return acquireWritableStreamDefaultWriter(wsOf(this)).obj;
  }
}
idlEnumerable(WritableStream);
setToStringTag(WritableStream, "WritableStream");

function isWritableStreamLocked(s: any): boolean {
  return s.writer !== undefined;
}

function createWritableStream(start: any, write: any, close: any, abort: any, hwm = 1, size: any = () => 1): any {
  const obj = internalNew(WritableStream);
  const s = wsOf(obj);
  const c = newWSControllerRecord();
  setUpWritableStreamDefaultController(s, c, start, write, close, abort, hwm, size);
  return s;
}

function writableStreamAbort(s: any, reason: any): any {
  if (s.state === "closed" || s.state === "errored") return resolvedWith(undefined);
  signalAbort(s.controller.signal, reason);
  const state = s.state;
  if (state === "closed" || state === "errored") return resolvedWith(undefined);
  if (s.pendingAbortRequest !== undefined) return s.pendingAbortRequest.promise.promise;
  let wasAlreadyErroring = false;
  if (state === "erroring") {
    wasAlreadyErroring = true;
    reason = undefined;
  }
  const p = cap();
  s.pendingAbortRequest = { promise: p, reason, wasAlreadyErroring };
  if (!wasAlreadyErroring) writableStreamStartErroring(s, reason);
  return p.promise;
}

function writableStreamClose(s: any): any {
  const state = s.state;
  if (state === "closed" || state === "errored") return rejectedWith(new $TypeError("The stream is not in the writable state and cannot be closed"));
  const p = cap();
  s.closeRequest = p;
  const w = s.writer;
  if (w !== undefined && s.backpressure && state === "writable") w.ready.resolve(undefined);
  writableStreamDefaultControllerClose(s.controller);
  return p.promise;
}

function writableStreamAddWriteRequest(s: any): any {
  const p = cap();
  s.writeRequests.push(p);
  return p.promise;
}

function writableStreamDealWithRejection(s: any, e: any) {
  if (s.state === "writable") {
    writableStreamStartErroring(s, e);
    return;
  }
  writableStreamFinishErroring(s);
}

function writableStreamStartErroring(s: any, reason: any) {
  const c = s.controller;
  s.state = "erroring";
  s.storedError = reason;
  const w = s.writer;
  if (w !== undefined) writableStreamDefaultWriterEnsureReadyPromiseRejected(w, reason);
  if (!writableStreamHasOperationMarkedInFlight(s) && c.started) writableStreamFinishErroring(s);
}

function writableStreamFinishErroring(s: any) {
  s.state = "errored";
  s.controller.errorSteps();
  const e = s.storedError;
  for (const r of s.writeRequests) r.reject(e);
  s.writeRequests = [];
  if (s.pendingAbortRequest === undefined) {
    writableStreamRejectCloseAndClosedPromiseIfNeeded(s);
    return;
  }
  const ar = s.pendingAbortRequest;
  s.pendingAbortRequest = undefined;
  if (ar.wasAlreadyErroring) {
    ar.promise.reject(e);
    writableStreamRejectCloseAndClosedPromiseIfNeeded(s);
    return;
  }
  const p = s.controller.abortSteps(ar.reason);
  upon(p, () => {
    ar.promise.resolve(undefined);
    writableStreamRejectCloseAndClosedPromiseIfNeeded(s);
  }, (reason: any) => {
    ar.promise.reject(reason);
    writableStreamRejectCloseAndClosedPromiseIfNeeded(s);
  });
}

function writableStreamFinishInFlightWrite(s: any) {
  s.inFlightWriteRequest.resolve(undefined);
  s.inFlightWriteRequest = undefined;
}

function writableStreamFinishInFlightWriteWithError(s: any, e: any) {
  s.inFlightWriteRequest.reject(e);
  s.inFlightWriteRequest = undefined;
  writableStreamDealWithRejection(s, e);
}

function writableStreamFinishInFlightClose(s: any) {
  s.inFlightCloseRequest.resolve(undefined);
  s.inFlightCloseRequest = undefined;
  if (s.state === "erroring") {
    s.storedError = undefined;
    if (s.pendingAbortRequest !== undefined) {
      s.pendingAbortRequest.promise.resolve(undefined);
      s.pendingAbortRequest = undefined;
    }
  }
  s.state = "closed";
  const w = s.writer;
  if (w !== undefined) w.closed.resolve(undefined);
}

function writableStreamFinishInFlightCloseWithError(s: any, e: any) {
  s.inFlightCloseRequest.reject(e);
  s.inFlightCloseRequest = undefined;
  if (s.pendingAbortRequest !== undefined) {
    s.pendingAbortRequest.promise.reject(e);
    s.pendingAbortRequest = undefined;
  }
  writableStreamDealWithRejection(s, e);
}

function writableStreamCloseQueuedOrInFlight(s: any): boolean {
  return s.closeRequest !== undefined || s.inFlightCloseRequest !== undefined;
}

function writableStreamHasOperationMarkedInFlight(s: any): boolean {
  return s.inFlightWriteRequest !== undefined || s.inFlightCloseRequest !== undefined;
}

function writableStreamMarkCloseRequestInFlight(s: any) {
  s.inFlightCloseRequest = s.closeRequest;
  s.closeRequest = undefined;
}

function writableStreamMarkFirstWriteRequestInFlight(s: any) {
  s.inFlightWriteRequest = s.writeRequests.shift();
}

function writableStreamRejectCloseAndClosedPromiseIfNeeded(s: any) {
  if (s.closeRequest !== undefined) {
    s.closeRequest.reject(s.storedError);
    s.closeRequest = undefined;
  }
  const w = s.writer;
  if (w !== undefined) {
    w.closed.reject(s.storedError);
    markHandled(w.closed.promise);
  }
}

function writableStreamUpdateBackpressure(s: any, backpressure: boolean) {
  const w = s.writer;
  if (w !== undefined && backpressure !== s.backpressure) {
    if (backpressure) w.ready = cap();
    else w.ready.resolve(undefined);
  }
  s.backpressure = backpressure;
}

// ---------------------------------------------------------------------------------------------------------------
// WritableStreamDefaultWriter

const writerSlot = new WeakMap<object, any>();

function writerOf(o: any): any {
  const w = writerSlot.get(o);
  if (!w) illegal("WritableStreamDefaultWriter");
  return w;
}

class WritableStreamDefaultWriter {
  constructor(stream: any) {
    const s = wsSlot.get(stream);
    if (!s) throw new $TypeError("Failed to construct 'WritableStreamDefaultWriter': parameter 1 is not of type 'WritableStream'.");
    setUpWritableStreamDefaultWriter(this, s);
  }
  get closed() {
    return writerOf(this).closed.promise;
  }
  get desiredSize() {
    const w = writerOf(this);
    if (w.stream === undefined) throw new $TypeError("The writer is released");
    return writableStreamDefaultWriterGetDesiredSize(w);
  }
  get ready() {
    return writerOf(this).ready.promise;
  }
  abort(reason: any = undefined) {
    const w = writerSlot.get(this);
    if (!w) return rejectedWith(new $TypeError("Illegal invocation"));
    if (w.stream === undefined) return rejectedWith(new $TypeError("The writer is released"));
    return writableStreamAbort(w.stream, reason);
  }
  close() {
    const w = writerSlot.get(this);
    if (!w) return rejectedWith(new $TypeError("Illegal invocation"));
    const s = w.stream;
    if (s === undefined) return rejectedWith(new $TypeError("The writer is released"));
    if (writableStreamCloseQueuedOrInFlight(s)) return rejectedWith(new $TypeError("Cannot close an already-closing stream"));
    return writableStreamClose(s);
  }
  releaseLock() {
    const w = writerOf(this);
    if (w.stream === undefined) return;
    writableStreamDefaultWriterRelease(w);
  }
  write(chunk: any = undefined) {
    const w = writerSlot.get(this);
    if (!w) return rejectedWith(new $TypeError("Illegal invocation"));
    if (w.stream === undefined) return rejectedWith(new $TypeError("The writer is released"));
    return writableStreamDefaultWriterWrite(w, chunk);
  }
}
idlEnumerable(WritableStreamDefaultWriter);
setToStringTag(WritableStreamDefaultWriter, "WritableStreamDefaultWriter");

function setUpWritableStreamDefaultWriter(obj: any, s: any): any {
  if (isWritableStreamLocked(s)) throw new $TypeError("This stream has already been locked for exclusive writing by another writer");
  const w: any = { stream: s, obj, ready: undefined, closed: undefined };
  writerSlot.set(obj, w);
  s.writer = w;
  const state = s.state;
  if (state === "writable") {
    w.ready = !writableStreamCloseQueuedOrInFlight(s) && s.backpressure ? cap() : capResolved(undefined);
    w.closed = cap();
  } else if (state === "erroring") {
    w.ready = capRejected(s.storedError);
    w.closed = cap();
  } else if (state === "closed") {
    w.ready = capResolved(undefined);
    w.closed = capResolved(undefined);
  } else {
    w.ready = capRejected(s.storedError);
    w.closed = capRejected(s.storedError);
  }
  return w;
}

function acquireWritableStreamDefaultWriter(s: any): any {
  return setUpWritableStreamDefaultWriter(Object.create(WritableStreamDefaultWriter.prototype), s);
}

function writableStreamDefaultWriterCloseWithErrorPropagation(w: any): any {
  const s = w.stream;
  if (writableStreamCloseQueuedOrInFlight(s) || s.state === "closed") return resolvedWith(undefined);
  if (s.state === "errored") return rejectedWith(s.storedError);
  return writableStreamClose(s);
}

function writableStreamDefaultWriterEnsureClosedPromiseRejected(w: any, e: any) {
  if (w.closed.state === "pending") w.closed.reject(e);
  else w.closed = capRejected(e);
  markHandled(w.closed.promise);
}

function writableStreamDefaultWriterEnsureReadyPromiseRejected(w: any, e: any) {
  if (w.ready.state === "pending") w.ready.reject(e);
  else w.ready = capRejected(e);
  markHandled(w.ready.promise);
}

function writableStreamDefaultWriterGetDesiredSize(w: any): number | null {
  const s = w.stream;
  if (s.state === "errored" || s.state === "erroring") return null;
  if (s.state === "closed") return 0;
  return s.controller.strategyHWM - s.controller.queueTotalSize;
}

function writableStreamDefaultWriterRelease(w: any) {
  const s = w.stream;
  const e = new $TypeError("Writer was released and can no longer be used to monitor the stream's closedness");
  writableStreamDefaultWriterEnsureReadyPromiseRejected(w, e);
  writableStreamDefaultWriterEnsureClosedPromiseRejected(w, e);
  s.writer = undefined;
  w.stream = undefined;
}

function writableStreamDefaultWriterWrite(w: any, chunk: any): any {
  const s = w.stream;
  const c = s.controller;
  const chunkSize = writableStreamDefaultControllerGetChunkSize(c, chunk);
  if (s !== w.stream) return rejectedWith(new $TypeError("The writer is released"));
  const state = s.state;
  if (state === "errored") return rejectedWith(s.storedError);
  if (writableStreamCloseQueuedOrInFlight(s) || state === "closed") return rejectedWith(new $TypeError("The stream is closing or closed and cannot be written to"));
  if (state === "erroring") return rejectedWith(s.storedError);
  const p = writableStreamAddWriteRequest(s);
  writableStreamDefaultControllerWrite(c, chunk, chunkSize);
  return p;
}

// ---------------------------------------------------------------------------------------------------------------
// WritableStreamDefaultController

const closeSentinel = {};

class WritableStreamDefaultController {
  constructor() {
    throw new $TypeError("Illegal constructor");
  }
  get signal() {
    return controllerOf(this, "ws", "WritableStreamDefaultController").signal;
  }
  error(e: any = undefined) {
    const c = controllerOf(this, "ws", "WritableStreamDefaultController");
    if (c.stream.state !== "writable") return;
    writableStreamDefaultControllerError(c, e);
  }
}
idlEnumerable(WritableStreamDefaultController);
setToStringTag(WritableStreamDefaultController, "WritableStreamDefaultController");

function newWSControllerRecord(): any {
  const obj = Object.create(WritableStreamDefaultController.prototype);
  const c: any = { kind: "ws", obj };
  controllerSlot.set(obj, c);
  c.abortSteps = (reason: any) => {
    const r = c.abortAlgorithm(reason);
    writableStreamDefaultControllerClearAlgorithms(c);
    return r;
  };
  c.errorSteps = () => resetQueue(c);
  return c;
}

function setUpWritableStreamDefaultController(s: any, c: any, start: any, write: any, close: any, abort: any, hwm: number, size: any) {
  c.stream = s;
  s.controller = c;
  resetQueue(c);
  c.signal = newSignal();
  c.started = false;
  c.strategySizeAlgorithm = size;
  c.strategyHWM = hwm;
  c.writeAlgorithm = write;
  c.closeAlgorithm = close;
  c.abortAlgorithm = abort;
  writableStreamUpdateBackpressure(s, writableStreamDefaultControllerGetBackpressure(c));
  const startResult = start();
  upon(resolvedWith(startResult), () => {
    c.started = true;
    writableStreamDefaultControllerAdvanceQueueIfNeeded(c);
  }, (r: any) => {
    c.started = true;
    writableStreamDealWithRejection(s, r);
  });
}

function setUpWritableStreamDefaultControllerFromUnderlyingSink(s: any, sink: any, hwm: number, size: any) {
  const c = newWSControllerRecord();
  const start = getMethod(sink, "start");
  const write = getMethod(sink, "write");
  const close = getMethod(sink, "close");
  const abort = getMethod(sink, "abort");
  setUpWritableStreamDefaultController(s, c,
    () => (start ? $apply(start, sink, [c.obj]) : undefined),
    (chunk: any) => promiseCall(write, sink, [chunk, c.obj]),
    () => promiseCall(close, sink, []),
    (r: any) => promiseCall(abort, sink, [r]), hwm, size);
}

function writableStreamDefaultControllerAdvanceQueueIfNeeded(c: any) {
  const s = c.stream;
  if (!c.started) return;
  if (s.inFlightWriteRequest !== undefined) return;
  const state = s.state;
  if (state === "erroring") {
    writableStreamFinishErroring(s);
    return;
  }
  if (c.queue.length === 0) return;
  const value = peekQueueValue(c);
  if (value === closeSentinel) writableStreamDefaultControllerProcessClose(c);
  else writableStreamDefaultControllerProcessWrite(c, value);
}

function writableStreamDefaultControllerClearAlgorithms(c: any) {
  c.writeAlgorithm = undefined;
  c.closeAlgorithm = undefined;
  c.abortAlgorithm = undefined;
  c.strategySizeAlgorithm = undefined;
}

function writableStreamDefaultControllerClose(c: any) {
  enqueueValueWithSize(c, closeSentinel, 0);
  writableStreamDefaultControllerAdvanceQueueIfNeeded(c);
}

function writableStreamDefaultControllerError(c: any, e: any) {
  writableStreamDefaultControllerClearAlgorithms(c);
  writableStreamStartErroring(c.stream, e);
}

function writableStreamDefaultControllerErrorIfNeeded(c: any, e: any) {
  if (c.stream.state === "writable") writableStreamDefaultControllerError(c, e);
}

function writableStreamDefaultControllerGetBackpressure(c: any): boolean {
  return writableStreamDefaultControllerGetDesiredSize(c) <= 0;
}

function writableStreamDefaultControllerGetChunkSize(c: any, chunk: any): number {
  if (c.strategySizeAlgorithm === undefined) return 1;
  try {
    return c.strategySizeAlgorithm(chunk);
  } catch (e) {
    writableStreamDefaultControllerErrorIfNeeded(c, e);
    return 1;
  }
}

function writableStreamDefaultControllerGetDesiredSize(c: any): number {
  return c.strategyHWM - c.queueTotalSize;
}

function writableStreamDefaultControllerProcessClose(c: any) {
  const s = c.stream;
  writableStreamMarkCloseRequestInFlight(s);
  dequeueValue(c);
  const p = c.closeAlgorithm();
  writableStreamDefaultControllerClearAlgorithms(c);
  upon(p, () => writableStreamFinishInFlightClose(s), (r: any) => writableStreamFinishInFlightCloseWithError(s, r));
}

function writableStreamDefaultControllerProcessWrite(c: any, chunk: any) {
  const s = c.stream;
  writableStreamMarkFirstWriteRequestInFlight(s);
  upon(c.writeAlgorithm(chunk), () => {
    writableStreamFinishInFlightWrite(s);
    const state = s.state;
    dequeueValue(c);
    if (!writableStreamCloseQueuedOrInFlight(s) && state === "writable") {
      writableStreamUpdateBackpressure(s, writableStreamDefaultControllerGetBackpressure(c));
    }
    writableStreamDefaultControllerAdvanceQueueIfNeeded(c);
  }, (reason: any) => {
    if (s.state === "writable") writableStreamDefaultControllerClearAlgorithms(c);
    writableStreamFinishInFlightWriteWithError(s, reason);
  });
}

function writableStreamDefaultControllerWrite(c: any, chunk: any, chunkSize: number) {
  try {
    enqueueValueWithSize(c, chunk, chunkSize);
  } catch (e) {
    writableStreamDefaultControllerErrorIfNeeded(c, e);
    return;
  }
  const s = c.stream;
  if (!writableStreamCloseQueuedOrInFlight(s) && s.state === "writable") {
    writableStreamUpdateBackpressure(s, writableStreamDefaultControllerGetBackpressure(c));
  }
  writableStreamDefaultControllerAdvanceQueueIfNeeded(c);
}

// ---------------------------------------------------------------------------------------------------------------
// TransformStream

const tsSlot = new WeakMap<object, any>();

function tsOf(o: any): any {
  const s = tsSlot.get(o);
  if (!s) illegal("TransformStream");
  return s;
}

class TransformStream {
  constructor(transformer: any = undefined, writableStrategy: any = undefined, readableStrategy: any = undefined) {
    const s: any = { obj: this };
    tsSlot.set(this, s);
    if (constructingInternal) return;
    if (transformer === null) transformer = undefined;
    if (transformer !== undefined && !isObject(transformer)) throw new $TypeError("Failed to construct 'TransformStream': The provided value is not an object");
    const tr = transformer === undefined ? {} : transformer;
    const ws = convertStrategy(writableStrategy);
    const rs = convertStrategy(readableStrategy);
    if (tr.readableType !== undefined) throw new $RangeError("Invalid readableType specified");
    if (tr.writableType !== undefined) throw new $RangeError("Invalid writableType specified");
    const readableHWM = extractHighWaterMark(rs, 0);
    const readableSize = extractSizeAlgorithm(rs);
    const writableHWM = extractHighWaterMark(ws, 1);
    const writableSize = extractSizeAlgorithm(ws);
    const startPromise = cap();
    initializeTransformStream(s, startPromise.promise, writableHWM, writableSize, readableHWM, readableSize);
    setUpTransformStreamDefaultControllerFromTransformer(s, tr);
    const start = getMethod(tr, "start");
    startPromise.resolve(start ? $apply(start, tr, [s.controller.obj]) : undefined);
  }
  get readable() {
    return tsOf(this).readable.obj;
  }
  get writable() {
    return tsOf(this).writable.obj;
  }
}
idlEnumerable(TransformStream);
setToStringTag(TransformStream, "TransformStream");

function createTransformStream(transform: any, flush: any, cancel?: any, readableHWM = 0): any {
  const obj = internalNew(TransformStream);
  const s = tsOf(obj);
  const startPromise = cap();
  initializeTransformStream(s, startPromise.promise, 1, () => 1, readableHWM, () => 1);
  const c = newTSControllerRecord();
  setUpTransformStreamDefaultController(s, c, transform, flush, cancel || (() => resolvedWith(undefined)));
  startPromise.resolve(undefined);
  return s;
}

function initializeTransformStream(s: any, startPromise: any, writableHWM: number, writableSize: any, readableHWM: number, readableSize: any) {
  const start = () => startPromise;
  s.writable = createWritableStream(start,
    (chunk: any) => transformStreamDefaultSinkWriteAlgorithm(s, chunk),
    () => transformStreamDefaultSinkCloseAlgorithm(s),
    (reason: any) => transformStreamDefaultSinkAbortAlgorithm(s, reason), writableHWM, writableSize);
  s.readable = createReadableStream(start,
    () => transformStreamDefaultSourcePullAlgorithm(s),
    (reason: any) => transformStreamDefaultSourceCancelAlgorithm(s, reason), readableHWM, readableSize);
  s.backpressure = undefined;
  s.backpressureChangePromise = undefined;
  transformStreamSetBackpressure(s, true);
  s.controller = undefined;
}

function transformStreamError(s: any, e: any) {
  readableStreamDefaultControllerError(s.readable.controller, e);
  transformStreamErrorWritableAndUnblockWrite(s, e);
}

function transformStreamErrorWritableAndUnblockWrite(s: any, e: any) {
  transformStreamDefaultControllerClearAlgorithms(s.controller);
  writableStreamDefaultControllerErrorIfNeeded(s.writable.controller, e);
  transformStreamUnblockWrite(s);
}

function transformStreamUnblockWrite(s: any) {
  if (s.backpressure) transformStreamSetBackpressure(s, false);
}

function transformStreamSetBackpressure(s: any, backpressure: boolean) {
  if (s.backpressureChangePromise !== undefined) s.backpressureChangePromise.resolve(undefined);
  s.backpressureChangePromise = cap();
  s.backpressure = backpressure;
}

class TransformStreamDefaultController {
  constructor() {
    throw new $TypeError("Illegal constructor");
  }
  get desiredSize() {
    const c = controllerOf(this, "ts", "TransformStreamDefaultController");
    return readableStreamDefaultControllerGetDesiredSize(c.stream.readable.controller);
  }
  enqueue(chunk: any = undefined) {
    transformStreamDefaultControllerEnqueue(controllerOf(this, "ts", "TransformStreamDefaultController"), chunk);
  }
  error(reason: any = undefined) {
    transformStreamError(controllerOf(this, "ts", "TransformStreamDefaultController").stream, reason);
  }
  terminate() {
    transformStreamDefaultControllerTerminate(controllerOf(this, "ts", "TransformStreamDefaultController"));
  }
}
idlEnumerable(TransformStreamDefaultController);
setToStringTag(TransformStreamDefaultController, "TransformStreamDefaultController");

function newTSControllerRecord(): any {
  const obj = Object.create(TransformStreamDefaultController.prototype);
  const c: any = { kind: "ts", obj };
  controllerSlot.set(obj, c);
  return c;
}

function setUpTransformStreamDefaultController(s: any, c: any, transform: any, flush: any, cancel: any) {
  c.stream = s;
  s.controller = c;
  c.transformAlgorithm = transform;
  c.flushAlgorithm = flush;
  c.cancelAlgorithm = cancel;
  c.finishPromise = undefined;
}

function setUpTransformStreamDefaultControllerFromTransformer(s: any, tr: any) {
  const c = newTSControllerRecord();
  const transform = getMethod(tr, "transform");
  const flush = getMethod(tr, "flush");
  const cancel = getMethod(tr, "cancel");
  const transformAlgorithm = transform
    ? (chunk: any) => promiseCall(transform, tr, [chunk, c.obj])
    : (chunk: any) => {
        try {
          transformStreamDefaultControllerEnqueue(c, chunk);
          return resolvedWith(undefined);
        } catch (e) {
          return rejectedWith(e);
        }
      };
  setUpTransformStreamDefaultController(s, c, transformAlgorithm,
    () => promiseCall(flush, tr, [c.obj]),
    (reason: any) => promiseCall(cancel, tr, [reason]));
}

function transformStreamDefaultControllerClearAlgorithms(c: any) {
  c.transformAlgorithm = undefined;
  c.flushAlgorithm = undefined;
  c.cancelAlgorithm = undefined;
}

function transformStreamDefaultControllerEnqueue(c: any, chunk: any) {
  const s = c.stream;
  const rc = s.readable.controller;
  if (!readableStreamDefaultControllerCanCloseOrEnqueue(rc)) throw new $TypeError("Readable side is not in a state that permits enqueue");
  try {
    readableStreamDefaultControllerEnqueue(rc, chunk);
  } catch (e) {
    transformStreamErrorWritableAndUnblockWrite(s, e);
    throw s.readable.storedError;
  }
  const backpressure = readableStreamDefaultControllerHasBackpressure(rc);
  if (backpressure !== s.backpressure) transformStreamSetBackpressure(s, true);
}

function transformStreamDefaultControllerPerformTransform(c: any, chunk: any): any {
  return then(c.transformAlgorithm(chunk), undefined, (r: any) => {
    transformStreamError(c.stream, r);
    throw r;
  });
}

function transformStreamDefaultControllerTerminate(c: any) {
  const s = c.stream;
  readableStreamDefaultControllerClose(s.readable.controller);
  transformStreamErrorWritableAndUnblockWrite(s, new $TypeError("TransformStream terminated"));
}

function transformStreamDefaultSinkWriteAlgorithm(s: any, chunk: any): any {
  const c = s.controller;
  if (s.backpressure) {
    return then(s.backpressureChangePromise.promise, () => {
      const w = s.writable;
      if (w.state === "erroring") throw w.storedError;
      return transformStreamDefaultControllerPerformTransform(c, chunk);
    });
  }
  return transformStreamDefaultControllerPerformTransform(c, chunk);
}

function transformStreamDefaultSinkAbortAlgorithm(s: any, reason: any): any {
  const c = s.controller;
  if (c.finishPromise !== undefined) return c.finishPromise.promise;
  const r = s.readable;
  c.finishPromise = cap();
  const p = c.cancelAlgorithm(reason);
  transformStreamDefaultControllerClearAlgorithms(c);
  upon(p, () => {
    if (r.state === "errored") c.finishPromise.reject(r.storedError);
    else {
      readableStreamDefaultControllerError(r.controller, reason);
      c.finishPromise.resolve(undefined);
    }
  }, (e: any) => {
    readableStreamDefaultControllerError(r.controller, e);
    c.finishPromise.reject(e);
  });
  return c.finishPromise.promise;
}

function transformStreamDefaultSinkCloseAlgorithm(s: any): any {
  const c = s.controller;
  if (c.finishPromise !== undefined) return c.finishPromise.promise;
  const r = s.readable;
  c.finishPromise = cap();
  const p = c.flushAlgorithm();
  transformStreamDefaultControllerClearAlgorithms(c);
  upon(p, () => {
    if (r.state === "errored") c.finishPromise.reject(r.storedError);
    else {
      readableStreamDefaultControllerClose(r.controller);
      c.finishPromise.resolve(undefined);
    }
  }, (e: any) => {
    readableStreamDefaultControllerError(r.controller, e);
    c.finishPromise.reject(e);
  });
  return c.finishPromise.promise;
}

function transformStreamDefaultSourcePullAlgorithm(s: any): any {
  transformStreamSetBackpressure(s, false);
  return s.backpressureChangePromise.promise;
}

function transformStreamDefaultSourceCancelAlgorithm(s: any, reason: any): any {
  const c = s.controller;
  if (c.finishPromise !== undefined) return c.finishPromise.promise;
  const w = s.writable;
  c.finishPromise = cap();
  const p = c.cancelAlgorithm(reason);
  transformStreamDefaultControllerClearAlgorithms(c);
  upon(p, () => {
    if (w.state === "errored") c.finishPromise.reject(w.storedError);
    else {
      writableStreamDefaultControllerErrorIfNeeded(w.controller, reason);
      transformStreamUnblockWrite(s);
      c.finishPromise.resolve(undefined);
    }
  }, (e: any) => {
    writableStreamDefaultControllerErrorIfNeeded(w.controller, e);
    transformStreamUnblockWrite(s);
    c.finishPromise.reject(e);
  });
  return c.finishPromise.promise;
}

// ---------------------------------------------------------------------------------------------------------------
// The queuing strategies

const byteLengthSize = function size(chunk: any) {
  return chunk.byteLength;
};
const countSize = function size() {
  return 1;
};

class ByteLengthQueuingStrategy {
  #hwm: number;
  constructor(init: any) {
    if (!isObject(init) || init.highWaterMark === undefined) throw new $TypeError("Failed to construct 'ByteLengthQueuingStrategy': required member highWaterMark is undefined.");
    this.#hwm = Number(init.highWaterMark);
  }
  get highWaterMark() {
    if (!(#hwm in this)) illegal("ByteLengthQueuingStrategy");
    return this.#hwm;
  }
  get size() {
    if (!(#hwm in this)) illegal("ByteLengthQueuingStrategy");
    return byteLengthSize;
  }
}
idlEnumerable(ByteLengthQueuingStrategy);
setToStringTag(ByteLengthQueuingStrategy, "ByteLengthQueuingStrategy");

class CountQueuingStrategy {
  #hwm: number;
  constructor(init: any) {
    if (!isObject(init) || init.highWaterMark === undefined) throw new $TypeError("Failed to construct 'CountQueuingStrategy': required member highWaterMark is undefined.");
    this.#hwm = Number(init.highWaterMark);
  }
  get highWaterMark() {
    if (!(#hwm in this)) illegal("CountQueuingStrategy");
    return this.#hwm;
  }
  get size() {
    if (!(#hwm in this)) illegal("CountQueuingStrategy");
    return countSize;
  }
}
idlEnumerable(CountQueuingStrategy);
setToStringTag(CountQueuingStrategy, "CountQueuingStrategy");

// readAllBytes: a stream's bytes to its end (a Uint8Array chunk each; else a TypeError), by a default reader. The Bun host
// (host.bun, JS10.16) takes Bun's chunks too, as Bun's body consumers do: any ArrayBuffer or view, and strings, UTF-8
// encoded for the bytes; asText gives the text, the byte runs decoded by one UTF-8 decoder (its BOM at the start alone) and
// each string chunk kept as it is but one leading U+FEFF (Bun's readableStreamToText and Response's text()).
function readAllBytes(s: any, asText = false): any {
  directWhole(s);
  const reader = acquireReadableStreamDefaultReader(s);
  const parts: any[] = [];
  const c = cap();
  const finish = () => {
    if (!asText) {
      const bytes: Uint8Array[] = [];
      for (const p of parts) bytes.push(typeof p === "string" ? utf8Encode(p) : p);
      return concatBytes(bytes);
    }
    const dec = new Utf8State(false);
    let out = "", start = true;
    for (const p of parts) {
      if (typeof p === "string") {
        out += p.charCodeAt(0) === 0xfeff ? p.slice(1) : p;
        continue;
      }
      let b = p;
      if (start && b.length > 0) {
        start = false;
        if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) b = b.subarray(3);
      }
      if (b.length > 0) out += dec.decode(b, false);
    }
    return out + dec.decode(new $Uint8Array(0), true);
  };
  // a read the queue answers at once calls step again at once: the calls are a loop, not a recursion as deep as the queue
  let running = false, again = false;
  const step = () => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    do {
      again = false;
      stepRead();
    } while (again);
    running = false;
  };
  const stepRead = () => {
    readableStreamDefaultReaderRead(reader, {
      chunk: (chunk: any) => {
        if (host.bun && !(chunk instanceof $Uint8Array)) {
          if (typeof chunk === "string") {
            parts.push(chunk);
            step();
            return;
          }
          if (isBufferSource(chunk)) {
            // a copy of its bytes; a detached one holds none (JS11.4o)
            parts.push(bytesView(chunk).slice());
            step();
            return;
          }
        }
        if (!(chunk instanceof $Uint8Array)) {
          const e = new $TypeError("Received non-Uint8Array chunk");
          // the source's cancel settles on its own (a rejection of it is no unhandled one); a Bun body of an async iterable
          // whose return() throws has that error replace the consumer's, as for await's does (JS11.4 D2,
          // async-iterator-stream.test.ts)
          s.cancelThrew = undefined;
          markHandled(readableStreamCancel(s, e));
          c.reject(host.bun && s.cancelThrew !== undefined ? s.cancelThrew.e : e);
          return;
        }
        parts.push(new $Uint8Array(chunk));
        step();
      },
      // the whole body past what one buffer may hold (jsi's ArrayBuffer bound) rejects the read with that RangeError, never
      // leaves it pending (JS11.4 QD: fetch-gzip.test.ts's 1 GiB body hung)
      close: () => {
        let v: any;
        try {
          v = finish();
        } catch (e) {
          c.reject(e);
          return;
        }
        c.resolve(v);
      },
      error: (e: any) => c.reject(e),
    });
  };
  step();
  return c.promise;
}

exported("ReadableStream", ReadableStream);
exported("ReadableStreamDefaultReader", ReadableStreamDefaultReader);
exported("ReadableStreamBYOBReader", ReadableStreamBYOBReader);
exported("ReadableStreamDefaultController", ReadableStreamDefaultController);
exported("ReadableByteStreamController", ReadableByteStreamController);
exported("ReadableStreamBYOBRequest", ReadableStreamBYOBRequest);
exported("WritableStream", WritableStream);
exported("WritableStreamDefaultWriter", WritableStreamDefaultWriter);
exported("WritableStreamDefaultController", WritableStreamDefaultController);
exported("TransformStream", TransformStream);
// the Bun host's seam (JS10.16): a ReadableStream's state, disturbed and locked, for node:stream's isReadable, isErrored and
// isDisturbed and Bun.inspect (undefined for anything else)
exported("$readableStreamWatch", (o: any, cb: any) => {
  const s = rsSlot.get(o);
  if (s.state !== "readable") {
    queueTask(() => (s.state === "errored" ? cb(s.storedError) : cb()));
    return;
  }
  (s.watchers ??= []).push(cb);
});
exported("$readableStreamState", (o: any) => {
  const s = isObject(o) ? rsSlot.get(o) : undefined;
  return s ? { state: s.state, disturbed: s.disturbed, locked: s.reader !== undefined } : undefined;
});
// Bun's and Node's inspection of the streams (the Bun host's alone, JS10.16): util.inspect.custom on ReadableStream and
// WritableStream, their locked and state (and supportsBYOB), as Bun prints them
if (host.bun) {
  const custom = $Symbol.for("nodejs.util.inspect.custom");
  $defineProperty(ReadableStream.prototype, custom, {
    value: function (this: any, depth: any) {
      const s = isObject(this) ? rsSlot.get(this) : undefined;
      if (!s || depth < 0) return this;
      const byob = s.controller !== undefined && s.controller.kind === "byte";
      return "ReadableStream { locked: " + (s.reader !== undefined) + ", state: '" + s.state + "', supportsBYOB: " + byob + " }";
    },
    writable: true, configurable: true,
  });
  $defineProperty(WritableStream.prototype, custom, {
    value: function (this: any, depth: any) {
      const s = isObject(this) ? wsSlot.get(this) : undefined;
      if (!s || depth < 0) return this;
      return "WritableStream { locked: " + (s.writer !== undefined) + ", state: '" + s.state + "' }";
    },
    writable: true, configurable: true,
  });
}
// the rest of the streams' inspection (Node's customInspect: the name and the data as util.inspect shows an object one level
// less deep); a receiver that is not the class's instance gets itself back, as Node's does for these
function inspectData(self: any, name: string, depth: any, options: any, inspect: any, build: () => any): any {
  if (depth < 0) return self;
  let data: any;
  try {
    data = build();
  } catch (_e) {
    return self;
  }
  if (data === undefined || typeof inspect !== "function") return self;
  const opts: any = { ...options };
  opts.depth = opts.depth === null || opts.depth === undefined ? null : opts.depth - 1;
  return name + " " + inspect(data, opts);
}
if (host.bun) {
  const custom = $Symbol.for("nodejs.util.inspect.custom");
  const define = (C: any, name: string, build: (self: any) => any) => {
    $defineProperty(C.prototype, custom, {
      value: function (this: any, depth: any, options: any, inspect: any) {
        return inspectData(this, name, depth, options, inspect, () => build(this));
      },
      writable: true, configurable: true,
    });
  };
  define(ReadableStreamDefaultReader, "ReadableStreamDefaultReader", (o) => {
    const r = readerSlot.get(o);
    return r && r.kind === "default" ? { stream: r.stream === undefined ? undefined : r.stream.obj, readRequests: r.readRequests.length, close: r.closed.promise } : undefined;
  });
  define(ReadableStreamBYOBReader, "ReadableStreamBYOBReader", (o) => {
    const r = readerSlot.get(o);
    return r && r.kind === "byob" ? { stream: r.stream === undefined ? undefined : r.stream.obj, readIntoRequests: r.readIntoRequests.length, close: r.closed.promise } : undefined;
  });
  define(ReadableStreamBYOBRequest, "ReadableStreamBYOBRequest", (o) => {
    const q = controllerSlot.get(o);
    return q && q.kind === "byobRequest" ? { view: q.view, controller: q.controller === undefined ? undefined : q.controller.obj } : undefined;
  });
  define(WritableStreamDefaultWriter, "WritableStreamDefaultWriter", (o) => {
    const w = writerSlot.get(o);
    return w ? { stream: w.stream === undefined ? undefined : w.stream.obj, close: w.closed.promise, ready: w.ready.promise, desiredSize: w.stream === undefined ? null : writableStreamDefaultWriterGetDesiredSize(w) } : undefined;
  });
  define(WritableStreamDefaultController, "WritableStreamDefaultController", (o) => {
    const c = controllerSlot.get(o);
    return c && c.kind === "ws" ? { stream: c.stream.obj } : undefined;
  });
  define(TransformStream, "TransformStream", (o) => {
    const t = tsSlot.get(o);
    return t && t.readable ? { readable: t.readable.obj, writable: t.writable.obj, backpressure: t.backpressure } : undefined;
  });
  define(TransformStreamDefaultController, "TransformStreamDefaultController", (o) => {
    const c = controllerSlot.get(o);
    return c && c.kind === "ts" ? { stream: c.stream.obj } : undefined;
  });
  for (const [C, n] of [[ByteLengthQueuingStrategy, "ByteLengthQueuingStrategy"], [CountQueuingStrategy, "CountQueuingStrategy"]] as any[]) {
    define(C, n, (o) => ({ highWaterMark: o.highWaterMark }));
  }
}
// Bun's consumers on ReadableStream itself (the Bun host's alone, JS10.16; Bun's docs/runtime/streams.mdx): text, json,
// bytes, arrayBuffer and blob read the stream to its end; a stream already locked or disturbed is a rejection,
// ERR_INVALID_STATE
if (host.bun) {
  const used = () => {
    const e: any = new $TypeError("ReadableStream has already been used");
    e.code = "ERR_INVALID_STATE";
    return rejectedWith(e);
  };
  const consume = (o: any, asText: boolean, f: (v: any) => any) => {
    const s = rsSlot.get(o);
    if (!s) return rejectedWith(new $TypeError("Illegal invocation: not a ReadableStream"));
    if (s.reader !== undefined || s.disturbed) return used();
    try {
      return then(readAllBytes(s, asText), f);
    } catch (e) {
      return rejectedWith(e);
    }
  };
  const methods: Record<string, any> = {
    text() {
      return consume(this, true, (t: string) => t);
    },
    json() {
      return consume(this, true, (t: string) => JSON.parse(t));
    },
    bytes() {
      return consume(this, false, (b: Uint8Array) => b);
    },
    arrayBuffer() {
      return consume(this, false, (b: Uint8Array) => (b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? b.buffer : b.slice().buffer));
    },
    blob() {
      return consume(this, false, (b: Uint8Array) => newBlob(b, ""));
    },
  };
  for (const k of Object.keys(methods)) {
    if (!Object.prototype.hasOwnProperty.call(ReadableStream.prototype, k)) {
      $defineProperty(ReadableStream.prototype, k, { value: methods[k], writable: true, enumerable: false, configurable: true });
    }
  }
}
// Bun's readMany (the Bun host's alone, JS10.16): a read, then every chunk the queue already holds, {done, value: chunks, size}
if (host.bun) {
  $defineProperty(ReadableStreamDefaultReader.prototype, "readMany", {
    value: function readMany(this: any) {
      const r = readerSlot.get(this);
      if (!r || r.kind !== "default") return rejectedWith(new $TypeError("Illegal invocation"));
      if (r.stream === undefined) return rejectedWith(new $TypeError("The reader is released"));
      const c = cap();
      readableStreamDefaultReaderRead(r, {
        // the drain a microtask later: what the same pull enqueued after the chunk that fulfilled the read comes along
        chunk: (v: any) => then(resolvedWith(undefined), () => {
          const out = [v];
          let more = true;
          while (more && r.stream !== undefined && r.stream.controller.queue !== undefined && r.stream.controller.queue.length > 0) {
            readableStreamDefaultReaderRead(r, {
              chunk: (w: any) => out.push(w),
              close: () => (more = false),
              error: () => (more = false),
            });
          }
          c.resolve({ done: false, value: out, size: out.length });
        }),
        close: () => c.resolve({ done: true, value: [], size: 0 }),
        error: (e: any) => c.reject(e),
      });
      return c.promise;
    },
    writable: true, configurable: true,
  });
}
exported("TransformStreamDefaultController", TransformStreamDefaultController);
exported("ByteLengthQueuingStrategy", ByteLengthQueuingStrategy);
exported("CountQueuingStrategy", CountQueuingStrategy);
