// node:trace_events (trace_events.md): createTracing and getEnabledCategories over a record of the categories enabled by the Tracing
// objects; no trace is written (the sandbox has no trace file: Node's own build without tracing answers
// ERR_TRACE_EVENTS_UNAVAILABLE). Arbace's own, from the documentation.
import { argType, nodeError } from "arbace:layer/internal/errors";
import { inspect } from "arbace:layer/internal/inspect";

const enabledBy = new Map<Tracing, string[]>();

// the state sits in symbol-keyed own properties, as Node's Tracing keeps it: an instance shows as [Tracing] past the depth option
const kCategories = Symbol("kCategories");
const kEnabled = Symbol("kEnabled");
class Tracing {
  [kCategories]: string[];
  [kEnabled]: boolean;
  constructor(categories: string[]) {
    this[kCategories] = categories;
    this[kEnabled] = false;
  }
  get enabled(): boolean {
    return this[kEnabled];
  }
  get categories(): string {
    return this[kCategories].join(",");
  }
  enable(): void {
    if (this[kEnabled]) return;
    this[kEnabled] = true;
    enabledBy.set(this, this[kCategories]);
  }
  disable(): void {
    if (!this[kEnabled]) return;
    this[kEnabled] = false;
    enabledBy.delete(this);
  }
  [inspect.custom](depth: any, opts: any): any {
    if (typeof depth === "number" && depth < 0) return this;
    const obj = { enabled: this.enabled, categories: this.categories };
    return this.constructor.name + " " + inspect(obj, { ...opts, depth: opts.depth === null ? null : opts.depth - 1 });
  }
}

export function createTracing(options: any): Tracing {
  if (typeof options !== "object" || options === null) throw argType("options", "of type object", options);
  const categories = options.categories;
  if (!Array.isArray(categories)) throw argType("options.categories", "an instance of Array", categories);
  if (categories.length === 0) throw nodeError(TypeError, "ERR_TRACE_EVENTS_CATEGORY_REQUIRED", "At least one category is required");
  for (const c of categories) if (typeof c !== "string") throw argType("options.categories[0]", "of type string", c);
  return new Tracing(categories.slice());
}

export function getEnabledCategories(): string | undefined {
  const all = new Set<string>();
  for (const cs of enabledBy.values()) for (const c of cs) all.add(c);
  return all.size === 0 ? undefined : [...all].join(",");
}

export default { createTracing, getEnabledCategories };
