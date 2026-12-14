// bun:internal-for-testing's exposedInternals (JS11.4): Bun's `exposedInternals[id]`, the internal modules of its runtime that
// its tests reach by name ("internal/validators", "internal/fixed_queue", ...). One entry per internal module, each in a block
// of its own below so a slice that provides another adds its block and its line in `exposedInternals` without touching these.
// Arbace's own, from the statements of the tests that read them (Node's lib/internal/validators.js's documented behaviour).
import { argType } from "arbace:layer/internal/errors";
import { FixedQueue } from "arbace:layer/internal/fixed_queue";

// ---- internal/validators ----
const kValidateObjectNone = 0;
const kValidateObjectAllowNullable = 1 << 0;
const kValidateObjectAllowArray = 1 << 1;
const kValidateObjectAllowFunction = 1 << 2;
const kValidateObjectAllowObjects = kValidateObjectAllowArray | kValidateObjectAllowFunction;
const kValidateObjectAllowObjectsAndNull = kValidateObjectAllowNullable | kValidateObjectAllowArray | kValidateObjectAllowFunction;

function validateObject(value: any, name: string, options: number = kValidateObjectNone): void {
  if (options === kValidateObjectNone) {
    if (value === null || Array.isArray(value)) throw argType(name, "of type object", value);
    if (typeof value !== "object") throw argType(name, "of type object", value);
  } else {
    if (!(options & kValidateObjectAllowNullable) && value === null) throw argType(name, "of type object", value);
    if (!(options & kValidateObjectAllowArray) && Array.isArray(value)) throw argType(name, "of type object", value);
    if (typeof value !== "object" && (!(options & kValidateObjectAllowFunction) || typeof value !== "function")) {
      throw argType(name, "of type object", value);
    }
  }
}

const validators = {
  validateObject,
  kValidateObjectNone,
  kValidateObjectAllowNullable,
  kValidateObjectAllowArray,
  kValidateObjectAllowFunction,
  kValidateObjectAllowObjects,
  kValidateObjectAllowObjectsAndNull,
};

// ---- the table ----
export const exposedInternals: any = {
  "internal/validators": validators,
  "internal/fixed_queue": FixedQueue,
};
