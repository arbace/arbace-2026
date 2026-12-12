// The install: each class a global of the realm (writable, configurable, not enumerable, as Web IDL's interface objects),
// but those the host keeps its own (host.skip); the classes returned, for the host.
// URLSearchParams' inspection (the Bun host's alone), Node's: its pairs as "key => value"
if (host.bun) {
  $defineProperty(URLSearchParams.prototype, $Symbol.for("nodejs.util.inspect.custom"), {
    value: function (this: any, depth: any, options: any, inspect: any) {
      const p = isObject(this) ? paramsSlot.get(this) : undefined;
      if (!p) throw new $TypeError("Value of \"this\" must be of type URLSearchParams");
      if (typeof inspect !== "function") return this;
      if (typeof depth === "number" && depth < 0) return options && options.stylize ? options.stylize("[Object]", "special") : "[Object]";
      const inner: any = { ...options };
      if (depth !== null) inner.depth = depth - 1;
      const output = p.list.map(([k, v]: [string, string]) => inspect(k, inner) + " => " + inspect(v, inner));
      const length = output.reduce((n: number, s: string) => n + s.length + 2, -2);
      const name = this.constructor.name;
      if (length > ((options && options.breakLength) || 80)) return name + " {\n  " + output.join(",\n  ") + " }";
      return output.length > 0 ? name + " { " + output.join(", ") + " }" : name + " {}";
    },
    writable: true, configurable: true,
  });
}
// Bun's globalThis is an EventTarget: addEventListener, removeEventListener and dispatchEvent as globals (the realm's global the
// target; EventTarget's methods take an undefined `this` as the global)
if (host.bun) {
  const et: any = EventTarget.prototype;
  for (const name of ["addEventListener", "removeEventListener", "dispatchEvent"]) {
    const f: any = et[name];
    const g: any = { [name](this: any, ...args: any[]) { return f.apply(host.global, args); } }[name];
    $defineProperty(g, "length", { value: f.length, configurable: true });
    exported(name, g);
  }
}
// Worker, parked (the survey's §10.2, "until agents are solid"): the Bun host's global refuses by name when constructed, as
// node:worker_threads' Worker does (JS11.4k)
if (host.bun) {
  class Worker {
    constructor() {
      const e: any = new Error("Arbace's Bun layer does not provide Worker (parked: survey §10.2, Worker)");
      e.code = "ERR_BUILTIN_NOT_PROVIDED";
      throw e;
    }
  }
  exported("Worker", Worker);
}
{
  const skip = new Set(host.skip);
  for (const name of Object.keys(exportsObject)) {
    if (!skip.has(name) && !name.startsWith("$")) {
      $defineProperty(host.global, name, { value: exportsObject[name], writable: true, enumerable: false, configurable: true });
    }
  }
}
return exportsObject;
