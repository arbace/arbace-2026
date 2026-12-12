// Intl (ECMA-402) for the Bun host (doc/js/SPEC.md §17.2, JS11.4; JSS8 (a) leaves jsi's own realm without it): the Intl object and its
// ten services, Collator, DateTimeFormat, DisplayNames, ListFormat, Locale, NumberFormat, PluralRules, RelativeTimeFormat and
// Segmenter, getCanonicalLocales and supportedValuesOf, as ECMA-402 states their interfaces and Bun (JavaScriptCore with ICU)
// answers for English. The locale data is English's alone (en-US: the sandbox has no ICU): a request for another locale is
// resolved to en-US, as a runtime without that locale's data resolves it, and the time zones are UTC and fixed offsets. The
// global Intl is read lazily (the host installs an accessor that requires this module). Arbace's own, from the specification's
// text and the observable behaviour of the language's engines.
import { graphemes } from "arbace:layer/bun/ansi";

const toStr = (v: any): string => {
  if (typeof v === "symbol") throw new TypeError("Cannot convert a Symbol value to a string");
  return String(v);
};

function defineClass(C: any, tag: string, methods: string[]): void {
  Object.defineProperty(C.prototype, Symbol.toStringTag, { value: tag, configurable: true });
  for (const m of methods) {
    const d = Object.getOwnPropertyDescriptor(C.prototype, m);
    if (d) Object.defineProperty(C.prototype, m, { ...d, enumerable: false });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Locale identifiers

const reTag = /^[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?(-([a-z\d]{5,8}|\d[a-z\d]{3}))*(-[a-wy-z\d](-[a-z\d]{2,8})+)*(-x(-[a-z\d]{1,8})+)?$/i;

function canonicalTag(tag: string): string {
  if (!reTag.test(tag)) throw new RangeError("Incorrect locale information provided");
  const parts = tag.split("-");
  const out: string[] = [parts[0].toLowerCase()];
  let i = 1;
  if (i < parts.length && parts[i].length === 4 && /^[a-z]+$/i.test(parts[i])) {
    out.push(parts[i][0].toUpperCase() + parts[i].slice(1).toLowerCase());
    i++;
  }
  if (i < parts.length && (/^[a-z]{2}$/i.test(parts[i]) || /^\d{3}$/.test(parts[i]))) {
    out.push(parts[i].toUpperCase());
    i++;
  }
  for (; i < parts.length; i++) out.push(parts[i].toLowerCase());
  return out.join("-");
}

function canonicalizeLocaleList(locales: any): string[] {
  if (locales === undefined) return [];
  const out: string[] = [];
  const add = (t: any) => {
    if (typeof t !== "string" && (typeof t !== "object" || t === null)) throw new TypeError("Incorrect locale information provided");
    const tag = t instanceof Locale ? t.toString() : toStr(t);
    const c = canonicalTag(tag);
    if (!out.includes(c)) out.push(c);
  };
  if (typeof locales === "string") add(locales);
  else if (locales instanceof Locale) add(locales);
  else {
    const o = Object(locales);
    const len = Math.min(Math.max(Math.trunc(Number(o.length)) || 0, 0), 2 ** 32 - 1);
    for (let k = 0; k < len; k++) if (k in o) add(o[k]);
  }
  return out;
}

// the locale a service resolves: en-US whatever is asked (the only locale data)
function resolveLocale(locales: any, ext?: Record<string, string>): { locale: string; ext: Record<string, string> } {
  const list = canonicalizeLocaleList(locales);
  const ex: Record<string, string> = {};
  for (const t of list) {
    const m = /-u((?:-[a-z\d]{2,8})+)/.exec(t.replace(/-x-.*$/, ""));
    if (m) {
      const kv = m[1].slice(1).split("-");
      for (let k = 0; k < kv.length; k++) if (kv[k].length === 2) ex[kv[k]] = k + 1 < kv.length && kv[k + 1].length > 2 ? kv[k + 1] : "true";
    }
    break;
  }
  void ext;
  return { locale: "en-US", ext: ex };
}

function supportedLocalesOf(locales: any, options?: any): string[] {
  const list = canonicalizeLocaleList(locales);
  if (options !== undefined) getOptionsObject(options);
  return list.filter(t => /^en(-|$)/.test(t));
}

function getOptionsObject(o: any): any {
  if (o === undefined) return Object.create(null);
  if (o === null || (typeof o !== "object" && typeof o !== "function")) throw new TypeError("Options must be an object or undefined");
  return Object(o);
}

function coerceOptions(o: any): any {
  if (o === undefined) return Object.create(null);
  if (o === null) throw new TypeError("Cannot convert undefined or null to object");
  return Object(o);
}

function getOption(o: any, name: string, type: "string" | "boolean" | "number", values: any[] | undefined, fallback: any): any {
  let v = o[name];
  if (v === undefined) return fallback;
  if (type === "boolean") v = Boolean(v);
  else if (type === "string") v = toStr(v);
  if (values !== undefined && !values.includes(v)) throw new RangeError("Value " + toStr(v) + " out of range for Intl options property " + name);
  return v;
}

function getNumberOption(o: any, name: string, min: number, max: number, fallback: any): any {
  const v = o[name];
  if (v === undefined) return fallback;
  const n = Number(v);
  if (Number.isNaN(n) || n < min || n > max) throw new RangeError(name + " value is out of range.");
  return Math.floor(n);
}

// ---------------------------------------------------------------------------------------------------------------------
// Intl.Locale

const likely: Record<string, [string, string]> = {
  en: ["Latn", "US"], fr: ["Latn", "FR"], de: ["Latn", "DE"], es: ["Latn", "ES"], it: ["Latn", "IT"], pt: ["Latn", "BR"], nl: ["Latn", "NL"],
  sv: ["Latn", "SE"], ru: ["Cyrl", "RU"], ja: ["Jpan", "JP"], ko: ["Kore", "KR"], zh: ["Hans", "CN"], ar: ["Arab", "EG"], hi: ["Deva", "IN"],
  he: ["Hebr", "IL"], tr: ["Latn", "TR"], pl: ["Latn", "PL"], uk: ["Cyrl", "UA"], el: ["Grek", "GR"], th: ["Thai", "TH"],
};

export class Locale {
  #tag: string;
  #language: string;
  #script: string | undefined;
  #region: string | undefined;
  #variants: string[] = [];
  #kw: Record<string, string> = {};
  #otherExt: string[] = [];
  constructor(tag: any, options?: any) {
    if (new.target === undefined) throw new TypeError("Constructor Intl.Locale requires 'new'");
    if (typeof tag !== "string" && (typeof tag !== "object" || tag === null)) throw new TypeError("First argument to Intl.Locale constructor can't be empty or missing");
    let s = tag instanceof Locale ? tag.toString() : toStr(tag);
    s = canonicalTag(s);
    const o = options === undefined ? Object.create(null) : coerceOptions(options);
    const parts = s.split("-");
    let i = 0;
    this.#language = parts[i++];
    if (i < parts.length && parts[i].length === 4 && /^[A-Z][a-z]{3}$/.test(parts[i])) this.#script = parts[i++];
    if (i < parts.length && (/^[A-Z]{2}$/.test(parts[i]) || /^\d{3}$/.test(parts[i]))) this.#region = parts[i++];
    while (i < parts.length && parts[i].length > 1 && (parts[i].length >= 5 || /^\d/.test(parts[i]))) this.#variants.push(parts[i++]);
    // extensions: -u- keywords kept, others kept as they are
    while (i < parts.length) {
      const sing = parts[i++];
      const body: string[] = [];
      while (i < parts.length && parts[i].length > 1) body.push(parts[i++]);
      if (sing === "u") {
        for (let k = 0; k < body.length; k++) {
          if (body[k].length === 2) {
            let v = "";
            let n = k + 1;
            while (n < body.length && body[n].length > 2) v += (v ? "-" : "") + body[n++];
            this.#kw[body[k]] = v;
            k = n - 1;
          }
        }
      } else this.#otherExt.push(sing + "-" + body.join("-"));
    }
    const lang = getOption(o, "language", "string", undefined, undefined);
    if (lang !== undefined) {
      if (!/^[a-z]{2,3}$|^[a-z]{5,8}$/i.test(lang)) throw new RangeError("Incorrect locale information provided");
      this.#language = lang.toLowerCase();
    }
    const script = getOption(o, "script", "string", undefined, undefined);
    if (script !== undefined) {
      if (!/^[a-z]{4}$/i.test(script)) throw new RangeError("Incorrect locale information provided");
      this.#script = script[0].toUpperCase() + script.slice(1).toLowerCase();
    }
    const region = getOption(o, "region", "string", undefined, undefined);
    if (region !== undefined) {
      if (!/^([a-z]{2}|\d{3})$/i.test(region)) throw new RangeError("Incorrect locale information provided");
      this.#region = region.toUpperCase();
    }
    const kwOpts: [string, string, string, any[] | undefined][] = [
      ["calendar", "ca", "string", undefined],
      ["collation", "co", "string", undefined],
      ["hourCycle", "hc", "string", ["h11", "h12", "h23", "h24"]],
      ["caseFirst", "kf", "string", ["upper", "lower", "false"]],
      ["numeric", "kn", "boolean", undefined],
      ["numberingSystem", "nu", "string", undefined],
    ];
    for (const [name, key, type, values] of kwOpts) {
      const v = getOption(o, name, type as any, values, undefined);
      if (v === undefined) continue;
      if (type === "string" && !/^[a-z\d]{3,8}(-[a-z\d]{3,8})*$/i.test(v)) throw new RangeError("Incorrect locale information provided");
      this.#kw[key] = type === "boolean" ? (v ? "" : "false") : String(v).toLowerCase();
    }
    this.#tag = "";
    this.#tag = this.#build();
  }
  #base(): string {
    let b = this.#language;
    if (this.#script) b += "-" + this.#script;
    if (this.#region) b += "-" + this.#region;
    for (const v of this.#variants) b += "-" + v;
    return b;
  }
  #build(): string {
    let t = this.#base();
    const keys = Object.keys(this.#kw).sort();
    const ext: string[] = [...this.#otherExt];
    if (keys.length) ext.push("u" + keys.map(k => "-" + k + (this.#kw[k] === "" || this.#kw[k] === "true" ? "" : "-" + this.#kw[k])).join(""));
    ext.sort();
    for (const e of ext) t += "-" + e;
    return t;
  }
  get baseName(): string {
    return this.#base();
  }
  get language(): string {
    return this.#language;
  }
  get script(): string | undefined {
    return this.#script;
  }
  get region(): string | undefined {
    return this.#region;
  }
  get calendar(): string | undefined {
    return this.#kw.ca;
  }
  get collation(): string | undefined {
    return this.#kw.co;
  }
  get hourCycle(): string | undefined {
    return this.#kw.hc;
  }
  get caseFirst(): string | undefined {
    return this.#kw.kf;
  }
  get numeric(): boolean {
    return "kn" in this.#kw && this.#kw.kn !== "false";
  }
  get numberingSystem(): string | undefined {
    return this.#kw.nu;
  }
  toString(): string {
    return this.#tag;
  }
  maximize(): Locale {
    const l = likely[this.#language];
    const r = new Locale(this.#tag);
    if (l) {
      const script = this.#script ?? l[0];
      const region = this.#region ?? l[1];
      return new Locale(this.#tag, { script, region });
    }
    return r;
  }
  minimize(): Locale {
    const l = likely[this.#language];
    if (!l) return new Locale(this.#tag);
    const script = this.#script === l[0] ? "" : this.#script;
    const region = this.#region === l[1] ? "" : this.#region;
    const parts = [this.#language];
    if (script) parts.push(script);
    if (region) parts.push(region);
    return new Locale(parts.join("-") + this.#tag.slice(this.#base().length));
  }
  getCalendars(): string[] {
    return [this.#kw.ca ?? "gregory"];
  }
  getCollations(): string[] {
    return [this.#kw.co ?? "emoji", "eor"];
  }
  getHourCycles(): string[] {
    return [this.#kw.hc ?? "h12"];
  }
  getNumberingSystems(): string[] {
    return [this.#kw.nu ?? "latn"];
  }
  getTimeZones(): string[] | undefined {
    return this.#region ? ["UTC"] : undefined;
  }
  getTextInfo(): { direction: string } {
    return { direction: ["ar", "he", "fa", "ur"].includes(this.#language) ? "rtl" : "ltr" };
  }
  getWeekInfo(): { firstDay: number; weekend: number[]; minimalDays: number } {
    return { firstDay: 7, weekend: [6, 7], minimalDays: 1 };
  }
}
defineClass(Locale, "Intl.Locale", ["baseName", "language", "script", "region", "calendar", "collation", "hourCycle", "caseFirst", "numeric", "numberingSystem", "toString", "maximize", "minimize", "getCalendars", "getCollations", "getHourCycles", "getNumberingSystems", "getTimeZones", "getTextInfo", "getWeekInfo"]);

// ---------------------------------------------------------------------------------------------------------------------
// Decimal arithmetic on digit strings (what NumberFormat rounds: the shortest decimal of the number, half away from zero)

interface Dec {
  neg: boolean;
  int: string; // no leading zeros ("0" for none)
  frac: string; // no trailing zeros
  kind: "finite" | "nan" | "inf";
}

function toDec(v: any): Dec {
  if (typeof v === "bigint") {
    const s = v.toString();
    return { neg: s[0] === "-", int: s.replace("-", ""), frac: "", kind: "finite" };
  }
  let n: number;
  if (typeof v === "string") {
    const t = v.trim();
    if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) {
      const m = /^([+-]?)(\d*)\.?(\d*)(?:e([+-]?\d+))?$/i.exec(t)!;
      return shift({ neg: m[1] === "-", int: m[2].replace(/^0+(?=\d)/, "") || "0", frac: m[3].replace(/0+$/, ""), kind: "finite" }, m[4] ? Number(m[4]) : 0);
    }
    n = Number(t);
  } else n = Number(v);
  if (Number.isNaN(n)) return { neg: false, int: "0", frac: "", kind: "nan" };
  if (!Number.isFinite(n)) return { neg: n < 0, int: "0", frac: "", kind: "inf" };
  const neg = n < 0 || Object.is(n, -0);
  const s = String(Math.abs(n));
  const m = /^(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(s)!;
  return shift({ neg, int: m[1], frac: m[2] ?? "", kind: "finite" }, m[3] ? Number(m[3]) : 0);
}

// shift: the decimal point moved right by n places
function shift(d: Dec, n: number): Dec {
  if (n === 0) return d;
  let digits = d.int + d.frac;
  let point = d.int.length + n;
  if (point <= 0) {
    digits = "0".repeat(1 - point) + digits;
    point = 1;
  } else if (point > digits.length) digits += "0".repeat(point - digits.length);
  const int = digits.slice(0, point).replace(/^0+(?=\d)/, "") || "0";
  return { neg: d.neg, int, frac: digits.slice(point).replace(/0+$/, ""), kind: d.kind };
}

function isZero(d: Dec): boolean {
  return d.int === "0" && d.frac === "";
}

// roundFrac: rounded to f fraction digits (half away from zero)
function roundFrac(d: Dec, f: number): Dec {
  if (d.frac.length <= f) return d;
  const up = d.frac.charCodeAt(f) >= 0x35;
  let digits = d.int + d.frac.slice(0, f);
  if (up) digits = incr(digits);
  const intLen = digits.length - f;
  return { neg: d.neg, int: digits.slice(0, intLen).replace(/^0+(?=\d)/, "") || "0", frac: digits.slice(intLen).replace(/0+$/, ""), kind: d.kind };
}

function incr(s: string): string {
  const a = s.split("");
  let k = a.length - 1;
  while (k >= 0) {
    if (a[k] === "9") {
      a[k] = "0";
      k--;
    } else {
      a[k] = String.fromCharCode(a[k].charCodeAt(0) + 1);
      return a.join("");
    }
  }
  return "1" + a.join("");
}

// roundSig: rounded to s significant digits
function roundSig(d: Dec, s: number): Dec {
  if (isZero(d)) return d;
  const all = d.int + d.frac;
  const lead = all.search(/[1-9]/);
  const intLen = d.int.length;
  // the decimal exponent of the first significant digit
  const e = intLen - lead - 1;
  const f = s - 1 - e;
  if (f >= 0) return roundFrac(d, f);
  // round at the integer side: -f digits dropped from the integer part
  const drop = -f;
  if (drop >= d.int.length) {
    const up = drop === d.int.length && d.int.charCodeAt(0) >= 0x35;
    return up ? { neg: d.neg, int: "1" + "0".repeat(drop), frac: "", kind: d.kind } : { neg: d.neg, int: "0", frac: "", kind: d.kind };
  }
  const keep = d.int.slice(0, d.int.length - drop);
  const up = d.int.charCodeAt(d.int.length - drop) >= 0x35;
  const kept = up ? incr(keep) : keep;
  return { neg: d.neg, int: kept + "0".repeat(drop), frac: "", kind: d.kind };
}

// ---------------------------------------------------------------------------------------------------------------------
// Intl.NumberFormat

const currencySymbols: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", JPY: "¥", INR: "₹", CNY: "CN¥", KRW: "₩", CAD: "CA$", AUD: "A$", MXN: "MX$", BRL: "R$", CHF: "CHF", NZD: "NZ$", HKD: "HK$", ILS: "₪", VND: "₫", TWD: "NT$", XAF: "FCFA", XOF: "F CFA" };
const currencyNarrow: Record<string, string> = { CAD: "$", AUD: "$", MXN: "$", NZD: "$", HKD: "$", CNY: "¥", TWD: "$", USD: "$" };
const currencyNames: Record<string, [string, string]> = { USD: ["US dollar", "US dollars"], EUR: ["euro", "euros"], GBP: ["British pound", "British pounds"], JPY: ["Japanese yen", "Japanese yen"], INR: ["Indian rupee", "Indian rupees"], CNY: ["Chinese yuan", "Chinese yuan"], CAD: ["Canadian dollar", "Canadian dollars"], AUD: ["Australian dollar", "Australian dollars"], CHF: ["Swiss franc", "Swiss francs"], MXN: ["Mexican peso", "Mexican pesos"], BRL: ["Brazilian real", "Brazilian reals"], KRW: ["South Korean won", "South Korean won"] };
const currencyDigits: Record<string, number> = { JPY: 0, KRW: 0, VND: 0, CLP: 0, ISK: 0, UGX: 0, XAF: 0, XOF: 0, BHD: 3, KWD: 3, OMR: 3, JOD: 3, TND: 3 };

// the units: [short, narrow, long singular, long plural]
const units: Record<string, [string, string, string, string]> = {
  acre: ["ac", "ac", "acre", "acres"], bit: ["bit", "bit", "bit", "bits"], byte: ["byte", "B", "byte", "bytes"], celsius: ["°C", "°C", "degree Celsius", "degrees Celsius"],
  centimeter: ["cm", "cm", "centimeter", "centimeters"], day: ["day", "d", "day", "days"], degree: ["deg", "°", "degree", "degrees"], fahrenheit: ["°F", "°", "degree Fahrenheit", "degrees Fahrenheit"],
  "fluid-ounce": ["fl oz", "fl oz", "fluid ounce", "fluid ounces"], foot: ["ft", "′", "foot", "feet"], gallon: ["gal", "gal", "gallon", "gallons"], gigabit: ["Gb", "Gb", "gigabit", "gigabits"],
  gigabyte: ["GB", "GB", "gigabyte", "gigabytes"], gram: ["g", "g", "gram", "grams"], hectare: ["ha", "ha", "hectare", "hectares"], hour: ["hr", "h", "hour", "hours"], inch: ["in", "″", "inch", "inches"],
  kilobit: ["kb", "kb", "kilobit", "kilobits"], kilobyte: ["kB", "kB", "kilobyte", "kilobytes"], kilogram: ["kg", "kg", "kilogram", "kilograms"], kilometer: ["km", "km", "kilometer", "kilometers"],
  liter: ["L", "L", "liter", "liters"], megabit: ["Mb", "Mb", "megabit", "megabits"], megabyte: ["MB", "MB", "megabyte", "megabytes"], meter: ["m", "m", "meter", "meters"], microsecond: ["μs", "μs", "microsecond", "microseconds"],
  mile: ["mi", "mi", "mile", "miles"], "mile-scandinavian": ["smi", "smi", "mile-scandinavian", "miles-scandinavian"], milliliter: ["mL", "mL", "milliliter", "milliliters"], millimeter: ["mm", "mm", "millimeter", "millimeters"],
  millisecond: ["ms", "ms", "millisecond", "milliseconds"], minute: ["min", "m", "minute", "minutes"], month: ["mth", "m", "month", "months"], nanosecond: ["ns", "ns", "nanosecond", "nanoseconds"],
  ounce: ["oz", "oz", "ounce", "ounces"], percent: ["%", "%", "percent", "percent"], petabyte: ["PB", "PB", "petabyte", "petabytes"], pound: ["lb", "#", "pound", "pounds"], second: ["sec", "s", "second", "seconds"],
  stone: ["st", "st", "stone", "stone"], terabit: ["Tb", "Tb", "terabit", "terabits"], terabyte: ["TB", "TB", "terabyte", "terabytes"], week: ["wk", "w", "week", "weeks"], yard: ["yd", "yd", "yard", "yards"], year: ["yr", "y", "year", "years"],
};

// the compound units CLDR gives a name of their own
const compound: Record<string, [string, string, string, string]> = {
  "kilometer-per-hour": ["km/h", "km/h", "kilometer per hour", "kilometers per hour"],
  "mile-per-hour": ["mph", "mph", "mile per hour", "miles per hour"],
  "meter-per-second": ["m/s", "m/s", "meter per second", "meters per second"],
  "mile-per-gallon": ["mpg", "mpg", "mile per gallon", "miles per gallon"],
  "liter-per-kilometer": ["L/km", "L/km", "liter per kilometer", "liters per kilometer"],
};

function validUnit(u: string): boolean {
  if (Object.prototype.hasOwnProperty.call(compound, u)) return true;
  const per = u.split("-per-");
  return per.length <= 2 && per.every(x => Object.prototype.hasOwnProperty.call(units, x));
}

interface Part {
  type: string;
  value: string;
}

class NF {
  locale = "en-US";
  numberingSystem = "latn";
  style = "decimal";
  currency?: string;
  currencyDisplay?: string;
  currencySign?: string;
  unit?: string;
  unitDisplay?: string;
  minimumIntegerDigits = 1;
  minimumFractionDigits?: number;
  maximumFractionDigits?: number;
  minimumSignificantDigits?: number;
  maximumSignificantDigits?: number;
  useGrouping: any = "auto";
  notation = "standard";
  compactDisplay?: string;
  signDisplay = "auto";
  roundingMode = "halfExpand";
  roundingIncrement = 1;
  roundingPriority = "auto";
  trailingZeroDisplay = "auto";
}

const nfData = new WeakMap<object, NF>();

function nfOf(o: any, name: string): NF {
  const d = typeof o === "object" && o !== null ? nfData.get(o) : undefined;
  if (!d) throw new TypeError("Method Intl.NumberFormat.prototype." + name + " called on incompatible receiver " + (typeof o === "object" ? Object.prototype.toString.call(o) : String(o)));
  return d;
}

export function NumberFormat(this: any, locales?: any, options?: any): any {
  const self = new.target === undefined ? Object.create(NumberFormat.prototype) : this;
  if (new.target !== undefined && new.target !== NumberFormat) Object.setPrototypeOf(self, new.target.prototype);
  const r = resolveLocale(locales);
  const o = coerceOptions(options);
  const d = new NF();
  d.locale = r.locale;
  d.numberingSystem = "latn";
  getOption(o, "localeMatcher", "string", ["lookup", "best fit"], "best fit");
  const nu = getOption(o, "numberingSystem", "string", undefined, undefined);
  if (nu !== undefined && !/^[a-z\d]{3,8}(-[a-z\d]{3,8})*$/i.test(nu)) throw new RangeError("Invalid numberingSystem : " + nu);
  d.style = getOption(o, "style", "string", ["decimal", "percent", "currency", "unit"], "decimal");
  const currency = getOption(o, "currency", "string", undefined, undefined);
  if (currency !== undefined && !/^[A-Za-z]{3}$/.test(currency)) throw new RangeError("Invalid currency code : " + currency);
  if (d.style === "currency" && currency === undefined) throw new TypeError("Currency code is required with currency style.");
  const currencyDisplay = getOption(o, "currencyDisplay", "string", ["code", "symbol", "narrowSymbol", "name"], "symbol");
  const currencySign = getOption(o, "currencySign", "string", ["standard", "accounting"], "standard");
  const unit = getOption(o, "unit", "string", undefined, undefined);
  if (unit !== undefined && !validUnit(unit)) throw new RangeError("Invalid unit argument for Intl.NumberFormat() '" + unit + "'");
  if (d.style === "unit" && unit === undefined) throw new TypeError("Unit is required with unit style.");
  const unitDisplay = getOption(o, "unitDisplay", "string", ["short", "narrow", "long"], "short");
  if (d.style === "currency") {
    d.currency = currency.toUpperCase();
    d.currencyDisplay = currencyDisplay;
    d.currencySign = currencySign;
  } else if (d.style === "unit") {
    d.unit = unit;
    d.unitDisplay = unitDisplay;
  }
  d.notation = getOption(o, "notation", "string", ["standard", "scientific", "engineering", "compact"], "standard");
  const cDigits = d.style === "currency" ? (currencyDigits[d.currency!] ?? 2) : 0;
  const mnfdDefault = d.style === "currency" && d.notation === "standard" ? cDigits : 0;
  const mxfdDefault = d.style === "currency" && d.notation === "standard" ? cDigits : d.style === "percent" ? 0 : 3;
  d.minimumIntegerDigits = getNumberOption(o, "minimumIntegerDigits", 1, 21, 1);
  const mnfd = o.minimumFractionDigits;
  const mxfd = o.maximumFractionDigits;
  const mnsd = o.minimumSignificantDigits;
  const mxsd = o.maximumSignificantDigits;
  if (mnsd !== undefined || mxsd !== undefined) {
    d.minimumSignificantDigits = getNumberOption(o, "minimumSignificantDigits", 1, 21, 1);
    d.maximumSignificantDigits = getNumberOption(o, "maximumSignificantDigits", d.minimumSignificantDigits, 21, 21);
  }
  if (d.minimumSignificantDigits === undefined) {
    if (mnfd !== undefined || mxfd !== undefined) {
      let mn = getNumberOption(o, "minimumFractionDigits", 0, 100, undefined);
      let mx = getNumberOption(o, "maximumFractionDigits", 0, 100, undefined);
      if (mn === undefined) mn = Math.min(mnfdDefault, mx);
      else if (mx === undefined) mx = Math.max(mxfdDefault, mn);
      else if (mn > mx) throw new RangeError("maximumFractionDigits value is out of range.");
      d.minimumFractionDigits = mn;
      d.maximumFractionDigits = mx;
    } else if (d.notation === "compact") {
      // compact: two significant digits below 100, else whole numbers (applied in format)
    } else {
      d.minimumFractionDigits = mnfdDefault;
      d.maximumFractionDigits = mxfdDefault;
    }
  }
  d.compactDisplay = getOption(o, "compactDisplay", "string", ["short", "long"], "short");
  let ug = o.useGrouping;
  if (ug === undefined) ug = d.notation === "compact" ? "min2" : "auto";
  else if (ug === true) ug = "always";
  else if (ug === false || ug === "false" || ug === "true") ug = ug === "true" ? "auto" : false;
  else if (ug === "always" || ug === "auto" || ug === "min2") ug = String(ug);
  else if (!ug) ug = false;
  else ug = "auto";
  d.useGrouping = ug;
  d.signDisplay = getOption(o, "signDisplay", "string", ["auto", "never", "always", "exceptZero", "negative"], "auto");
  d.roundingMode = getOption(o, "roundingMode", "string", ["ceil", "floor", "expand", "trunc", "halfCeil", "halfFloor", "halfExpand", "halfTrunc", "halfEven"], "halfExpand");
  d.roundingIncrement = getNumberOption(o, "roundingIncrement", 1, 5000, 1);
  d.roundingPriority = getOption(o, "roundingPriority", "string", ["auto", "morePrecision", "lessPrecision"], "auto");
  d.trailingZeroDisplay = getOption(o, "trailingZeroDisplay", "string", ["auto", "stripIfInteger"], "auto");
  nfData.set(self, d);
  return self;
}
Object.defineProperty(NumberFormat, "name", { value: "NumberFormat" });

function groupInt(int: string, d: NF): string[] {
  if (d.useGrouping === false) return [int];
  if (int.length < 4) return [int];
  if (d.useGrouping === "min2" && int.length < 5) return [int];
  const out: string[] = [];
  let first = int.length % 3;
  if (first) out.push(int.slice(0, first));
  for (let k = first; k < int.length; k += 3) out.push(int.slice(k, k + 3));
  return out;
}

// numberParts: the parts of one number
function numberParts(d: NF, value: any): Part[] {
  let v: any = value;
  if (typeof v !== "bigint") v = typeof v === "string" ? v : Number(v);
  let dec = toDec(v);
  const parts: Part[] = [];
  let neg = dec.neg;
  if (dec.kind === "nan") neg = false;
  let compactSuffix = "";
  let expo: number | undefined;
  if (dec.kind === "finite") {
    if (d.style === "percent") dec = shift(dec, 2);
    if (d.notation === "compact" && !isZero(dec)) {
      let k = Math.floor((dec.int.length - 1) / 3);
      if (dec.int === "0") k = 0;
      k = Math.min(k, 4);
      let sc = shift(dec, -3 * k);
      const roundOnce = (x: Dec): Dec =>
        d.minimumSignificantDigits !== undefined ? roundSig(x, d.maximumSignificantDigits!) : d.maximumFractionDigits !== undefined ? roundFrac(x, d.maximumFractionDigits) : x.int.length >= 3 ? roundFrac(x, 0) : roundSig(x, 2);
      sc = roundOnce(sc);
      if (sc.int.length > 3 && k < 4) {
        k++;
        sc = roundOnce(shift(dec, -3 * k));
      }
      dec = sc;
      compactSuffix = k === 0 ? "" : d.compactDisplay === "long" ? " " + ["", "thousand", "million", "billion", "trillion"][k] : ["", "K", "M", "B", "T"][k];
    } else if ((d.notation === "scientific" || d.notation === "engineering") && !isZero(dec)) {
      const lead = (dec.int + dec.frac).search(/[1-9]/);
      let e = dec.int.length - lead - 1;
      if (d.notation === "engineering") e = Math.floor(e / 3) * 3;
      expo = e;
      dec = shift(dec, -e);
    } else if (d.notation !== "standard") expo = d.notation === "compact" ? undefined : 0;
    if (d.notation !== "compact") {
      if (d.minimumSignificantDigits !== undefined) dec = roundSig(dec, d.maximumSignificantDigits!);
      else dec = roundFrac(dec, d.maximumFractionDigits ?? 3);
      if (d.notation !== "standard" && d.minimumFractionDigits === 0 && d.maximumFractionDigits === 3 && expo !== undefined) dec = roundFrac(dec, 3);
    } else if (d.minimumSignificantDigits === undefined && d.maximumFractionDigits === undefined) {
      // done above
    }
  }
  const zero = dec.kind === "finite" && isZero(dec);
  // the sign
  let sign = "";
  const isNeg = neg && !(dec.kind === "nan");
  switch (d.signDisplay) {
    case "auto":
      sign = isNeg ? "-" : "";
      break;
    case "always":
      sign = isNeg ? "-" : "+";
      break;
    case "exceptZero":
      sign = zero || dec.kind === "nan" ? "" : isNeg ? "-" : "+";
      break;
    case "negative":
      sign = isNeg && !zero ? "-" : "";
      break;
    default:
      sign = "";
  }
  const accounting = d.style === "currency" && d.currencySign === "accounting" && sign === "-";
  if (d.signDisplay === "auto" && zero && !isNeg) sign = "";
  const signPart: Part | null = accounting ? null : sign === "-" ? { type: "minusSign", value: "-" } : sign === "+" ? { type: "plusSign", value: "+" } : null;
  let cur: Part | null = null;
  let curNameAfter = "";
  if (d.style === "currency") {
    const code = d.currency!;
    if (d.currencyDisplay === "code") cur = { type: "currency", value: code };
    else if (d.currencyDisplay === "name") {
      const n = currencyNames[code];
      curNameAfter = n ? (isOne(dec) ? n[0] : n[1]) : code;
    } else if (d.currencyDisplay === "narrowSymbol") cur = { type: "currency", value: currencyNarrow[code] ?? currencySymbols[code] ?? code };
    else cur = { type: "currency", value: currencySymbols[code] ?? code };
  }
  if (accounting) parts.push({ type: "literal", value: "(" });
  if (signPart) parts.push(signPart);
  if (cur && d.currencyDisplay !== "name") {
    parts.push(cur);
    if (/^[A-Za-z]/.test(cur.value[cur.value.length - 1]) && cur.value.length > 1 && /^[A-Za-z]{3}$/.test(cur.value)) parts.push({ type: "literal", value: " " });
  }
  if (dec.kind === "nan") parts.push({ type: "nan", value: "NaN" });
  else if (dec.kind === "inf") parts.push({ type: "infinity", value: "∞" });
  else {
    let int = dec.int;
    let frac = dec.frac;
    if (d.minimumSignificantDigits !== undefined) {
      const sig = (int === "0" ? "" : int) + frac;
      const have = sig.replace(/^0+/, "").length || (zero ? 1 : 0);
      const need = d.minimumSignificantDigits - have;
      if (need > 0) frac += "0".repeat(need);
    } else if (d.notation === "compact") {
      if (d.maximumFractionDigits !== undefined) frac = frac.padEnd(d.minimumFractionDigits ?? 0, "0");
    } else frac = frac.padEnd(d.minimumFractionDigits ?? 0, "0");
    if (d.trailingZeroDisplay === "stripIfInteger" && /^0*$/.test(frac)) frac = "";
    int = int.padStart(d.minimumIntegerDigits, "0");
    const groups = groupInt(int, d);
    groups.forEach((g, k) => {
      if (k) parts.push({ type: "group", value: "," });
      parts.push({ type: "integer", value: g });
    });
    if (frac !== "") {
      parts.push({ type: "decimal", value: "." });
      parts.push({ type: "fraction", value: frac });
    }
    if (expo !== undefined) {
      parts.push({ type: "exponentSeparator", value: "E" });
      if (expo < 0) parts.push({ type: "exponentMinusSign", value: "-" });
      parts.push({ type: "exponentInteger", value: String(Math.abs(expo)) });
    }
  }
  if (compactSuffix) {
    if (compactSuffix[0] === " ") {
      parts.push({ type: "literal", value: " " });
      parts.push({ type: "compact", value: compactSuffix.slice(1) });
    } else parts.push({ type: "compact", value: compactSuffix });
  }
  if (d.style === "percent") parts.push({ type: "percentSign", value: "%" });
  else if (d.style === "currency" && d.currencyDisplay === "name") {
    parts.push({ type: "literal", value: " " });
    parts.push({ type: "currency", value: curNameAfter });
  } else if (d.style === "unit") {
    const named = Object.prototype.hasOwnProperty.call(compound, d.unit!) ? compound[d.unit!] : undefined;
    const [a, b0] = named ? [d.unit!, undefined] : d.unit!.split("-per-");
    const b = b0;
    const row = named ?? units[a];
    const plural = !isOne(dec);
    if (d.unitDisplay === "long") {
      parts.push({ type: "literal", value: " " });
      let name = plural ? row[3] : row[2];
      if (b) name += " per " + units[b][2];
      parts.push({ type: "unit", value: name });
    } else {
      const idx = d.unitDisplay === "narrow" ? 1 : 0;
      let s = row[idx];
      if (b) s += "/" + units[b][idx];
      const noSpace = d.unitDisplay === "narrow" || a === "percent" || a === "celsius" || a === "fahrenheit";
      if (!noSpace) parts.push({ type: "literal", value: " " });
      parts.push({ type: "unit", value: s });
    }
  }
  if (accounting) parts.push({ type: "literal", value: ")" });
  return parts;
}

function isOne(d: Dec): boolean {
  return d.kind === "finite" && d.int === "1" && d.frac === "";
}

const nfMethods = {
  formatToParts(this: any, value: any): Part[] {
    return numberParts(nfOf(this, "formatToParts"), toNumeric(value));
  },
  formatRange(this: any, a: any, b: any): string {
    return formatRangeNum(nfOf(this, "formatRange"), a, b);
  },
  formatRangeToParts(this: any, a: any, b: any): any[] {
    const d = nfOf(this, "formatRangeToParts");
    if (a === undefined || b === undefined) throw new TypeError("start or end is undefined");
    const pa = numberParts(d, toNumeric(a)).map(p => ({ ...p, source: "startRange" }));
    const pb = numberParts(d, toNumeric(b)).map(p => ({ ...p, source: "endRange" }));
    return [...pa, { type: "literal", value: "–", source: "shared" }, ...pb];
  },
  resolvedOptions(this: any): any {
    const d = nfOf(this, "resolvedOptions");
    const r: any = { locale: d.locale, numberingSystem: d.numberingSystem, style: d.style };
    if (d.style === "currency") {
      r.currency = d.currency;
      r.currencyDisplay = d.currencyDisplay;
      r.currencySign = d.currencySign;
    }
    if (d.style === "unit") {
      r.unit = d.unit;
      r.unitDisplay = d.unitDisplay;
    }
    r.minimumIntegerDigits = d.minimumIntegerDigits;
    if (d.minimumFractionDigits !== undefined) {
      r.minimumFractionDigits = d.minimumFractionDigits;
      r.maximumFractionDigits = d.maximumFractionDigits;
    }
    if (d.minimumSignificantDigits !== undefined) {
      r.minimumSignificantDigits = d.minimumSignificantDigits;
      r.maximumSignificantDigits = d.maximumSignificantDigits;
    }
    r.useGrouping = d.useGrouping;
    r.notation = d.notation;
    if (d.notation === "compact") r.compactDisplay = d.compactDisplay;
    r.signDisplay = d.signDisplay;
    r.roundingIncrement = d.roundingIncrement;
    r.roundingMode = d.roundingMode;
    r.roundingPriority = d.roundingPriority;
    r.trailingZeroDisplay = d.trailingZeroDisplay;
    return r;
  },
};

function toNumeric(v: any): any {
  if (typeof v === "bigint") return v;
  if (typeof v === "object" && v !== null) {
    const p = v[Symbol.toPrimitive] ? v[Symbol.toPrimitive]("number") : v.valueOf();
    if (typeof p === "bigint") return p;
    if (typeof p === "string") return p;
    return Number(p);
  }
  if (typeof v === "string") return v;
  return Number(v);
}

function formatRangeNum(d: NF, a: any, b: any): string {
  if (a === undefined || b === undefined) throw new TypeError("start or end is undefined");
  const x = toNumeric(a);
  const y = toNumeric(b);
  if (Number.isNaN(Number(x)) || Number.isNaN(Number(y))) throw new RangeError("Invalid time value");
  const s = numberParts(d, x).map(p => p.value).join("");
  const t = numberParts(d, y).map(p => p.value).join("");
  return s === t ? "~" + s : s + "–" + t;
}

Object.defineProperty(NumberFormat.prototype, "format", {
  get(this: any) {
    const d = nfOf(this, "format");
    const slot: any = (this as any)[bound];
    if (slot) return slot;
    const f = (value: any) => numberParts(d, toNumeric(value)).map(p => p.value).join("");
    Object.defineProperty(f, "name", { value: "" });
    Object.defineProperty(this, bound, { value: f, enumerable: false, configurable: true });
    return f;
  },
  configurable: true,
});
const bound = Symbol("boundFormat");
for (const k of ["formatToParts", "formatRange", "formatRangeToParts", "resolvedOptions"]) {
  Object.defineProperty(NumberFormat.prototype, k, { value: (nfMethods as any)[k], writable: true, configurable: true });
}
Object.defineProperty(NumberFormat, "supportedLocalesOf", { value: function supportedLocalesOf_(l: any, o?: any) { return supportedLocalesOf(l, o); }, writable: true, configurable: true });
Object.defineProperty(NumberFormat.prototype, Symbol.toStringTag, { value: "Intl.NumberFormat", configurable: true });
Object.defineProperty(NumberFormat.prototype, "constructor", { value: NumberFormat, writable: true, configurable: true });

// ---------------------------------------------------------------------------------------------------------------------
// Intl.PluralRules

const prData = new WeakMap<object, any>();

export class PluralRules {
  constructor(locales?: any, options?: any) {
    if (new.target === undefined) throw new TypeError("Constructor Intl.PluralRules requires 'new'");
    const r = resolveLocale(locales);
    const o = coerceOptions(options);
    getOption(o, "localeMatcher", "string", ["lookup", "best fit"], "best fit");
    const type = getOption(o, "type", "string", ["cardinal", "ordinal"], "cardinal");
    const nf = new NumberFormat("en", { ...(o.minimumIntegerDigits !== undefined ? { minimumIntegerDigits: o.minimumIntegerDigits } : {}), ...(o.minimumFractionDigits !== undefined ? { minimumFractionDigits: o.minimumFractionDigits } : {}), ...(o.maximumFractionDigits !== undefined ? { maximumFractionDigits: o.maximumFractionDigits } : {}), ...(o.minimumSignificantDigits !== undefined ? { minimumSignificantDigits: o.minimumSignificantDigits } : {}), ...(o.maximumSignificantDigits !== undefined ? { maximumSignificantDigits: o.maximumSignificantDigits } : {}) });
    prData.set(this, { locale: r.locale, type, nf });
  }
  select(n: any): string {
    const d = prData.get(this);
    if (!d) throw new TypeError("Method Intl.PluralRules.prototype.select called on incompatible receiver " + String(this));
    return pluralOf(d, Number(n));
  }
  selectRange(a: any, b: any): string {
    const d = prData.get(this);
    if (!d) throw new TypeError("Method Intl.PluralRules.prototype.selectRange called on incompatible receiver " + String(this));
    if (a === undefined || b === undefined) throw new TypeError("start or end is undefined");
    if (Number.isNaN(Number(a)) || Number.isNaN(Number(b))) throw new RangeError("Invalid time value");
    return pluralOf(d, Number(b));
  }
  resolvedOptions(): any {
    const d = prData.get(this);
    if (!d) throw new TypeError("Method Intl.PluralRules.prototype.resolvedOptions called on incompatible receiver " + String(this));
    const r = d.nf.resolvedOptions();
    const out: any = { locale: d.locale, type: d.type, minimumIntegerDigits: r.minimumIntegerDigits };
    if (r.minimumSignificantDigits !== undefined) {
      out.minimumSignificantDigits = r.minimumSignificantDigits;
      out.maximumSignificantDigits = r.maximumSignificantDigits;
    } else {
      out.minimumFractionDigits = r.minimumFractionDigits;
      out.maximumFractionDigits = r.maximumFractionDigits;
    }
    out.pluralCategories = d.type === "ordinal" ? ["few", "one", "two", "other"] : ["one", "other"];
    out.roundingIncrement = 1;
    out.roundingMode = "halfExpand";
    out.roundingPriority = "auto";
    out.trailingZeroDisplay = "auto";
    return out;
  }
  static supportedLocalesOf(l: any, o?: any): string[] {
    return supportedLocalesOf(l, o);
  }
}
defineClass(PluralRules, "Intl.PluralRules", ["select", "selectRange", "resolvedOptions"]);

function pluralOf(d: any, n: number): string {
  if (!Number.isFinite(n)) return "other";
  const s = d.nf.format(Math.abs(n)).replace(/,/g, "");
  const [int, frac] = s.split(".");
  if (d.type === "ordinal") {
    if (frac !== undefined) return "other";
    const i = Number(int);
    if (i % 10 === 1 && i % 100 !== 11) return "one";
    if (i % 10 === 2 && i % 100 !== 12) return "two";
    if (i % 10 === 3 && i % 100 !== 13) return "few";
    return "other";
  }
  return int === "1" && frac === undefined ? "one" : "other";
}

// ---------------------------------------------------------------------------------------------------------------------
// Intl.ListFormat

const lfData = new WeakMap<object, any>();

export class ListFormat {
  constructor(locales?: any, options?: any) {
    if (new.target === undefined) throw new TypeError("Constructor Intl.ListFormat requires 'new'");
    const r = resolveLocale(locales);
    const o = getOptionsObject(options);
    getOption(o, "localeMatcher", "string", ["lookup", "best fit"], "best fit");
    const type = getOption(o, "type", "string", ["conjunction", "disjunction", "unit"], "conjunction");
    const style = getOption(o, "style", "string", ["long", "short", "narrow"], "long");
    lfData.set(this, { locale: r.locale, type, style });
  }
  #parts(list: any): Part[] {
    const d = lfData.get(this);
    if (!d) throw new TypeError("Method Intl.ListFormat.prototype.format called on incompatible receiver " + String(this));
    const items: string[] = [];
    if (list !== undefined) {
      if (list === null || typeof list[Symbol.iterator] !== "function") throw new TypeError(String(list) + " is not iterable");
      for (const x of list) {
        if (typeof x !== "string") throw new TypeError("Iterable yielded " + (typeof x === "symbol" ? "Symbol()" : String(x)) + " which is not a string");
        items.push(x);
      }
    }
    const out: Part[] = [];
    const lit = (v: string) => out.push({ type: "literal", value: v });
    const n = items.length;
    const word = d.type === "disjunction" ? " or " : d.style === "long" ? " and " : d.style === "short" ? " & " : ", ";
    const last = d.type === "conjunction" && d.style === "narrow" ? ", " : d.type === "unit" ? (d.style === "narrow" ? " " : ", ") : d.type === "disjunction" ? ", or " : d.style === "long" ? ", and " : ", & ";
    const sep = d.type === "unit" && d.style === "narrow" ? " " : ", ";
    items.forEach((it, k) => {
      if (k > 0) {
        if (k === n - 1) lit(n === 2 ? (d.type === "unit" ? (d.style === "narrow" ? " " : ", ") : d.type === "conjunction" && d.style === "narrow" ? ", " : word) : last);
        else lit(sep);
      }
      out.push({ type: "element", value: it });
    });
    return out;
  }
  format(list?: any): string {
    return this.#parts(list).map(p => p.value).join("");
  }
  formatToParts(list?: any): Part[] {
    return this.#parts(list);
  }
  resolvedOptions(): any {
    const d = lfData.get(this);
    if (!d) throw new TypeError("Method Intl.ListFormat.prototype.resolvedOptions called on incompatible receiver " + String(this));
    return { locale: d.locale, type: d.type, style: d.style };
  }
  static supportedLocalesOf(l: any, o?: any): string[] {
    return supportedLocalesOf(l, o);
  }
}
defineClass(ListFormat, "Intl.ListFormat", ["format", "formatToParts", "resolvedOptions"]);

// ---------------------------------------------------------------------------------------------------------------------
// Intl.RelativeTimeFormat

const rtfData = new WeakMap<object, any>();
const rtUnits = ["second", "minute", "hour", "day", "week", "month", "quarter", "year"];
const rtShort: Record<string, [string, string]> = { second: ["sec.", "sec."], minute: ["min.", "min."], hour: ["hr.", "hr."], day: ["day", "days"], week: ["wk.", "wk."], month: ["mo.", "mo."], quarter: ["qtr.", "qtrs."], year: ["yr.", "yr."] };
const rtAuto: Record<string, Record<string, string>> = {
  year: { "-1": "last year", "0": "this year", "1": "next year" },
  quarter: { "-1": "last quarter", "0": "this quarter", "1": "next quarter" },
  month: { "-1": "last month", "0": "this month", "1": "next month" },
  week: { "-1": "last week", "0": "this week", "1": "next week" },
  day: { "-1": "yesterday", "0": "today", "1": "tomorrow" },
  hour: { "0": "this hour" },
  minute: { "0": "this minute" },
  second: { "0": "now" },
};

export class RelativeTimeFormat {
  constructor(locales?: any, options?: any) {
    if (new.target === undefined) throw new TypeError("Constructor Intl.RelativeTimeFormat requires 'new'");
    const r = resolveLocale(locales);
    const o = coerceOptions(options);
    getOption(o, "localeMatcher", "string", ["lookup", "best fit"], "best fit");
    const nu = getOption(o, "numberingSystem", "string", undefined, undefined);
    if (nu !== undefined && !/^[a-z\d]{3,8}(-[a-z\d]{3,8})*$/i.test(nu)) throw new RangeError("Invalid numberingSystem : " + nu);
    const style = getOption(o, "style", "string", ["long", "short", "narrow"], "long");
    const numeric = getOption(o, "numeric", "string", ["always", "auto"], "always");
    rtfData.set(this, { locale: r.locale, style, numeric, nf: new NumberFormat("en") });
  }
  #parts(value: any, unit: any): Part[] {
    const d = rtfData.get(this);
    if (!d) throw new TypeError("Method Intl.RelativeTimeFormat.prototype.format called on incompatible receiver " + String(this));
    const v = Number(value);
    let u = toStr(unit);
    if (u.endsWith("s")) u = u.slice(0, -1);
    if (!rtUnits.includes(u)) throw new RangeError("Invalid unit argument for format() '" + toStr(unit) + "'");
    if (!Number.isFinite(v)) throw new RangeError("Value need to be finite number for Intl.RelativeTimeFormat.prototype.format()");
    if (d.numeric === "auto") {
      const k = Object.is(v, -0) ? "0" : String(v);
      const s = rtAuto[u][k];
      if (s !== undefined) return [{ type: "literal", value: s }];
    }
    const neg = v < 0 || Object.is(v, -0);
    const abs = Math.abs(v);
    const numParts = (d.nf as any).formatToParts(abs).map((p: Part) => ({ ...p, unit: u }));
    const one = abs === 1;
    let label: string;
    if (d.style === "long") label = u + (one ? "" : "s");
    else label = rtShort[u][one ? 0 : 1];
    return neg ? [...numParts, { type: "literal", value: " " + label + " ago" }] : [{ type: "literal", value: "in " }, ...numParts, { type: "literal", value: " " + label }];
  }
  format(value: any, unit: any): string {
    return this.#parts(value, unit).map(p => p.value).join("");
  }
  formatToParts(value: any, unit: any): Part[] {
    return this.#parts(value, unit);
  }
  resolvedOptions(): any {
    const d = rtfData.get(this);
    if (!d) throw new TypeError("Method Intl.RelativeTimeFormat.prototype.resolvedOptions called on incompatible receiver " + String(this));
    return { locale: d.locale, style: d.style, numeric: d.numeric, numberingSystem: "latn" };
  }
  static supportedLocalesOf(l: any, o?: any): string[] {
    return supportedLocalesOf(l, o);
  }
}
defineClass(RelativeTimeFormat, "Intl.RelativeTimeFormat", ["format", "formatToParts", "resolvedOptions"]);

// ---------------------------------------------------------------------------------------------------------------------
// Intl.Collator

const colData = new WeakMap<object, any>();

function baseKey(s: string, caseSensitive: boolean, accents: boolean): string {
  let t = s.normalize("NFD");
  if (!accents) t = t.replace(/\p{M}/gu, "");
  if (!caseSensitive) t = t.toLowerCase();
  return t;
}

function compareStrings(d: any, a: string, b: string): number {
  if (d.numeric) {
    const re = /(\d+)|(\D+)/g;
    const xa = a.match(re) ?? [];
    const xb = b.match(re) ?? [];
    for (let k = 0; k < Math.min(xa.length, xb.length); k++) {
      const p = xa[k];
      const q = xb[k];
      if (/^\d/.test(p) && /^\d/.test(q)) {
        const x = BigInt(p);
        const y = BigInt(q);
        if (x !== y) return x < y ? -1 : 1;
      } else {
        const c = compareStrings({ ...d, numeric: false }, p, q);
        if (c) return c;
      }
    }
    return xa.length === xb.length ? 0 : xa.length < xb.length ? -1 : 1;
  }
  const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
  // the primary level: letters without accents or case, then ignoring punctuation of the spacing kind never
  const p = cmp(baseKey(a, false, false), baseKey(b, false, false));
  if (p) return p;
  if (d.sensitivity === "base") return 0;
  if (d.sensitivity === "accent" || d.sensitivity === "variant") {
    const s = cmp(baseKey(a, false, true), baseKey(b, false, true));
    if (s) return s;
    if (d.sensitivity === "accent") return 0;
  }
  if (d.sensitivity === "case" || d.sensitivity === "variant") {
    // lower case before upper case (ICU's default), unless caseFirst says otherwise
    const ca = a.normalize("NFD").replace(/\p{M}/gu, "");
    const cb = b.normalize("NFD").replace(/\p{M}/gu, "");
    for (let k = 0; k < Math.min(ca.length, cb.length); k++) {
      if (ca[k] !== cb[k]) {
        const la = ca[k] === ca[k].toLowerCase();
        const lb = cb[k] === cb[k].toLowerCase();
        if (la !== lb) return (la ? -1 : 1) * (d.caseFirst === "upper" ? -1 : 1);
      }
    }
  }
  if (d.ignorePunctuation) return 0;
  return 0;
}

export function Collator(this: any, locales?: any, options?: any): any {
  const self = new.target === undefined ? Object.create(Collator.prototype) : this;
  if (new.target !== undefined && new.target !== Collator) Object.setPrototypeOf(self, new.target.prototype);
  const r = resolveLocale(locales);
  const o = coerceOptions(options);
  const usage = getOption(o, "usage", "string", ["sort", "search"], "sort");
  getOption(o, "localeMatcher", "string", ["lookup", "best fit"], "best fit");
  const collation = getOption(o, "collation", "string", undefined, undefined);
  if (collation !== undefined && !/^[a-z\d]{3,8}(-[a-z\d]{3,8})*$/i.test(collation)) throw new RangeError("Invalid collation : " + collation);
  let numeric = getOption(o, "numeric", "boolean", undefined, undefined);
  const caseFirst = getOption(o, "caseFirst", "string", ["upper", "lower", "false"], undefined);
  if (numeric === undefined) numeric = r.ext.kn === "true" || r.ext.kn === "";
  const sensitivity = getOption(o, "sensitivity", "string", ["base", "accent", "case", "variant"], "variant");
  const ignorePunctuation = getOption(o, "ignorePunctuation", "boolean", undefined, false);
  colData.set(self, { locale: r.locale, usage, collation: "default", numeric: !!numeric, caseFirst: caseFirst ?? "false", sensitivity, ignorePunctuation });
  return self;
}
Object.defineProperty(Collator, "name", { value: "Collator" });
Object.defineProperty(Collator.prototype, "compare", {
  get(this: any) {
    const d = typeof this === "object" && this !== null ? colData.get(this) : undefined;
    if (!d) throw new TypeError("Method get Intl.Collator.prototype.compare called on incompatible receiver " + String(this));
    const slot = this[bound];
    if (slot) return slot;
    const f = (a: any, b: any) => compareStrings(d, toStr(a), toStr(b));
    Object.defineProperty(f, "name", { value: "" });
    Object.defineProperty(this, bound, { value: f, enumerable: false, configurable: true });
    return f;
  },
  configurable: true,
});
Object.defineProperty(Collator.prototype, "resolvedOptions", {
  value: function resolvedOptions(this: any) {
    const d = typeof this === "object" && this !== null ? colData.get(this) : undefined;
    if (!d) throw new TypeError("Method Intl.Collator.prototype.resolvedOptions called on incompatible receiver " + String(this));
    return { locale: d.locale, usage: d.usage, sensitivity: d.sensitivity, ignorePunctuation: d.ignorePunctuation, collation: d.collation, numeric: d.numeric, caseFirst: d.caseFirst };
  },
  writable: true,
  configurable: true,
});
Object.defineProperty(Collator, "supportedLocalesOf", { value: function supportedLocalesOf_(l: any, o?: any) { return supportedLocalesOf(l, o); }, writable: true, configurable: true });
Object.defineProperty(Collator.prototype, Symbol.toStringTag, { value: "Intl.Collator", configurable: true });
Object.defineProperty(Collator.prototype, "constructor", { value: Collator, writable: true, configurable: true });

// ---------------------------------------------------------------------------------------------------------------------
// Intl.DateTimeFormat

const dtfData = new WeakMap<object, any>();
const monthsLong = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthsShort = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const daysLong = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const daysShort = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function parseZone(tz: any): { id: string; offset: number } | undefined {
  if (tz === undefined) return undefined;
  const s = toStr(tz);
  const u = s.toUpperCase();
  if (u === "UTC" || u === "GMT" || u === "ETC/UTC" || u === "ETC/GMT" || u === "Z") return { id: u === "UTC" || u === "Z" || u === "ETC/UTC" ? "UTC" : "UTC", offset: 0 };
  const m = /^([+-])(\d{2})(?::?(\d{2}))?$/.exec(s);
  if (m) {
    const off = (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0));
    if (Number(m[2]) > 23 || Number(m[3] ?? 0) > 59) throw new RangeError("Invalid time zone specified: " + s);
    return { id: m[1] + m[2] + ":" + (m[3] ?? "00"), offset: off };
  }
  throw new RangeError("Invalid time zone specified: " + s);
}

const dtfOptionNames = ["weekday", "era", "year", "month", "day", "dayPeriod", "hour", "minute", "second", "fractionalSecondDigits", "timeZoneName"];

function dtfOf(o: any, name: string): any {
  const d = typeof o === "object" && o !== null ? dtfData.get(o) : undefined;
  if (!d) throw new TypeError("Method Intl.DateTimeFormat.prototype." + name + " called on incompatible receiver " + (typeof o === "object" ? Object.prototype.toString.call(o) : String(o)));
  return d;
}

export function DateTimeFormat(this: any, locales?: any, options?: any): any {
  const self = new.target === undefined ? Object.create(DateTimeFormat.prototype) : this;
  if (new.target !== undefined && new.target !== DateTimeFormat) Object.setPrototypeOf(self, new.target.prototype);
  const r = resolveLocale(locales);
  const o = coerceOptions(options);
  getOption(o, "localeMatcher", "string", ["lookup", "best fit"], "best fit");
  const calendar = getOption(o, "calendar", "string", undefined, undefined);
  if (calendar !== undefined && !/^[a-z\d]{3,8}(-[a-z\d]{3,8})*$/i.test(calendar)) throw new RangeError("Invalid calendar : " + calendar);
  const nu = getOption(o, "numberingSystem", "string", undefined, undefined);
  if (nu !== undefined && !/^[a-z\d]{3,8}(-[a-z\d]{3,8})*$/i.test(nu)) throw new RangeError("Invalid numberingSystem : " + nu);
  const hour12 = o.hour12 === undefined ? undefined : Boolean(o.hour12);
  let hourCycle = getOption(o, "hourCycle", "string", ["h11", "h12", "h23", "h24"], undefined);
  const zone = parseZone(o.timeZone);
  const d: any = { locale: r.locale, calendar: "gregory", numberingSystem: "latn", zone };
  d.weekday = getOption(o, "weekday", "string", ["narrow", "short", "long"], undefined);
  d.era = getOption(o, "era", "string", ["narrow", "short", "long"], undefined);
  d.year = getOption(o, "year", "string", ["2-digit", "numeric"], undefined);
  d.month = getOption(o, "month", "string", ["2-digit", "numeric", "narrow", "short", "long"], undefined);
  d.day = getOption(o, "day", "string", ["2-digit", "numeric"], undefined);
  d.dayPeriod = getOption(o, "dayPeriod", "string", ["narrow", "short", "long"], undefined);
  d.hour = getOption(o, "hour", "string", ["2-digit", "numeric"], undefined);
  d.minute = getOption(o, "minute", "string", ["2-digit", "numeric"], undefined);
  d.second = getOption(o, "second", "string", ["2-digit", "numeric"], undefined);
  d.fractionalSecondDigits = getNumberOption(o, "fractionalSecondDigits", 1, 3, undefined);
  d.timeZoneName = getOption(o, "timeZoneName", "string", ["short", "long", "shortOffset", "longOffset", "shortGeneric", "longGeneric"], undefined);
  getOption(o, "formatMatcher", "string", ["basic", "best fit"], "best fit");
  d.dateStyle = getOption(o, "dateStyle", "string", ["full", "long", "medium", "short"], undefined);
  d.timeStyle = getOption(o, "timeStyle", "string", ["full", "long", "medium", "short"], undefined);
  const explicit = dtfOptionNames.some(n => o[n] !== undefined);
  if ((d.dateStyle !== undefined || d.timeStyle !== undefined) && explicit) throw new TypeError("Can't set option " + dtfOptionNames.find(n => o[n] !== undefined) + " when " + (d.dateStyle !== undefined ? "dateStyle" : "timeStyle") + " is used");
  if (d.dateStyle === undefined && d.timeStyle === undefined && !explicit) {
    d.year = "numeric";
    d.month = "numeric";
    d.day = "numeric";
  }
  if (d.dateStyle !== undefined || d.timeStyle !== undefined) {
    const ds = d.dateStyle;
    const ts = d.timeStyle;
    if (ds === "full") Object.assign(d, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
    else if (ds === "long") Object.assign(d, { month: "long", day: "numeric", year: "numeric" });
    else if (ds === "medium") Object.assign(d, { month: "short", day: "numeric", year: "numeric" });
    else if (ds === "short") Object.assign(d, { month: "numeric", day: "numeric", year: "2-digit" });
    if (ts) {
      Object.assign(d, { hour: "numeric", minute: "2-digit" });
      if (ts !== "short") d.second = "2-digit";
      if (ts === "full") d.timeZoneName = "long";
      else if (ts === "long") d.timeZoneName = "short";
    }
  }
  const hasHour = d.hour !== undefined;
  if (hasHour) {
    if (hour12 !== undefined) hourCycle = hour12 ? "h12" : "h23";
    else if (hourCycle === undefined) hourCycle = r.ext.hc ?? "h12";
    d.hourCycle = hourCycle;
    d.hour12 = hourCycle === "h11" || hourCycle === "h12";
  }
  dtfData.set(self, d);
  return self;
}
Object.defineProperty(DateTimeFormat, "name", { value: "DateTimeFormat" });

function dateValue(v: any): number {
  const t = v === undefined ? Date.now() : v instanceof Date ? v.getTime() : Number(v);
  if (!Number.isFinite(t) || Math.abs(t) > 8.64e15) throw new RangeError("Invalid time value");
  return Math.trunc(t) + 0;
}

function pad2(n: number): string {
  return n < 10 ? "0" + n : String(n);
}

function dateParts(d: any, t: number): Part[] {
  // the fields: UTC or the zone's offset, else the local ones the engine's Date has
  let dt: Date;
  let y: number, mo: number, da: number, wd: number, h: number, mi: number, s: number, ms: number;
  if (d.zone) {
    dt = new Date(t + d.zone.offset * 60000);
    [y, mo, da, wd, h, mi, s, ms] = [dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate(), dt.getUTCDay(), dt.getUTCHours(), dt.getUTCMinutes(), dt.getUTCSeconds(), dt.getUTCMilliseconds()];
  } else {
    dt = new Date(t);
    [y, mo, da, wd, h, mi, s, ms] = [dt.getFullYear(), dt.getMonth(), dt.getDate(), dt.getDay(), dt.getHours(), dt.getMinutes(), dt.getSeconds(), dt.getMilliseconds()];
  }
  const parts: Part[] = [];
  const lit = (v: string) => parts.push({ type: "literal", value: v });
  const ps = (type: string, value: string) => parts.push({ type, value });
  const textMonth = d.month === "long" || d.month === "short" || d.month === "narrow";
  const monthText = d.month === "long" ? monthsLong[mo] : d.month === "short" ? monthsShort[mo] : d.month === "narrow" ? monthsLong[mo][0] : "";
  const yearStr = d.year === "2-digit" ? pad2(Math.abs(y) % 100) : String(y <= 0 ? 1 - y : y);
  const wdText = d.weekday === "long" ? daysLong[wd] : d.weekday === "short" ? daysShort[wd] : d.weekday === "narrow" ? daysLong[wd][0] : "";
  const hasDate = d.year !== undefined || d.month !== undefined || d.day !== undefined || d.weekday !== undefined;
  // the date
  if (hasDate) {
    if (textMonth) {
      if (d.weekday) {
        ps("weekday", wdText);
        if (d.month || d.day || d.year) lit(", ");
      }
      ps("month", monthText);
      if (d.day !== undefined) {
        lit(" ");
        ps("day", d.day === "2-digit" ? pad2(da) : String(da));
      }
      if (d.year !== undefined) {
        lit(d.day !== undefined ? ", " : " ");
        ps("year", yearStr);
      }
    } else {
      if (d.weekday) {
        ps("weekday", wdText);
        if (d.month || d.day || d.year) lit(", ");
      }
      const seq: [string, string][] = [];
      if (d.month !== undefined) seq.push(["month", d.month === "2-digit" ? pad2(mo + 1) : String(mo + 1)]);
      if (d.day !== undefined) seq.push(["day", d.day === "2-digit" ? pad2(da) : String(da)]);
      if (d.year !== undefined) seq.push(["year", yearStr]);
      seq.forEach(([t2, v], k) => {
        if (k) lit("/");
        ps(t2, v);
      });
    }
    if (d.era) {
      lit(" ");
      ps("era", d.era === "long" ? (y > 0 ? "Anno Domini" : "Before Christ") : d.era === "short" ? (y > 0 ? "AD" : "BC") : y > 0 ? "A" : "B");
    }
  }
  // the time
  const hasTime = d.hour !== undefined || d.minute !== undefined || d.second !== undefined || d.fractionalSecondDigits !== undefined;
  if (hasTime) {
    if (hasDate) lit(d.dateStyle === "full" || d.dateStyle === "long" ? " at " : ", ");
    const seq: [string, string][] = [];
    let h12 = h;
    if (d.hour !== undefined) {
      if (d.hour12) {
        h12 = h % 12;
        if (d.hourCycle === "h12" && h12 === 0) h12 = 12;
      } else if (d.hourCycle === "h24" && h === 0) h12 = 24;
      seq.push(["hour", d.hour === "2-digit" || (!d.hour12 && d.minute !== undefined) ? pad2(h12) : String(h12)]);
    }
    if (d.minute !== undefined) seq.push(["minute", d.hour !== undefined || d.second !== undefined ? pad2(mi) : d.minute === "2-digit" ? pad2(mi) : String(mi)]);
    if (d.second !== undefined) seq.push(["second", d.minute !== undefined || d.hour !== undefined ? pad2(s) : d.second === "2-digit" ? pad2(s) : String(s)]);
    seq.forEach(([t2, v], k) => {
      if (k) lit(":");
      ps(t2, v);
    });
    if (d.fractionalSecondDigits !== undefined) {
      if (seq.length) lit(".");
      ps("fractionalSecond", String(ms).padStart(3, "0").slice(0, d.fractionalSecondDigits));
    }
    if (d.hour !== undefined && d.hour12) {
      lit(" ");
      ps("dayPeriod", h < 12 ? "AM" : "PM");
    }
  } else if (d.dayPeriod !== undefined) {
    ps("dayPeriod", h < 12 ? "in the morning" : h < 18 ? "in the afternoon" : h < 21 ? "in the evening" : "at night");
  }
  if (d.timeZoneName !== undefined) {
    if (parts.length) lit(" ");
    const off = d.zone ? d.zone.offset : -new Date(t).getTimezoneOffset();
    const name = off === 0 ? (d.timeZoneName === "long" ? "Coordinated Universal Time" : d.timeZoneName === "longOffset" ? "GMT" : d.timeZoneName === "shortOffset" ? "GMT" : "UTC") : "GMT" + (off < 0 ? "-" : "+") + (d.timeZoneName === "longOffset" ? pad2(Math.floor(Math.abs(off) / 60)) + ":" + pad2(Math.abs(off) % 60) : String(Math.floor(Math.abs(off) / 60)) + (Math.abs(off) % 60 ? ":" + pad2(Math.abs(off) % 60) : ""));
    ps("timeZoneName", name);
  }
  return parts;
}

const dtfProto: any = {
  formatToParts(this: any, date?: any): Part[] {
    const d = dtfOf(this, "formatToParts");
    return dateParts(d, dateValue(date));
  },
  formatRange(this: any, a: any, b: any): string {
    const d = dtfOf(this, "formatRange");
    if (a === undefined || b === undefined) throw new TypeError("startDate or endDate is undefined");
    const x = dateParts(d, dateValue(a)).map(p => p.value).join("");
    const y = dateParts(d, dateValue(b)).map(p => p.value).join("");
    return x === y ? x : x + " – " + y;
  },
  formatRangeToParts(this: any, a: any, b: any): any[] {
    const d = dtfOf(this, "formatRangeToParts");
    if (a === undefined || b === undefined) throw new TypeError("startDate or endDate is undefined");
    const pa = dateParts(d, dateValue(a)).map(p => ({ ...p, source: "startRange" }));
    const pb = dateParts(d, dateValue(b)).map(p => ({ ...p, source: "endRange" }));
    return [...pa, { type: "literal", value: " – ", source: "shared" }, ...pb];
  },
  resolvedOptions(this: any): any {
    const d = dtfOf(this, "resolvedOptions");
    const r: any = { locale: d.locale, calendar: d.calendar, numberingSystem: d.numberingSystem, timeZone: d.zone ? d.zone.id : (globalThis as any).process?.env?.TZ || "UTC" };
    if (d.hourCycle !== undefined) {
      r.hourCycle = d.hourCycle;
      r.hour12 = d.hour12;
    }
    for (const n of dtfOptionNames) if (d[n] !== undefined) r[n] = d[n];
    if (d.dateStyle !== undefined) r.dateStyle = d.dateStyle;
    if (d.timeStyle !== undefined) r.timeStyle = d.timeStyle;
    return r;
  },
};
Object.defineProperty(DateTimeFormat.prototype, "format", {
  get(this: any) {
    const d = dtfOf(this, "format");
    const slot = this[bound];
    if (slot) return slot;
    const f = (date?: any) => dateParts(d, dateValue(date)).map(p => p.value).join("");
    Object.defineProperty(f, "name", { value: "" });
    Object.defineProperty(this, bound, { value: f, enumerable: false, configurable: true });
    return f;
  },
  configurable: true,
});
for (const k of Object.keys(dtfProto)) Object.defineProperty(DateTimeFormat.prototype, k, { value: dtfProto[k], writable: true, configurable: true });
Object.defineProperty(DateTimeFormat, "supportedLocalesOf", { value: function supportedLocalesOf_(l: any, o?: any) { return supportedLocalesOf(l, o); }, writable: true, configurable: true });
Object.defineProperty(DateTimeFormat.prototype, Symbol.toStringTag, { value: "Intl.DateTimeFormat", configurable: true });
Object.defineProperty(DateTimeFormat.prototype, "constructor", { value: DateTimeFormat, writable: true, configurable: true });

// ---------------------------------------------------------------------------------------------------------------------
// Intl.DisplayNames

const dnData = new WeakMap<object, any>();
const regionNames: Record<string, string> = { US: "United States", GB: "United Kingdom", DE: "Germany", FR: "France", JP: "Japan", CN: "China", IN: "India", BR: "Brazil", CA: "Canada", AU: "Australia", ES: "Spain", IT: "Italy", MX: "Mexico", RU: "Russia", KR: "South Korea", NL: "Netherlands", SE: "Sweden", CH: "Switzerland", NO: "Norway", DK: "Denmark", FI: "Finland", PL: "Poland", TR: "Türkiye", AR: "Argentina", EG: "Egypt", ZA: "South Africa", NZ: "New Zealand", IE: "Ireland", PT: "Portugal", BE: "Belgium", AT: "Austria", GR: "Greece", IL: "Israel", SA: "Saudi Arabia", UA: "Ukraine", UN: "United Nations", "419": "Latin America", "001": "world", "150": "Europe" };
const languageNames: Record<string, string> = { en: "English", fr: "French", de: "German", es: "Spanish", it: "Italian", pt: "Portuguese", nl: "Dutch", sv: "Swedish", ru: "Russian", ja: "Japanese", ko: "Korean", zh: "Chinese", ar: "Arabic", hi: "Hindi", he: "Hebrew", tr: "Turkish", pl: "Polish", uk: "Ukrainian", el: "Greek", th: "Thai", da: "Danish", fi: "Finnish", no: "Norwegian", cs: "Czech", hu: "Hungarian", id: "Indonesian", vi: "Vietnamese", "en-US": "American English", "en-GB": "British English", "es-MX": "Mexican Spanish", "fr-CA": "Canadian French", "pt-BR": "Brazilian Portuguese", "zh-Hans": "Simplified Chinese", "zh-Hant": "Traditional Chinese" };
const scriptNames: Record<string, string> = { Latn: "Latin", Cyrl: "Cyrillic", Arab: "Arabic", Hans: "Simplified Han", Hant: "Traditional Han", Jpan: "Japanese", Kore: "Korean", Deva: "Devanagari", Grek: "Greek", Hebr: "Hebrew", Thai: "Thai" };
const calendarNames: Record<string, string> = { gregory: "Gregorian Calendar", buddhist: "Buddhist Calendar", chinese: "Chinese Calendar", hebrew: "Hebrew Calendar", islamic: "Islamic Calendar", iso8601: "ISO-8601 Calendar", japanese: "Japanese Calendar" };
const fieldNames: Record<string, string> = { era: "era", year: "year", quarter: "quarter", month: "month", weekOfYear: "week", weekday: "day of the week", day: "day", dayPeriod: "AM/PM", hour: "hour", minute: "minute", second: "second", timeZoneName: "time zone" };

export class DisplayNames {
  constructor(locales?: any, options?: any) {
    if (new.target === undefined) throw new TypeError("Constructor Intl.DisplayNames requires 'new'");
    const r = resolveLocale(locales);
    if (options === undefined) throw new TypeError("Required option 'type' is missing");
    const o = getOptionsObject(options);
    getOption(o, "localeMatcher", "string", ["lookup", "best fit"], "best fit");
    const style = getOption(o, "style", "string", ["narrow", "short", "long"], "long");
    const type = getOption(o, "type", "string", ["language", "region", "script", "currency", "calendar", "dateTimeField"], undefined);
    if (type === undefined) throw new TypeError("Required option 'type' is missing");
    const fallback = getOption(o, "fallback", "string", ["code", "none"], "code");
    const languageDisplay = getOption(o, "languageDisplay", "string", ["dialect", "standard"], "dialect");
    dnData.set(this, { locale: r.locale, style, type, fallback, languageDisplay });
  }
  of(code: any): string | undefined {
    const d = dnData.get(this);
    if (!d) throw new TypeError("Method Intl.DisplayNames.prototype.of called on incompatible receiver " + String(this));
    const c = toStr(code);
    let name: string | undefined;
    let canon = c;
    switch (d.type) {
      case "region":
        if (!/^([a-z]{2}|\d{3})$/i.test(c)) throw new RangeError("invalid_argument");
        canon = c.toUpperCase();
        name = regionNames[canon];
        break;
      case "language": {
        if (!/^[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?$/i.test(c)) throw new RangeError("invalid_argument");
        canon = canonicalTag(c);
        name = d.languageDisplay === "dialect" ? languageNames[canon] : undefined;
        if (name === undefined) {
          const [lang, ...rest] = canon.split("-");
          const base = languageNames[lang];
          if (base !== undefined) {
            const extra = rest.map(x => scriptNames[x] ?? regionNames[x] ?? x);
            name = extra.length ? base + " (" + extra.join(", ") + ")" : base;
          }
        }
        break;
      }
      case "script":
        if (!/^[a-z]{4}$/i.test(c)) throw new RangeError("invalid_argument");
        canon = c[0].toUpperCase() + c.slice(1).toLowerCase();
        name = scriptNames[canon];
        break;
      case "currency":
        if (!/^[a-z]{3}$/i.test(c)) throw new RangeError("invalid_argument");
        canon = c.toUpperCase();
        name = currencyNames[canon] ? currencyNames[canon][0].replace(/^./, m => m.toUpperCase()).replace("Us ", "US ") : undefined;
        if (d.style !== "long" && currencySymbols[canon]) name = currencySymbols[canon];
        break;
      case "calendar":
        if (!/^[a-z\d]{3,8}(-[a-z\d]{3,8})*$/i.test(c)) throw new RangeError("invalid_argument");
        canon = c.toLowerCase();
        name = calendarNames[canon];
        break;
      default:
        if (!Object.prototype.hasOwnProperty.call(fieldNames, c)) throw new RangeError("invalid_argument");
        name = fieldNames[c];
    }
    if (name !== undefined) return name;
    return d.fallback === "code" ? canon : undefined;
  }
  resolvedOptions(): any {
    const d = dnData.get(this);
    if (!d) throw new TypeError("Method Intl.DisplayNames.prototype.resolvedOptions called on incompatible receiver " + String(this));
    const r: any = { locale: d.locale, style: d.style, type: d.type, fallback: d.fallback };
    if (d.type === "language") r.languageDisplay = d.languageDisplay;
    return r;
  }
  static supportedLocalesOf(l: any, o?: any): string[] {
    return supportedLocalesOf(l, o);
  }
}
defineClass(DisplayNames, "Intl.DisplayNames", ["of", "resolvedOptions"]);

// ---------------------------------------------------------------------------------------------------------------------
// Intl.Segmenter

const sgData = new WeakMap<object, any>();
const reWord = /(?:[\p{L}\p{N}\p{M}_]+(?:['’.:·][\p{L}\p{N}]+)*)|[ \t]+|\r\n|[\s\S]/gu;
const reSentence = /[^.!?\n]*(?:[.!?]+['")\]]*|\n)\s*|[^.!?\n]+$/g;

function segmentsOf(g: string, s: string): { segment: string; index: number; isWordLike?: boolean }[] {
  const out: { segment: string; index: number; isWordLike?: boolean }[] = [];
  if (g === "grapheme") {
    let i = 0;
    for (const c of graphemes(s)) {
      out.push({ segment: c, index: i });
      i += c.length;
    }
  } else if (g === "word") {
    for (const m of s.matchAll(reWord)) out.push({ segment: m[0], index: m.index!, isWordLike: /[\p{L}\p{N}]/u.test(m[0]) });
  } else {
    let last = 0;
    for (const m of s.matchAll(reSentence)) {
      if (m[0] === "") continue;
      out.push({ segment: m[0], index: m.index! });
      last = m.index! + m[0].length;
    }
    if (last < s.length) out.push({ segment: s.slice(last), index: last });
  }
  return out;
}

export class Segmenter {
  constructor(locales?: any, options?: any) {
    if (new.target === undefined) throw new TypeError("Constructor Intl.Segmenter requires 'new'");
    const r = resolveLocale(locales);
    const o = getOptionsObject(options);
    getOption(o, "localeMatcher", "string", ["lookup", "best fit"], "best fit");
    const granularity = getOption(o, "granularity", "string", ["grapheme", "word", "sentence"], "grapheme");
    sgData.set(this, { locale: r.locale, granularity });
  }
  segment(input: any): any {
    const d = sgData.get(this);
    if (!d) throw new TypeError("Method Intl.Segmenter.prototype.segment called on incompatible receiver " + String(this));
    const s = toStr(input);
    const list = segmentsOf(d.granularity, s);
    const make = (x: any) => (d.granularity === "word" ? { segment: x.segment, index: x.index, input: s, isWordLike: x.isWordLike } : { segment: x.segment, index: x.index, input: s });
    const segments: any = Object.create(SegmentsProto);
    Object.defineProperty(segments, "containing", {
      value: function containing(index?: any) {
        let n = Math.trunc(Number(index));
        if (Number.isNaN(n)) n = 0;
        if (n < 0 || n >= s.length) return undefined;
        for (const x of list) if (n >= x.index && n < x.index + x.segment.length) return make(x);
        return undefined;
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(segments, Symbol.iterator, {
      value: function () {
        let k = 0;
        const it: any = Object.create(SegmentIteratorProto);
        it.next = () => (k < list.length ? { value: make(list[k++]), done: false } : { value: undefined, done: true });
        return it;
      },
      writable: true,
      configurable: true,
    });
    return segments;
  }
  resolvedOptions(): any {
    const d = sgData.get(this);
    if (!d) throw new TypeError("Method Intl.Segmenter.prototype.resolvedOptions called on incompatible receiver " + String(this));
    return { locale: d.locale, granularity: d.granularity };
  }
  static supportedLocalesOf(l: any, o?: any): string[] {
    return supportedLocalesOf(l, o);
  }
}
defineClass(Segmenter, "Intl.Segmenter", ["segment", "resolvedOptions"]);
const SegmentsProto: any = {};
const SegmentIteratorProto: any = Object.create(Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]())));
Object.defineProperty(SegmentIteratorProto, Symbol.toStringTag, { value: "Segmenter String Iterator", configurable: true });

// ---------------------------------------------------------------------------------------------------------------------
// The Intl object

const currencyCodes = Object.keys(currencySymbols).concat(["CZK", "DKK", "HUF", "NOK", "PLN", "RUB", "SEK", "SGD", "THB", "TRY", "UAH", "ZAR", "AED", "SAR", "EGP", "IDR", "MYR", "PHP"]).sort();

function supportedValuesOf(key: any): string[] {
  const k = toStr(key);
  switch (k) {
    case "calendar":
      return ["gregory", "iso8601"];
    case "collation":
      return ["default"];
    case "currency":
      return currencyCodes.slice();
    case "numberingSystem":
      return ["latn"];
    case "timeZone":
      return ["UTC"];
    case "unit":
      return Object.keys(units).sort();
    default:
      throw new RangeError("Invalid key : " + k);
  }
}

const Intl: any = {};
Object.defineProperty(Intl, Symbol.toStringTag, { value: "Intl", configurable: true });
const members: [string, any][] = [
  ["getCanonicalLocales", function getCanonicalLocales(locales?: any) { return canonicalizeLocaleList(locales); }],
  ["supportedValuesOf", function supportedValuesOf_(key: any) { return supportedValuesOf(key); }],
  ["Collator", Collator],
  ["DateTimeFormat", DateTimeFormat],
  ["DisplayNames", DisplayNames],
  ["ListFormat", ListFormat],
  ["Locale", Locale],
  ["NumberFormat", NumberFormat],
  ["PluralRules", PluralRules],
  ["RelativeTimeFormat", RelativeTimeFormat],
  ["Segmenter", Segmenter],
];
for (const [k, v] of members) {
  Object.defineProperty(Intl, k, { value: v, writable: true, enumerable: false, configurable: true });
  // every service's constructor takes (locales, options) as optional: length 0 (Locale's two are required: 1)
  if (typeof v === "function" && v !== Locale && /^[A-Z]/.test(k)) Object.defineProperty(v, "length", { value: 0, configurable: true });
}
Object.defineProperty(Locale, "length", { value: 1, configurable: true });
Object.defineProperty(Intl.getCanonicalLocales, "name", { value: "getCanonicalLocales" });
Object.defineProperty(Intl.supportedValuesOf, "name", { value: "supportedValuesOf" });

export default Intl;
