// HTML's MessageEvent and BroadcastChannel within one process (one agent): a message posted on a channel is serialized
// once (structured clone), then for each other open channel of the same name, in creation order, a task is queued that
// deserializes it (each receiver its own copy) and fires a message event; a message that cannot be cloned throws
// DataCloneError at postMessage; a closed channel refuses postMessage with InvalidStateError and receives nothing.

class MessageEvent extends Event {
  #data: any;
  #origin: string;
  #lastEventId: string;
  #source: any;
  #ports: any[];
  constructor(type: any, init: any = undefined) {
    if (arguments.length === 0) throw new $TypeError("Failed to construct 'MessageEvent': 1 argument required, but only 0 present.");
    super(type, init);
    const i = init || {};
    this.#data = i.data === undefined ? null : i.data;
    this.#origin = i.origin === undefined ? "" : toUSVString(i.origin);
    this.#lastEventId = i.lastEventId === undefined ? "" : toDOMString(i.lastEventId);
    this.#source = i.source === undefined ? null : i.source;
    this.#ports = i.ports === undefined ? [] : [...i.ports];
    Object.freeze(this.#ports);
  }
  get data() {
    if (!(#data in this)) illegal("MessageEvent");
    return this.#data;
  }
  get origin() {
    if (!(#data in this)) illegal("MessageEvent");
    return this.#origin;
  }
  get lastEventId() {
    if (!(#data in this)) illegal("MessageEvent");
    return this.#lastEventId;
  }
  get source() {
    if (!(#data in this)) illegal("MessageEvent");
    return this.#source;
  }
  get ports() {
    if (!(#data in this)) illegal("MessageEvent");
    return this.#ports;
  }
}
idlEnumerable(MessageEvent);
setToStringTag(MessageEvent, "MessageEvent");

// the channels of the process in creation order: {obj, name, closed}
const channels: any[] = [];
const channelSlot = new WeakMap<object, any>();

function channelOf(o: any): any {
  const c = channelSlot.get(o);
  if (!c) illegal("BroadcastChannel");
  return c;
}

class BroadcastChannel extends EventTarget {
  constructor(name: any) {
    if (arguments.length === 0) throw new $TypeError("Failed to construct 'BroadcastChannel': 1 argument required, but only 0 present.");
    super();
    const c = { obj: this, name: toDOMString(name), closed: false };
    channelSlot.set(this, c);
    channels.push(c);
  }
  get name() {
    return channelOf(this).name;
  }
  postMessage(message: any) {
    const c = channelOf(this);
    if (arguments.length === 0) throw new $TypeError("Failed to execute 'postMessage' on 'BroadcastChannel': 1 argument required, but only 0 present.");
    if (c.closed) throw domException("Failed to execute 'postMessage' on 'BroadcastChannel': Channel is closed", "InvalidStateError");
    const serialized = structuredCloneInternal(message);
    const origin = host.origin ? host.origin() : "";
    for (const d of channels) {
      if (d === c || d.closed || d.name !== c.name) continue;
      queueMacrotask(() => {
        if (d.closed) return;
        let data: any;
        try {
          data = structuredCloneInternal(serialized);
        } catch {
          fire(d.obj, "messageerror", { origin }, MessageEvent);
          return;
        }
        fire(d.obj, "message", { data, origin }, MessageEvent);
      });
    }
  }
  close() {
    const c = channelOf(this);
    if (c.closed) return;
    c.closed = true;
    const i = channels.indexOf(c);
    if (i >= 0) channels.splice(i, 1);
  }
  // Node's and Bun's: a channel keeps no event loop alive here (no I/O is ever outstanding), so ref and unref change nothing
  ref() {
    channelOf(this);
    return this;
  }
  unref() {
    channelOf(this);
    return this;
  }
}
defineHandler(BroadcastChannel, "message");
defineHandler(BroadcastChannel, "messageerror");
idlEnumerable(BroadcastChannel);
setToStringTag(BroadcastChannel, "BroadcastChannel");

exported("MessageEvent", MessageEvent);
exported("BroadcastChannel", BroadcastChannel);
