// The global performance (doc/js/SPEC.md §17.2's JS10.14): W3C's High Resolution Time (Performance's now, timeOrigin and
// toJSON) and User Timing (mark, measure, the entries and their clears), with Resource Timing's buffer members as no-ops (a
// Bun process loads no resources). The clock is Bun.nanoseconds' (the virtual clock's milliseconds since the start plus the
// real time spent, §17.4), so now() is monotonic and timeOrigin is the start's Date.now(). Arbace's own, from the
// specifications.

const nanos = (): number => (globalThis as any).Bun.nanoseconds();
const origin = Date.now() - nanos() / 1e6;
const illegal = (): never => {
  const e: any = new TypeError("Illegal constructor");
  e.code = "ERR_ILLEGAL_CONSTRUCTOR";
  throw e;
};
let constructing = false;

export class PerformanceEntry {
  #name: string;
  #type: string;
  #start: number;
  #duration: number;
  constructor(name: string, type: string, start: number, duration: number) {
    if (!constructing) illegal();
    this.#name = name;
    this.#type = type;
    this.#start = start;
    this.#duration = duration;
  }
  get name(): string {
    return this.#name;
  }
  get entryType(): string {
    return this.#type;
  }
  get startTime(): number {
    return this.#start;
  }
  get duration(): number {
    return this.#duration;
  }
  toJSON(): any {
    return { name: this.name, entryType: this.entryType, startTime: this.startTime, duration: this.duration, detail: (this as any).detail };
  }
}

export class PerformanceMark extends PerformanceEntry {
  #detail: any;
  constructor(name: any, options?: any) {
    if (arguments.length === 0) throw new TypeError("PerformanceMark constructor requires at least 1 argument");
    const was = constructing;
    constructing = true;
    try {
      const start = options?.startTime !== undefined ? Number(options.startTime) : now();
      if (!(start >= 0)) throw new TypeError("The startTime of a mark must not be negative");
      super(String(name), "mark", start, 0);
    } finally {
      constructing = was;
    }
    this.#detail = options?.detail === undefined ? null : structuredClone(options.detail);
  }
  get detail(): any {
    return this.#detail;
  }
}

export class PerformanceMeasure extends PerformanceEntry {
  #detail: any;
  constructor(name: string, start: number, duration: number, detail: any) {
    super(name, "measure", start, duration);
    this.#detail = detail;
  }
  get detail(): any {
    return this.#detail;
  }
}

function now(): number {
  return nanos() / 1e6;
}

let entries: PerformanceEntry[] = [];

// a mark's time: a number as it is, a name the latest mark of the name's
function markTime(perf: Performance, v: any): number {
  if (typeof v === "number") return v;
  const name = String(v);
  for (let k = entries.length - 1; k >= 0; k--) if (entries[k].entryType === "mark" && entries[k].name === name) return entries[k].startTime;
  const e: any = new SyntaxError("The mark '" + name + "' does not exist.");
  void perf;
  throw e;
}

export class Performance extends ((globalThis as any).EventTarget ?? Object) {
  #onfull: any = null;
  constructor() {
    if (!constructing) illegal();
    super();
  }
  now(): number {
    return now();
  }
  get timeOrigin(): number {
    return origin;
  }
  toJSON(): any {
    return { timeOrigin: this.timeOrigin };
  }
  mark(name: any, options?: any): PerformanceMark {
    const m = new PerformanceMark(name, options);
    entries.push(m);
    return m;
  }
  measure(name: any, startOrOptions?: any, endMark?: any): PerformanceMeasure {
    let start = 0;
    let end = now();
    let detail: any = null;
    if (startOrOptions !== null && typeof startOrOptions === "object") {
      const o = startOrOptions;
      if (o.start !== undefined) start = markTime(this, o.start);
      if (o.end !== undefined) end = markTime(this, o.end);
      else if (o.duration !== undefined && o.start !== undefined) end = start + Number(o.duration);
      if (o.duration !== undefined && o.end !== undefined && o.start === undefined) start = end - Number(o.duration);
      if (o.detail !== undefined) detail = structuredClone(o.detail);
    } else if (startOrOptions !== undefined) start = markTime(this, startOrOptions);
    if (endMark !== undefined) end = markTime(this, endMark);
    constructing = true;
    let m: PerformanceMeasure;
    try {
      m = new PerformanceMeasure(String(name), start, end - start, detail);
    } finally {
      constructing = false;
    }
    entries.push(m);
    return m;
  }
  getEntries(): PerformanceEntry[] {
    return entries.slice().sort((a, b) => a.startTime - b.startTime);
  }
  getEntriesByType(type: any): PerformanceEntry[] {
    const t = String(type);
    return this.getEntries().filter(e => e.entryType === t);
  }
  getEntriesByName(name: any, type?: any): PerformanceEntry[] {
    const n = String(name);
    return this.getEntries().filter(e => e.name === n && (type === undefined || e.entryType === String(type)));
  }
  clearMarks(name?: any): void {
    entries = entries.filter(e => e.entryType !== "mark" || (name !== undefined && e.name !== String(name)));
  }
  clearMeasures(name?: any): void {
    entries = entries.filter(e => e.entryType !== "measure" || (name !== undefined && e.name !== String(name)));
  }
  clearResourceTimings(): void {}
  setResourceTimingBufferSize(_size: any): void {}
  get onresourcetimingbufferfull(): any {
    return this.#onfull;
  }
  set onresourcetimingbufferfull(v: any) {
    this.#onfull = typeof v === "function" || (v !== null && typeof v === "object") ? v : null;
  }
}

constructing = true;
export const performance = new Performance();
constructing = false;
Object.defineProperty(Performance.prototype, Symbol.toStringTag, { value: "Performance", configurable: true });

export default { performance, Performance, PerformanceEntry, PerformanceMark, PerformanceMeasure };
