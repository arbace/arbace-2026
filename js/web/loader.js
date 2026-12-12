// jsi's loader in the page (doc/js/SPEC.md §16.2, JS8.1; JSS69 (a)): the page's own script that starts jsi.wasm, Arbace's
// JavaScript engine built for js/wasm (go/arbace/jsi/web, bin/jsi build --wasm). Beside it in the page: Go's wasm_exec.js
// (the pinned TamaGo go1.27.1's lib/wasm/wasm_exec.js, unedited), jsi.wasm and the manifest engine.json:
//
//   {"key": KEY, "wasm": "jsi.wasm", "files": [PATH, ...], "entry": PATH, "runs": [RUN, ...]}
//
// KEY is jsi's key the page was made for (jsi.wasm refuses another). The files (the app's) are fetched here, each by its URL
// relative to this script, and served to jsi.wasm as a read-only file system, Node's fs as wasm_exec.js calls it, each at
// its URL's path; with them one more file, the page file (key, origin, entry and runs, their paths made URL paths the same
// way), whose path is jsi.wasm's one argument. jsi evaluates the app's modules (or a run's scripts), import.meta.url their
// URLs; its standard output (print's and console's lines) is appended to the page's <pre id="console">, its standard error
// goes to the browser's console. Without runs the entry runs as the app's module. No file of the app is evaluated by the
// browser's engine: only this loader and wasm_exec.js are.
const base = new URL(".", import.meta.url);
const get = async (path) => {
  const r = await fetch(new URL(path, base));
  if (!r.ok) throw new Error(`jsi's loader: ${path}: ${r.status} ${r.statusText}`);
  return r;
};
const pathOf = (path) => new URL(path, base).pathname;

const manifest = await (await get("engine.json")).json();
const files = new Map();
const encoder = new TextEncoder();
for (const path of manifest.files ?? []) files.set(pathOf(path), new Uint8Array(await (await get(path)).arrayBuffer()));
const pageFile = "/.jsi/page.json";
files.set(pageFile, encoder.encode(JSON.stringify({
  key: manifest.key,
  origin: base.origin,
  entry: manifest.entry ? pathOf(manifest.entry) : "",
  runs: (manifest.runs ?? []).map((r) => ({ ...r, files: r.files.map(pathOf) })),
})));

// the file system jsi.wasm reads (wasm_exec.js's calls: open, fstat, read, close, write and the rest refused)
const fail = (code) => Object.assign(new Error(code), { code });
const stat = (size) => ({
  dev: 0, ino: 0, mode: 0o100444, nlink: 1, uid: 0, gid: 0, rdev: 0, size, blksize: 4096, blocks: Math.ceil(size / 512),
  atimeMs: 0, mtimeMs: 0, ctimeMs: 0, isDirectory: () => false,
});
const open = new Map();
let nextFd = 3;
const pre = document.getElementById("console");
const decoders = [null, new TextDecoder("utf-8"), new TextDecoder("utf-8")];
const refuse = (cb) => cb(fail("EROFS"));
globalThis.fs = {
  constants: { O_WRONLY: 1, O_RDWR: 2, O_CREAT: 64, O_TRUNC: 512, O_APPEND: 1024, O_EXCL: 128, O_DIRECTORY: 65536 },
  writeSync(fd, buf) {
    const text = decoders[fd]?.decode(buf, { stream: true }) ?? "";
    if (fd === 1 && pre) pre.textContent += text;
    else if (text) console.error(text.replace(/\n$/, ""));
    return buf.length;
  },
  write(fd, buf, offset, length, position, cb) {
    if (fd !== 1 && fd !== 2) return cb(fail("EBADF"));
    cb(null, this.writeSync(fd, buf.subarray(offset, offset + length)));
  },
  open(path, flags, mode, cb) {
    if (flags & 3) return refuse(cb);
    const bytes = files.get(path);
    if (!bytes) return cb(fail("ENOENT"));
    open.set(nextFd, { bytes, pos: 0 });
    cb(null, nextFd++);
  },
  fstat(fd, cb) {
    const f = open.get(fd);
    f ? cb(null, stat(f.bytes.length)) : cb(fail("EBADF"));
  },
  stat(path, cb) {
    const bytes = files.get(path);
    bytes ? cb(null, stat(bytes.length)) : cb(fail("ENOENT"));
  },
  lstat(path, cb) { this.stat(path, cb); },
  read(fd, buf, offset, length, position, cb) {
    const f = open.get(fd);
    if (!f) return cb(fail("EBADF"));
    const at = position ?? f.pos;
    const n = Math.max(0, Math.min(length, f.bytes.length - at));
    buf.set(f.bytes.subarray(at, at + n), offset);
    if (position === null || position === undefined) f.pos += n;
    cb(null, n);
  },
  close(fd, cb) { open.delete(fd) ? cb(null) : cb(fail("EBADF")); },
  fsync(fd, cb) { cb(null); },
  readdir(path, cb) { cb(fail("ENOTDIR")); },
  readlink(path, cb) { cb(fail("EINVAL")); },
  chmod: (p, m, cb) => refuse(cb), chown: (p, u, g, cb) => refuse(cb), fchmod: (fd, m, cb) => refuse(cb),
  fchown: (fd, u, g, cb) => refuse(cb), ftruncate: (fd, l, cb) => refuse(cb), lchown: (p, u, g, cb) => refuse(cb),
  link: (p, l, cb) => refuse(cb), mkdir: (p, m, cb) => refuse(cb), rename: (f, t, cb) => refuse(cb),
  rmdir: (p, cb) => refuse(cb), symlink: (p, l, cb) => refuse(cb), truncate: (p, l, cb) => refuse(cb),
  unlink: (p, cb) => refuse(cb), utimes: (p, a, m, cb) => refuse(cb),
};

// wasm_exec.js after the file system (it puts placeholders where none is), then jsi.wasm
await import("./wasm_exec.js");
const go = new Go();
go.argv = ["jsi.wasm", pageFile];
const { instance } = await WebAssembly.instantiateStreaming(get(manifest.wasm ?? "jsi.wasm"), go.importObject);
await go.run(instance);
// a timeout the Go runtime scheduled and did not clear before it exited would resume an exited program (wasm_exec.js's
// "Go program has already exited"): the run is over, so none is left
for (const t of go._scheduledTimeouts.values()) clearTimeout(t);
go._scheduledTimeouts.clear();
