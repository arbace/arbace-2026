// Bun's ANSI-aware text utilities (doc/js/SPEC.md §17.2's JS10.14), as Bun's documentation states them (docs/runtime/utils.mdx,
// packages/bun-types/bun.d.ts) and its tests expect them: Bun.stringWidth, Bun.stripANSI, Bun.sliceAnsi and Bun.wrapAnsi over
// one recognizer of ECMA-48's escape sequences and one segmenter of extended grapheme clusters (UAX #29's rules, the
// properties by the RegExp engine's Unicode tables), so that the four agree on what is visible and how wide it is. Arbace's own,
// from the documentation, ECMA-48 and Unicode's UAX #29 and #11; wrapAnsi follows the wrap-ansi package's documented rules.

// ---------------------------------------------------------------------------------------------------------------------
// The recognizer: a string as text code points and escape sequences

const ESC = 0x1b;
const BEL = 0x07;

// an escape sequence: its raw text and what it is
//   kind "sgr": units, each one SGR parameter group ({code, text}); "link": OSC 8 (uri "" closes), with the spelling of its
//   introducer and terminator; "other": any other control sequence or string (invisible, never re-emitted at a cut)
interface Esc {
  raw: string;
  kind: "sgr" | "link" | "other";
  units?: { code: number; text: string }[];
  uri?: string;
  intro?: string;
  term?: string;
}

// tokens: text code points (t.cp) and escapes (t.esc), each with its UTF-16 span
interface Tok {
  i: number;
  j: number;
  cp: number; // -1 for an escape
  esc?: Esc;
  cl: number; // the grapheme cluster of a text token
}

function isFinalCSI(c: number): boolean {
  return c >= 0x40 && c <= 0x7e;
}

// scanString: a control string's end (DCS, SOS, PM, APC; OSC with BEL too) from k: [end, terminator] or [n, ""] unterminated
function scanString(s: string, k: number, bel: boolean): [number, string] {
  const n = s.length;
  while (k < n) {
    const c = s.charCodeAt(k);
    if (bel && c === BEL) return [k + 1, "\u0007"];
    if (c === 0x9c) return [k + 1, "\u009c"];
    if (c === ESC && k + 1 < n && s.charCodeAt(k + 1) === 0x5c) return [k + 2, "\u001b\\"];
    k++;
  }
  return [n, ""];
}

// sgrUnits: the parameter groups of an SGR's parameters (38/48/58 with their 5;n or 2;r;g;b, colon forms opaque); an empty
// parameter is 0
function sgrUnits(params: string, raw: string): { code: number; text: string }[] {
  const ps = params.split(";");
  const out: { code: number; text: string }[] = [];
  for (let k = 0; k < ps.length; k++) {
    const p = ps[k];
    let code: number;
    let group = p;
    if (p.indexOf(":") >= 0) code = parseInt(p.slice(0, p.indexOf(":")) || "0", 10);
    else {
      code = p === "" ? 0 : Number(p);
      if ((code === 38 || code === 48 || code === 58) && k + 1 < ps.length) {
        const mode = ps[k + 1];
        const take = mode === "5" ? 2 : mode === "2" ? 4 : 0;
        if (take) {
          group = ps.slice(k, k + 1 + take).join(";");
          k += take;
        }
      }
    }
    if (!Number.isFinite(code)) code = -1;
    out.push({ code, text: "\u001b[" + group + "m" });
  }
  if (out.length === 1) out[0].text = raw; // a single group keeps its spelling (C1's CSI too)
  return out;
}

// escapeAt: the escape sequence that starts at i (s[i] is ESC or a C1 introducer), its end and what it is
function escapeAt(s: string, i: number): [number, Esc] {
  const n = s.length;
  let c = s.charCodeAt(i);
  let k: number;
  let intro: string;
  if (c === ESC) {
    // ESC restarts: ESC ESC ... is one sequence, from the last ESC
    k = i + 1;
    while (k < n && s.charCodeAt(k) === ESC) k++;
    if (k >= n) return [n, { raw: s.slice(i, n), kind: "other" }];
    const d = s.charCodeAt(k);
    if (d === 0x5b) {
      k++;
      intro = "csi";
    } else if (d === 0x5d) {
      k++;
      intro = "\u001b]";
    } else if (d === 0x50 || d === 0x58 || d === 0x5e || d === 0x5f) {
      const [e] = scanString(s, k + 1, false);
      return [e, { raw: s.slice(i, e), kind: "other" }];
    } else if (d >= 0x20 && d <= 0x2f) {
      // nF: intermediates, then a final byte
      k++;
      while (k < n && s.charCodeAt(k) >= 0x20 && s.charCodeAt(k) <= 0x2f) k++;
      if (k < n && s.charCodeAt(k) >= 0x30 && s.charCodeAt(k) <= 0x7e) k++;
      return [k, { raw: s.slice(i, k), kind: "other" }];
    } else if (d >= 0x30 && d <= 0x7e) {
      return [k + 1, { raw: s.slice(i, k + 1), kind: "other" }];
    } else {
      return [k, { raw: s.slice(i, k), kind: "other" }];
    }
  } else if (c === 0x9b) {
    k = i + 1;
    intro = "csi";
  } else if (c === 0x9d) {
    k = i + 1;
    intro = "\u009d";
  } else if (c === 0x90 || c === 0x98 || c === 0x9e || c === 0x9f) {
    const [e] = scanString(s, i + 1, false);
    return [e, { raw: s.slice(i, e), kind: "other" }];
  } else {
    // 0x9c: a standalone string terminator
    return [i + 1, { raw: s.slice(i, i + 1), kind: "other" }];
  }
  if (intro === "csi") {
    // CSI: parameters and intermediates until a final byte; any other code point is payload; ESC aborts it
    const p0 = k;
    while (k < n) {
      const d = s.charCodeAt(k);
      if (d === ESC) return [k, { raw: s.slice(i, k), kind: "other" }];
      if (isFinalCSI(d)) break;
      k++;
    }
    if (k >= n) return [n, { raw: s.slice(i, n), kind: "other" }];
    const params = s.slice(p0, k);
    const raw = s.slice(i, k + 1);
    if (s.charCodeAt(k) === 0x6d && /^[0-9;:]*$/.test(params)) return [k + 1, { raw, kind: "sgr", units: sgrUnits(params, raw) }];
    return [k + 1, { raw, kind: "other" }];
  }
  // OSC: until BEL or ST; OSC 8 is a hyperlink
  const [e, term] = scanString(s, k, true);
  const raw = s.slice(i, e);
  if (term !== "") {
    const body = s.slice(k, e - term.length);
    if (body.startsWith("8;")) {
      const semi = body.indexOf(";", 2);
      if (semi >= 0) return [e, { raw, kind: "link", uri: body.slice(semi + 1), intro, term }];
    }
  }
  return [e, { raw, kind: "other" }];
}

function isIntroducer(c: number): boolean {
  return c === ESC || c === 0x9b || c === 0x9d || c === 0x90 || c === 0x98 || c === 0x9e || c === 0x9f || c === 0x9c;
}

// tokenize: text code points and escapes (countAnsi: no escape recognized, every code point text)
function tokenize(s: string, countAnsi = false): Tok[] {
  const out: Tok[] = [];
  const n = s.length;
  let i = 0;
  while (i < n) {
    const c = s.charCodeAt(i);
    if (!countAnsi && isIntroducer(c)) {
      const [e, esc] = escapeAt(s, i);
      out.push({ i, j: e, cp: -1, esc, cl: -1 });
      i = e;
      continue;
    }
    const cp = s.codePointAt(i)!;
    const w = cp > 0xffff ? 2 : 1;
    out.push({ i, j: i + w, cp, cl: -1 });
    i += w;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Grapheme clusters (UAX #29's extended clusters) and their widths (UAX #11's East Asian Width, emoji presentation)

const enum G {
  Other, CR, LF, Control, Extend, ZWJ, RI, Prepend, SpacingMark, L, V, T, LV, LVT,
}

const reExtend = /^[\p{Grapheme_Extend}\p{Emoji_Modifier}]$/u;
const reControl = /^[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]$/u;
const reSpacing = /^\p{Mc}$/u;
const rePict = /^\p{Extended_Pictographic}$/u;
const reZero = /^[\p{Mn}\p{Me}\p{Cf}\p{Grapheme_Extend}]$/u;

// Prepend (GraphemeBreakProperty.txt's list, Indic_Syllabic_Category=Consonant_Preceding_Repha and the prepended
// concatenation marks)
const prepend: number[] = [
  0x0600, 0x0605, 0x06dd, 0x06dd, 0x070f, 0x070f, 0x0890, 0x0891, 0x08e2, 0x08e2, 0x0d4e, 0x0d4e, 0x110bd, 0x110bd,
  0x110cd, 0x110cd, 0x111c2, 0x111c3, 0x113d1, 0x113d1, 0x1193f, 0x1193f, 0x11941, 0x11941, 0x11a3a, 0x11a3a, 0x11a84,
  0x11a89, 0x11d46, 0x11d46, 0x11f02, 0x11f02,
];

function inRanges(t: number[], cp: number): boolean {
  let lo = 0, hi = t.length / 2 - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cp < t[2 * mid]) hi = mid - 1;
    else if (cp > t[2 * mid + 1]) lo = mid + 1;
    else return true;
  }
  return false;
}

const gbCache = new Map<number, G>();

function gb(cp: number): G {
  if (cp < 0x7f) return cp === 0x0d ? G.CR : cp === 0x0a ? G.LF : cp < 0x20 ? G.Control : G.Other;
  const hit = gbCache.get(cp);
  if (hit !== undefined) return hit;
  let r: G;
  const ch = String.fromCodePoint(cp);
  if (cp === 0x200d) r = G.ZWJ;
  else if (cp >= 0x1f1e6 && cp <= 0x1f1ff) r = G.RI;
  else if (inRanges(prepend, cp)) r = G.Prepend;
  else if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0xa960 && cp <= 0xa97c)) r = G.L;
  else if ((cp >= 0x1160 && cp <= 0x11a7) || (cp >= 0xd7b0 && cp <= 0xd7c6)) r = G.V;
  else if ((cp >= 0x11a8 && cp <= 0x11ff) || (cp >= 0xd7cb && cp <= 0xd7fb)) r = G.T;
  else if (cp >= 0xac00 && cp <= 0xd7a3) r = (cp - 0xac00) % 28 === 0 ? G.LV : G.LVT;
  else if (cp === 0x200c || reExtend.test(ch)) r = G.Extend;
  else if (reControl.test(ch)) r = G.Control;
  else if (reSpacing.test(ch)) r = G.SpacingMark;
  else r = G.Other;
  gbCache.set(cp, r);
  return r;
}

const pictCache = new Map<number, boolean>();
function isPict(cp: number): boolean {
  if (cp < 0xa9) return false;
  let r = pictCache.get(cp);
  if (r === undefined) pictCache.set(cp, (r = rePict.test(String.fromCodePoint(cp))));
  return r;
}

// breakBetween: whether a cluster boundary lies between a and b (prev: the properties before a; pictZwj: the run ends in
// ExtPict Extend* ZWJ; riOdd: an odd count of RIs ends the run)
function breakBetween(a: G, b: G, bcp: number, pictZwj: boolean, riOdd: boolean): boolean {
  if (a === G.CR && b === G.LF) return false; // GB3
  if (a === G.Control || a === G.CR || a === G.LF) return true; // GB4
  if (b === G.Control || b === G.CR || b === G.LF) return true; // GB5
  if (a === G.L && (b === G.L || b === G.V || b === G.LV || b === G.LVT)) return false; // GB6
  if ((a === G.LV || a === G.V) && (b === G.V || b === G.T)) return false; // GB7
  if ((a === G.LVT || a === G.T) && b === G.T) return false; // GB8
  if (b === G.Extend || b === G.ZWJ) return false; // GB9
  if (b === G.SpacingMark) return false; // GB9a
  if (a === G.Prepend) return false; // GB9b
  if (a === G.ZWJ && pictZwj && isPict(bcp)) return false; // GB11
  if (a === G.RI && b === G.RI && riOdd) return false; // GB12, GB13
  return true;
}

// East Asian Wide and Fullwidth (EastAsianWidth.txt, in summary) and the emoji presentation blocks
const wideRanges: number[] = [
  0x1100, 0x115f, 0x231a, 0x231b, 0x2329, 0x232a, 0x23e9, 0x23ec, 0x23f0, 0x23f0, 0x23f3, 0x23f3, 0x25fd, 0x25fe,
  0x2614, 0x2615, 0x2648, 0x2653, 0x267f, 0x267f, 0x2693, 0x2693, 0x26a1, 0x26a1, 0x26aa, 0x26ab, 0x26bd, 0x26be,
  0x26c4, 0x26c5, 0x26ce, 0x26ce, 0x26d4, 0x26d4, 0x26ea, 0x26ea, 0x26f2, 0x26f3, 0x26f5, 0x26f5, 0x26fa, 0x26fa,
  0x26fd, 0x26fd, 0x2705, 0x2705, 0x270a, 0x270b, 0x2728, 0x2728, 0x274c, 0x274c, 0x274e, 0x274e, 0x2753, 0x2755,
  0x2757, 0x2757, 0x2795, 0x2797, 0x27b0, 0x27b0, 0x27bf, 0x27bf, 0x2b1b, 0x2b1c, 0x2b50, 0x2b50, 0x2b55, 0x2b55,
  0x2e80, 0x303e, 0x3041, 0x33ff, 0x3400, 0x4dbf, 0x4e00, 0x9fff, 0xa000, 0xa4cf, 0xa960, 0xa97f, 0xac00, 0xd7a3,
  0xf900, 0xfaff, 0xfe10, 0xfe19, 0xfe30, 0xfe6f, 0xff00, 0xff60, 0xffe0, 0xffe6, 0x16fe0, 0x16fe4, 0x16ff0, 0x16ff1,
  0x17000, 0x18cd5, 0x18d00, 0x18d08, 0x1aff0, 0x1b2fb, 0x1f004, 0x1f004, 0x1f0cf, 0x1f0cf, 0x1f18e, 0x1f18e,
  0x1f191, 0x1f19a, 0x1f200, 0x1f202, 0x1f210, 0x1f23b, 0x1f240, 0x1f248, 0x1f250, 0x1f251, 0x1f260, 0x1f265,
  0x1f300, 0x1f320, 0x1f32d, 0x1f335, 0x1f337, 0x1f37c, 0x1f37e, 0x1f393, 0x1f3a0, 0x1f3ca, 0x1f3cf, 0x1f3d3,
  0x1f3e0, 0x1f3f0, 0x1f3f4, 0x1f3f4, 0x1f3f8, 0x1f43e, 0x1f440, 0x1f440, 0x1f442, 0x1f4fc, 0x1f4ff, 0x1f53d,
  0x1f54b, 0x1f54e, 0x1f550, 0x1f567, 0x1f57a, 0x1f57a, 0x1f595, 0x1f596, 0x1f5a4, 0x1f5a4, 0x1f5fb, 0x1f64f,
  0x1f680, 0x1f6c5, 0x1f6cc, 0x1f6cc, 0x1f6d0, 0x1f6d2, 0x1f6d5, 0x1f6d7, 0x1f6dc, 0x1f6df, 0x1f6eb, 0x1f6ec,
  0x1f6f4, 0x1f6fc, 0x1f7e0, 0x1f7eb, 0x1f7f0, 0x1f7f0, 0x1f90c, 0x1f93a, 0x1f93c, 0x1f945, 0x1f947, 0x1f9ff,
  0x1fa70, 0x1fa7c, 0x1fa80, 0x1fa89, 0x1fa8f, 0x1fac6, 0x1face, 0x1fadc, 0x1fadf, 0x1fae9, 0x1faf0, 0x1faf8,
  0x20000, 0x2fffd, 0x30000, 0x3fffd,
];

// East Asian Ambiguous: the ones most text holds (Latin-1's, Greek and Cyrillic letters, box drawing, enclosed alphanumerics,
// the private use area)
const ambiguousLatin1 = new Set([0xa1, 0xa4, 0xa7, 0xa8, 0xaa, 0xad, 0xae, 0xb0, 0xb1, 0xb2, 0xb3, 0xb4, 0xb6, 0xb7, 0xb8, 0xb9,
  0xba, 0xbc, 0xbd, 0xbe, 0xbf, 0xc6, 0xd0, 0xd7, 0xd8, 0xde, 0xdf, 0xe0, 0xe1, 0xe6, 0xe8, 0xe9, 0xea, 0xec, 0xed, 0xf0, 0xf2,
  0xf3, 0xf7, 0xf8, 0xf9, 0xfa, 0xfc, 0xfe]);
function isAmbiguous(cp: number): boolean {
  return ambiguousLatin1.has(cp) || (cp >= 0x391 && cp <= 0x3c9) || (cp >= 0x401 && cp <= 0x451) || (cp >= 0x2500 && cp <= 0x257f) ||
    (cp >= 0x2460 && cp <= 0x24e9) || (cp >= 0xe000 && cp <= 0xf8ff);
}

const zeroCache = new Map<number, boolean>();
function isZero(cp: number): boolean {
  if (cp < 0x300) return false;
  let r = zeroCache.get(cp);
  if (r === undefined) zeroCache.set(cp, (r = cp === 0x200b || reZero.test(String.fromCodePoint(cp))));
  return r;
}

// cpWidth: one code point's columns (0 for controls, marks and format characters)
function cpWidth(cp: number, ambiguousNarrow: boolean): number {
  if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if (cp < 0x300) return !ambiguousNarrow && isAmbiguous(cp) ? 2 : 1;
  if (isZero(cp)) return 0;
  if (inRanges(wideRanges, cp) || (cp >= 0x1f3fb && cp <= 0x1f3ff)) return 2;
  if (!ambiguousNarrow && isAmbiguous(cp)) return 2;
  return 1;
}

// clusterWidth: a cluster's columns, from its code points
function clusterWidth(cps: number[], ambiguousNarrow: boolean): number {
  let k = 0;
  while (k < cps.length - 1 && gb(cps[k]) === G.Prepend) k++;
  const first = cps[k];
  if (first === 0x0d || first === 0x0a) return 0;
  if (first >= 0x1f1e6 && first <= 0x1f1ff) return cps.length > k + 1 && cps[k + 1] >= 0x1f1e6 && cps[k + 1] <= 0x1f1ff ? 2 : 1;
  if (first === 0x20e3) return 1; // a lone keycap mark shows its box
  if (gb(first) === G.Prepend) return 0;
  let w = cpWidth(first, ambiguousNarrow);
  if (w === 0) return 0;
  if (w === 1) {
    // emoji presentation (VS16) and keycaps are two columns
    for (let m = k + 1; m < cps.length; m++) if (cps[m] === 0xfe0f || cps[m] === 0x20e3) return 2;
  }
  return w;
}

// a run of text tokens segmented into clusters: tok.cl set, and the clusters' first and last token, width and column
interface Cluster {
  t0: number;
  t1: number;
  w: number;
  col: number;
}

function segment(toks: Tok[], ambiguousNarrow: boolean): Cluster[] {
  const cls: Cluster[] = [];
  let cur: Cluster | null = null;
  let cps: number[] = [];
  let prev = G.Control;
  let pictZwj = false;
  let pictRun = false; // ExtPict Extend* so far
  let riOdd = false;
  let col = 0;
  const close = () => {
    if (cur) {
      cur.w = clusterWidth(cps, ambiguousNarrow);
      cur.col = col;
      col += cur.w;
      cls.push(cur);
    }
  };
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.cp < 0) continue;
    const g = gb(t.cp);
    if (cur === null || breakBetween(prev, g, t.cp, pictZwj, riOdd)) {
      close();
      cur = { t0: k, t1: k, w: 0, col: 0 };
      cps = [];
      pictRun = false;
      pictZwj = false;
      riOdd = false;
    }
    cur.t1 = k;
    cps.push(t.cp);
    t.cl = cls.length;
    // GB11's state: ExtPict Extend* ZWJ
    if (isPict(t.cp)) {
      pictRun = true;
      pictZwj = false;
    } else if (g === G.Extend && pictRun) {
      pictZwj = false;
    } else if (g === G.ZWJ && pictRun) {
      pictZwj = true;
      pictRun = false;
    } else {
      pictRun = false;
      pictZwj = false;
    }
    riOdd = g === G.RI ? !riOdd : false;
    prev = g;
  }
  close();
  return cls;
}

// ---------------------------------------------------------------------------------------------------------------------
// stringWidth and stripANSI

function stripped(s: string): string {
  const toks = tokenize(s);
  let out = "";
  for (const t of toks) if (t.cp >= 0) out += s.slice(t.i, t.j);
  return out;
}

export function stringWidth(input: any, options?: any): number {
  const s = typeof input === "string" ? input : String(input ?? "");
  const countAnsi = !!options?.countAnsiEscapeCodes;
  const ambiguousNarrow = options?.ambiguousIsNarrow !== false;
  if (/^[\x20-\x7e]*$/.test(s)) return s.length;
  const toks = tokenize(s, countAnsi);
  let w = 0;
  for (const c of segment(toks, ambiguousNarrow)) w += c.w;
  // counted escapes: ESC itself is a column too
  if (countAnsi) for (const t of toks) if (t.cp === ESC) w++;
  return w;
}

export function stripANSI(input: any): string {
  const s = typeof input === "string" ? input : String(input);
  for (let k = 0; k < s.length; k++) if (isIntroducer(s.charCodeAt(k))) return stripped(s);
  return s;
}

// ---------------------------------------------------------------------------------------------------------------------
// The style state: the active SGR attributes in the order they were set, and the hyperlink

// an attribute's slot (one value a slot: a later color replaces an earlier one) and the code that closes it (0: unknown, a reset)
function slotOf(code: number): [string, number] | null {
  if (code === 1 || code === 2) return ["i" + code, 22];
  if (code === 3) return ["3", 23];
  if (code === 20) return ["20", 23];
  if (code === 4 || code === 21) return ["u" + code, 24];
  if (code === 5 || code === 6) return ["blink", 25];
  if (code === 7) return ["7", 27];
  if (code === 8) return ["8", 28];
  if (code === 9) return ["9", 29];
  if (code === 51 || code === 52) return ["f" + code, 54];
  if (code === 53) return ["53", 55];
  if (code === 73 || code === 74) return ["s" + code, 75];
  if ((code >= 30 && code <= 37) || code === 38 || (code >= 90 && code <= 97)) return ["fg", 39];
  if ((code >= 40 && code <= 47) || code === 48 || (code >= 100 && code <= 107)) return ["bg", 49];
  if (code === 58) return ["ul", 59];
  return null;
}

const closers = new Set([22, 23, 24, 25, 27, 28, 29, 39, 49, 54, 55, 59, 75]);

class Style {
  sgr: { slot: string; close: number; text: string }[] = [];
  link: Esc | null = null;

  clone(): Style {
    const c = new Style();
    c.sgr = this.sgr.slice();
    c.link = this.link;
    return c;
  }

  // apply: an escape's effect; returns whether it changed anything a close would (for the trailing closes)
  apply(e: Esc): boolean {
    if (e.kind === "link") {
      if (e.uri === "") {
        const had = this.link !== null;
        this.link = null;
        return had;
      }
      this.link = e;
      return false;
    }
    if (e.kind !== "sgr") return false;
    let closed = false;
    for (const u of e.units!) {
      if (u.code === 0) {
        if (this.sgr.length) closed = true;
        this.sgr = [];
      } else if (closers.has(u.code)) {
        const before = this.sgr.length;
        this.sgr = this.sgr.filter(x => x.close !== u.code);
        if (this.sgr.length !== before) closed = true;
      } else {
        const so = slotOf(u.code);
        const slot = so ? so[0] : "x" + u.code;
        const close = so ? so[1] : 0;
        this.sgr = this.sgr.filter(x => x.slot !== slot);
        this.sgr.push({ slot, close, text: u.text });
      }
    }
    return closed;
  }

  opens(): string {
    let o = "";
    for (const x of this.sgr) o += x.text;
    return o;
  }

  closesSgr(): string {
    let o = "";
    const seen = new Set<number>();
    for (let k = this.sgr.length - 1; k >= 0; k--) {
      const c = this.sgr[k].close;
      if (seen.has(c)) continue;
      seen.add(c);
      o += "\u001b[" + c + "m";
    }
    return o;
  }

  linkOpen(): string {
    return this.link ? this.link.raw : "";
  }

  linkClose(): string {
    return this.link ? this.link.intro + "8;;" + this.link.term : "";
  }
}

// pureClose: an escape that only closes (SGR codes all closers or 0; OSC 8 with no URI)
function pureClose(e: Esc): boolean {
  if (e.kind === "link") return e.uri === "";
  if (e.kind !== "sgr") return false;
  return e.units!.every(u => u.code === 0 || closers.has(u.code));
}

// ---------------------------------------------------------------------------------------------------------------------
// sliceAnsi

function toIntegerOrInfinity(v: any): number {
  const n = Number(v);
  if (Number.isNaN(n)) return 0;
  if (!Number.isFinite(n)) return n;
  return Math.trunc(n);
}

// emit: the clusters [c0, c1] of s with their styles: the state before c0 reopened (startE inside the SGR styles, outside the
// hyperlink), the tokens of the clusters as they are, then (endless) every token after, or the trailing closes up to the next
// visible cluster; then the hyperlink closed, endE, the SGR styles closed
function emit(s: string, toks: Tok[], cls: Cluster[], c0: number, c1: number, endless: boolean, startE: string, endE: string, zone = -Infinity): string {
  const a = cls[c0].t0, b = cls[c1].t1;
  // the state before the first token, kept with the tokens (a slice repeated over one string folds its prefix once)
  const folds: Map<number, Style> = ((toks as any).folds ??= new Map());
  let st0 = folds.get(a);
  if (!st0) {
    st0 = new Style();
    for (let k = 0; k < a; k++) if (toks[k].esc) st0.apply(toks[k].esc!);
    folds.set(a, st0);
  }
  const st = st0.clone();
  let out = st.opens() + startE + st.linkOpen();
  for (let k = a; k <= b; k++) {
    const t = toks[k];
    if (t.esc) st.apply(t.esc);
    out += s.slice(t.i, t.j);
  }
  if (endless) {
    for (let k = b + 1; k < toks.length; k++) {
      const t = toks[k];
      if (t.esc) st.apply(t.esc);
      out += s.slice(t.i, t.j);
    }
  } else {
    // the escapes before a cluster of the zone the ellipsis replaces (its columns before the cut) are kept: it inherits them
    let next = -1;
    for (let k = b + 1; k < toks.length && next < 0; k++) if (toks[k].cp >= 0) next = k;
    const inZone = next >= 0 && cls[toks[next].cl].col < zone;
    for (let k = b + 1; k < toks.length; k++) {
      const t = toks[k];
      if (t.esc) {
        if (inZone && k < next) {
          st.apply(t.esc);
          out += t.esc.raw;
        } else if (pureClose(t.esc)) {
          const probe = st.clone();
          if (probe.apply(t.esc)) {
            st.apply(t.esc);
            out += t.esc.raw;
          }
        }
        continue;
      }
      if (cls[t.cl].w > 0) break;
    }
  }
  return out + st.linkClose() + endE + st.closesSgr();
}

let memo: { s: string; narrow: boolean; toks: Tok[]; cls: Cluster[] } | null = null;

export function sliceAnsi(input: any, start?: any, end?: any, options?: any, ambiguous?: any): string {
  const s = typeof input === "string" ? input : String(input);
  let ellipsis = "";
  let ambiguousNarrow = true;
  if (typeof options === "string") ellipsis = options;
  else if (typeof options === "boolean") ambiguousNarrow = options;
  else if (options !== undefined && options !== null && typeof options === "object") {
    if (options.ellipsis !== undefined) ellipsis = String(options.ellipsis);
    if (options.ambiguousIsNarrow !== undefined) ambiguousNarrow = !!options.ambiguousIsNarrow;
  }
  if (typeof ambiguous === "boolean") ambiguousNarrow = ambiguous;
  // the last input's tokens and clusters kept: a slice repeated over one string is not tokenized again
  let toks: Tok[], cls: Cluster[];
  if (memo && memo.s === s && memo.narrow === ambiguousNarrow) ({ toks, cls } = memo);
  else {
    toks = tokenize(s);
    cls = segment(toks, ambiguousNarrow);
    memo = { s, narrow: ambiguousNarrow, toks, cls };
  }
  if (cls.length === 0) return "";
  const W = cls[cls.length - 1].col + cls[cls.length - 1].w;
  let a = start === undefined ? 0 : toIntegerOrInfinity(start);
  if (a < 0) a = Math.max(W + a, 0);
  let e = end === undefined ? Infinity : toIntegerOrInfinity(end);
  if (e < 0) e = Math.max(W + e, 0);
  // an end past the width keeps everything after the last cluster, as no end does
  const endless = e > W;
  // the plain selection: clusters whose first column lies in [a, e) (a wide one at the end goes in whole)
  let p0 = -1, p1 = -1;
  for (let k = 0; k < cls.length; k++) {
    const c = cls[k];
    if (c.col >= a && c.col < e) {
      if (p0 < 0) p0 = k;
      p1 = k;
    }
  }
  if (p0 < 0) return "";
  const noCut = !ellipsis;
  if (noCut) return emit(s, toks, cls, p0, p1, endless, "", "");
  const cutStart = a > 0;
  let cutEnd = false;
  for (const c of cls) if (c.w > 0 && (c.col >= e || c.col + c.w > e)) cutEnd = true;
  if (!cutStart && !cutEnd) return emit(s, toks, cls, p0, p1, endless, "", "");
  const ew = stringWidth(ellipsis);
  const a2 = cutStart ? a + ew : a;
  const e2 = cutEnd ? e - ew : e;
  let q0 = -1, q1 = -1;
  let visible = false;
  for (let k = 0; k < cls.length; k++) {
    const c = cls[k];
    if (c.col >= a2 && (cutEnd ? c.col + c.w <= e2 && (c.w > 0 || c.col < e2) : c.col < e2)) {
      if (q0 < 0) q0 = k;
      q1 = k;
      if (c.w > 0) visible = true;
    }
  }
  if (!visible) return ellipsis;
  // Bun reads the input as a stream: a cluster that ends at the end column with a close escape right after it is already
  // emitted, with its close, when the cut is found, and stays: the ellipsis follows the close (one column over the end)
  if (cutEnd && q1 >= 0 && q1 + 1 < cls.length) {
    const c = cls[q1 + 1];
    if (c.w > 0 && c.col + c.w === e && c.col < e2 && c.col >= a2 && c.t1 + 1 < toks.length && toks[c.t1 + 1].esc && pureClose(toks[c.t1 + 1].esc!)) q1++;
  }
  return emit(s, toks, cls, q0, q1, endless && !cutEnd, cutStart ? ellipsis : "", cutEnd ? ellipsis : "", cutEnd ? e : -Infinity);
}

// ---------------------------------------------------------------------------------------------------------------------
// wrapAnsi: the wrap-ansi package's documented behaviour (word wrapping by columns, hard breaks of long words, trimming, the
// styles and hyperlinks closed before each line break and reopened after it)

function visibleTrimRight(row: string): string {
  const words = row.split(" ");
  let last = words.length;
  while (last > 0 && stringWidth(words[last - 1]) === 0) last--;
  if (last === words.length) return row;
  return words.slice(0, last).join(" ") + words.slice(last).join("");
}

function wrapWord(rows: string[], word: string, columns: number) {
  const chars = [...word];
  let inEscape = false;
  let inLink = false;
  let visible = stringWidth(stripANSI(rows[rows.length - 1]));
  for (let k = 0; k < chars.length; k++) {
    const ch = chars[k];
    const w = stringWidth(ch);
    if (visible + w <= columns) rows[rows.length - 1] += ch;
    else {
      rows.push(ch);
      visible = 0;
    }
    if (ch === "\u001b") {
      inEscape = true;
      inLink = chars.slice(k + 1, k + 5).join("") === "]8;;";
    }
    if (inEscape) {
      if (inLink) {
        if (ch === "\u0007") {
          inEscape = false;
          inLink = false;
        }
      } else if (ch === "m") inEscape = false;
      continue;
    }
    visible += w;
    if (visible === columns && k < chars.length - 1) {
      rows.push("");
      visible = 0;
    }
  }
  if (!visible && rows[rows.length - 1].length > 0 && rows.length > 1) rows[rows.length - 2] += rows.pop();
}

function wrapLine(line: string, columns: number, hard: boolean, wordWrap: boolean, trim: boolean): string {
  if (trim && line.trim() === "") return "";
  const rows = [""];
  const words = line.split(" ");
  const lengths = words.map(w => stringWidth(w));
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    if (trim) rows[rows.length - 1] = rows[rows.length - 1].trimStart();
    let rowLength = stringWidth(rows[rows.length - 1]);
    if (index !== 0) {
      if (rowLength >= columns && (!wordWrap || !trim)) {
        rows.push("");
        rowLength = 0;
      }
      if (rowLength > 0 || !trim) {
        rows[rows.length - 1] += " ";
        rowLength++;
      }
    }
    if (hard && lengths[index] > columns) {
      const remaining = columns - rowLength;
      const breaksThisLine = 1 + Math.floor((lengths[index] - remaining - 1) / columns);
      const breaksNextLine = Math.floor((lengths[index] - 1) / columns);
      if (breaksNextLine < breaksThisLine) rows.push("");
      wrapWord(rows, word, columns);
      continue;
    }
    if (rowLength + lengths[index] > columns && rowLength > 0 && lengths[index] > 0) {
      if (!wordWrap && rowLength < columns) {
        wrapWord(rows, word, columns);
        continue;
      }
      rows.push("");
    }
    if (rowLength + lengths[index] > columns && !wordWrap) {
      wrapWord(rows, word, columns);
      continue;
    }
    rows[rows.length - 1] += word;
  }
  const done = trim ? rows.map(visibleTrimRight) : rows;
  const pre = done.join("\n");
  // the styles across the breaks: closed before each, reopened after
  const toks = tokenize(pre);
  const st = new Style();
  let out = "";
  for (const t of toks) {
    if (t.esc) {
      st.apply(t.esc);
      out += t.esc.raw;
      continue;
    }
    if (t.cp === 0x0a) {
      out += st.linkClose() + st.closesSgr() + "\n" + st.opens() + st.linkOpen();
      continue;
    }
    out += pre.slice(t.i, t.j);
  }
  return out;
}

export function wrapAnsi(input: any, columns: any, options?: any): string {
  const s = typeof input === "string" ? input : String(input);
  const cols = toIntegerOrInfinity(columns);
  const hard = !!options?.hard;
  const wordWrap = options?.wordWrap !== false;
  const trim = options?.trim !== false;
  if (!(cols > 0) || !Number.isFinite(cols)) return s;
  return s
    .normalize()
    .replaceAll("\r\n", "\n")
    .split("\n")
    .map(line => wrapLine(line, cols, hard, wordWrap, trim))
    .join("\n");
}

export default { stringWidth, stripANSI, sliceAnsi, wrapAnsi };
