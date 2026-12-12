// node:fs (doc/js/SPEC.md §17.2's JS10.4) as Node's documentation states it (fs.md): the synchronous, callback and
// promise forms over the host's mounts (the native, node_fs.go: a write only to a read-write mount, EROFS on a
// read-only one; a path outside the mounts EACCES), Stats and Dirent, the descriptors, the constants, and the streams
// createReadStream and createWriteStream over node:stream. A callback runs after the operation, at the loop's next turn
// (setImmediate's). fs.watch, watchFile and the descriptors' vectored I/O are refused by name. Arbace's own, from the
// documentation.
import n from "arbace:native/fs";
import bn from "arbace:native/buffer";
import { Buffer } from "node:buffer";
import { argType, nodeError, validateFunction, outOfRange } from "arbace:layer/internal/errors";
import { normalizeEncoding } from "arbace:layer/internal/encoding";
import { Glob } from "arbace:layer/bun/glob";

const g: any = globalThis;

export const constants = Object.freeze({
  F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1,
  COPYFILE_EXCL: 1, COPYFILE_FICLONE: 2, COPYFILE_FICLONE_FORCE: 4,
  O_RDONLY: 0, O_WRONLY: 1, O_RDWR: 2, O_CREAT: 64, O_EXCL: 128, O_NOCTTY: 256, O_TRUNC: 512, O_APPEND: 1024,
  O_DIRECTORY: 65536, O_NOATIME: 262144, O_NOFOLLOW: 131072, O_SYNC: 1052672, O_DSYNC: 4096, O_DIRECT: 16384,
  O_NONBLOCK: 2048,
  S_IFMT: 61440, S_IFREG: 32768, S_IFDIR: 16384, S_IFCHR: 8192, S_IFBLK: 24576, S_IFIFO: 4096, S_IFLNK: 40960,
  S_IFSOCK: 49152, S_IRWXU: 448, S_IRUSR: 256, S_IWUSR: 128, S_IXUSR: 64, S_IRWXG: 56, S_IRGRP: 32, S_IWGRP: 16,
  S_IXGRP: 8, S_IRWXO: 7, S_IROTH: 4, S_IWOTH: 2, S_IXOTH: 1,
  UV_FS_COPYFILE_EXCL: 1, UV_FS_O_FILEMAP: 0, UV_DIRENT_UNKNOWN: 0, UV_DIRENT_FILE: 1, UV_DIRENT_DIR: 2,
  UV_DIRENT_LINK: 3, UV_DIRENT_FIFO: 4, UV_DIRENT_SOCKET: 5, UV_DIRENT_CHAR: 6, UV_DIRENT_BLOCK: 7,
});
export const { F_OK, R_OK, W_OK, X_OK } = constants;

// pathOf is a path argument as a string: a string, a String object, a Buffer (UTF-8) or a file: URL.
function pathOf(p: any, name = "path"): string {
  if (typeof p === "string") {
    if (p.includes("\u0000")) {
      throw nodeError(TypeError, "ERR_INVALID_ARG_VALUE", "The argument '" + name + "' must be a string, Uint8Array, or URL without null bytes. Received " + JSON.stringify(p).replace(/"/g, "'"));
    }
    return p;
  }
  if (p instanceof Uint8Array) return bn.decode(p, "utf8");
  if (p instanceof String) return pathOf(p.valueOf(), name); // a String object, as Bun takes it (JS10.13)
  if (p && typeof p === "object" && typeof p.href === "string" && p.protocol !== undefined) {
    if (p.protocol !== "file:") throw nodeError(TypeError, "ERR_INVALID_URL_SCHEME", "The URL must be of scheme file");
    return decodeURIComponent(p.pathname);
  }
  throw argType(name, "of type string or an instance of Buffer or URL", p);
}

function optionsOf(o: any, def: any): any {
  if (o === undefined || o === null) return def;
  if (typeof o === "string") return { ...def, encoding: o };
  if (typeof o === "function") return def;
  if (typeof o !== "object") throw argType("options", "of type string or an instance of Object", o);
  return { ...def, ...o };
}

function encodingOf(enc: any): string | null {
  if (enc === undefined || enc === null || enc === "buffer") return enc === "buffer" ? "buffer" : null;
  const e = normalizeEncoding(enc);
  if (e === undefined) {
    throw nodeError(TypeError, "ERR_INVALID_ARG_VALUE", "The argument 'encoding' is invalid encoding. Received '" + enc + "'");
  }
  return e;
}

function decodeAs(b: any, enc: string | null): any {
  if (enc === null || enc === "buffer") return b;
  return b.toString(enc);
}

function nameAs(s: string, enc: string | null): any {
  return enc === "buffer" ? Buffer.from(s) : s;
}

function bytesOf(data: any, enc?: any, name = "data"): Uint8Array {
  if (typeof data === "string") return Buffer.from(data, encodingOf(enc) ?? "utf8");
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  throw argType(name, "of type string or an instance of Buffer, TypedArray, or DataView", data);
}

function modeOf(m: any, def: number): number {
  if (m === undefined || m === null) return def;
  if (typeof m === "string") {
    if (!/^[0-7]+$/.test(m)) throw nodeError(TypeError, "ERR_INVALID_ARG_VALUE", "The argument 'mode' must be a 32-bit unsigned integer or an octal string. Received '" + m + "'");
    return parseInt(m, 8);
  }
  if (typeof m !== "number") throw argType("mode", "of type number", m);
  return m;
}

function isFd(p: any): boolean {
  return typeof p === "number";
}

const S_IFMT = 61440;

export class Stats {
  dev!: number; mode!: number; nlink!: number; uid!: number; gid!: number; rdev!: number; blksize!: number;
  ino!: number; size!: number; blocks!: number; atimeMs!: number; mtimeMs!: number; ctimeMs!: number;
  birthtimeMs!: number; atime!: Date; mtime!: Date; ctime!: Date; birthtime!: Date;
  constructor(o?: any) {
    if (o) {
      for (const k of ["dev", "mode", "nlink", "uid", "gid", "rdev", "blksize", "ino", "size", "blocks", "atimeMs", "mtimeMs", "ctimeMs", "birthtimeMs"]) {
        (this as any)[k] = o[k];
      }
      this.atime = new Date(Math.floor(o.atimeMs));
      this.mtime = new Date(Math.floor(o.mtimeMs));
      this.ctime = new Date(Math.floor(o.ctimeMs));
      this.birthtime = new Date(Math.floor(o.birthtimeMs));
    }
  }
  isFile(): boolean {
    return (this.mode & S_IFMT) === 32768;
  }
  isDirectory(): boolean {
    return (this.mode & S_IFMT) === 16384;
  }
  isSymbolicLink(): boolean {
    return (this.mode & S_IFMT) === 40960;
  }
  isFIFO(): boolean {
    return (this.mode & S_IFMT) === 4096;
  }
  isSocket(): boolean {
    return (this.mode & S_IFMT) === 49152;
  }
  isCharacterDevice(): boolean {
    return (this.mode & S_IFMT) === 8192;
  }
  isBlockDevice(): boolean {
    return (this.mode & S_IFMT) === 24576;
  }
}

function bigStats(o: any): any {
  const s: any = new Stats(o);
  for (const k of ["dev", "mode", "nlink", "uid", "gid", "rdev", "blksize", "ino", "size", "blocks"]) s[k] = BigInt(o[k]);
  for (const k of ["atime", "mtime", "ctime", "birthtime"]) {
    s[k + "Ms"] = BigInt(Math.floor(o[k + "Ms"]));
    s[k + "Ns"] = BigInt(Math.floor(o[k + "Ms"] * 1e6));
  }
  const mode = Number(s.mode);
  for (const m of ["isFile", "isDirectory", "isSymbolicLink", "isFIFO", "isSocket", "isCharacterDevice", "isBlockDevice"]) {
    s[m] = () => (Stats.prototype as any)[m].call({ mode });
  }
  return s;
}

function statsOf(o: any, opts?: any): any {
  return opts?.bigint ? bigStats(o) : new Stats(o);
}

export class Dirent {
  name: any;
  parentPath: string;
  path: string;
  #kind: string;
  constructor(name: any, kind: string, parent: string) {
    this.name = name;
    this.parentPath = parent;
    this.path = parent;
    this.#kind = kind;
  }
  isFile(): boolean {
    return this.#kind === "file";
  }
  isDirectory(): boolean {
    return this.#kind === "dir";
  }
  isSymbolicLink(): boolean {
    return this.#kind === "link";
  }
  isFIFO(): boolean {
    return false;
  }
  isSocket(): boolean {
    return false;
  }
  isCharacterDevice(): boolean {
    return false;
  }
  isBlockDevice(): boolean {
    return false;
  }
}

// The synchronous forms.

export function existsSync(p: any): boolean {
  try {
    return n.exists(pathOf(p));
  } catch {
    return false;
  }
}

export function accessSync(p: any, mode = F_OK): void {
  n.access(pathOf(p), mode);
}

export function statSync(p: any, options?: any): any {
  try {
    return statsOf(n.stat(pathOf(p), true), options);
  } catch (e: any) {
    if (options?.throwIfNoEntry === false && e?.code === "ENOENT") return undefined;
    throw e;
  }
}

export function lstatSync(p: any, options?: any): any {
  try {
    return statsOf(n.stat(pathOf(p), false), options);
  } catch (e: any) {
    if (options?.throwIfNoEntry === false && e?.code === "ENOENT") return undefined;
    throw e;
  }
}

export function fstatSync(fd: number, options?: any): any {
  return statsOf(n.fstat(fd), options);
}

export function readFileSync(p: any, options?: any): any {
  const o = optionsOf(options, { flag: "r" });
  const enc = encodingOf(o.encoding);
  let b: any;
  if (isFd(p)) {
    const chunks: any[] = [];
    for (;;) {
      const c = Buffer.alloc(65536);
      const k = n.read(p, c, -1);
      if (k === 0) break;
      chunks.push(c.subarray(0, k));
    }
    b = Buffer.concat(chunks);
  } else b = Buffer.from(n.readFile(pathOf(p)));
  return decodeAs(b, enc);
}

function writeAll(fd: number, b: Uint8Array): void {
  let off = 0;
  while (off < b.length) off += n.write(fd, b.subarray(off), -1);
}

export function writeFileSync(p: any, data: any, options?: any): void {
  const o = optionsOf(options, { encoding: "utf8", mode: 0o666, flag: "w" });
  const b = bytesOf(data, o.encoding);
  if (isFd(p)) return writeAll(p, b);
  n.writeFile(pathOf(p), b, String(o.flag), modeOf(o.mode, 0o666));
}

export function appendFileSync(p: any, data: any, options?: any): void {
  const o = optionsOf(options, { encoding: "utf8", mode: 0o666, flag: "a" });
  writeFileSync(p, data, o);
}

function readdirOf(dir: string, o: any): any[] {
  const enc = encodingOf(o.encoding);
  const out: any[] = [];
  const walk = (d: string, rel: string) => {
    for (const [name, kind] of n.readdir(d) as [string, string][]) {
      const r = rel ? rel + "/" + name : name;
      if (o.withFileTypes) out.push(new Dirent(nameAs(name, enc), kind, d));
      else out.push(nameAs(r, enc));
      if (o.recursive && kind === "dir") walk(d + "/" + name, r);
    }
  };
  walk(dir.replace(/\/+$/, "") || "/", "");
  return out;
}

export function readdirSync(p: any, options?: any): any[] {
  return readdirOf(pathOf(p), optionsOf(options, { encoding: "utf8" }));
}

export function mkdirSync(p: any, options?: any): any {
  const o = typeof options === "number" || typeof options === "string" ? { mode: options } : options ?? {};
  const r = n.mkdir(pathOf(p), !!o.recursive, modeOf(o.mode, 0o777));
  return o.recursive ? r : undefined;
}

export function rmSync(p: any, options?: any): void {
  const o = options ?? {};
  n.rm(pathOf(p), !!o.recursive, !!o.force, "");
}

export function rmdirSync(p: any, options?: any): void {
  const o = options ?? {};
  if (o.recursive) n.rm(pathOf(p), true, false, "");
  else n.rm(pathOf(p), false, false, "dir");
}

export function unlinkSync(p: any): void {
  n.rm(pathOf(p), false, false, "file");
}

export function renameSync(from: any, to: any): void {
  n.rename(pathOf(from, "oldPath"), pathOf(to, "newPath"));
}

export function copyFileSync(from: any, to: any, mode = 0): void {
  n.copyFile(pathOf(from, "src"), pathOf(to, "dest"), (mode & 1) !== 0);
}

export function cpSync(from: any, to: any, options?: any): void {
  const o = options ?? {};
  const src = pathOf(from, "src"), dst = pathOf(to, "dest");
  const st = lstatSync(src);
  if (st.isDirectory()) {
    if (!o.recursive) {
      throw nodeError(Error, "ERR_FS_EISDIR", "Recursive option is required to copy a directory: " + src);
    }
    mkdirSync(dst, { recursive: true });
    for (const [name] of n.readdir(src) as [string, string][]) cpSync(src + "/" + name, dst + "/" + name, o);
    return;
  }
  if (o.filter && !o.filter(src, dst)) return;
  const exists = existsSync(dst);
  if (exists && o.force === false) {
    if (o.errorOnExist) throw nodeError(Error, "ERR_FS_CP_EEXIST", "Target already exists: cp returned EEXIST (" + dst + " already exists)");
    return;
  }
  n.copyFile(src, dst, false);
}

export function realpathSync(p: any, options?: any): any {
  const o = optionsOf(options, { encoding: "utf8" });
  return nameAs(n.realpath(pathOf(p)), encodingOf(o.encoding));
}
realpathSync.native = realpathSync;

export function readlinkSync(p: any, options?: any): any {
  const o = optionsOf(options, { encoding: "utf8" });
  return nameAs(n.readlink(pathOf(p)), encodingOf(o.encoding));
}

export function symlinkSync(target: any, p: any, _type?: any): void {
  n.symlink(pathOf(target, "target"), pathOf(p));
}

export function chmodSync(p: any, mode: any): void {
  n.chmod(pathOf(p), modeOf(mode, 0));
}
export const lchmodSync = undefined;

export function chownSync(p: any, _uid: number, _gid: number): void {
  n.access(pathOf(p), F_OK);
}
export const lchownSync = chownSync;

export function truncateSync(p: any, len = 0): void {
  if (isFd(p)) return n.ftruncate(p, len);
  n.truncate(pathOf(p), len);
}

export function ftruncateSync(fd: number, len = 0): void {
  n.ftruncate(fd, len);
}

function timeOf(t: any, name: string): number {
  if (t instanceof Date) return t.getTime();
  if (typeof t === "number") return t * 1000;
  if (typeof t === "string" && t !== "" && !Number.isNaN(Number(t))) return Number(t) * 1000;
  throw argType(name, "of type number or an instance of Date", t);
}

export function utimesSync(p: any, atime: any, mtime: any): void {
  n.utimes(pathOf(p), timeOf(atime, "atime"), timeOf(mtime, "mtime"));
}
export const lutimesSync = utimesSync;

export function futimesSync(fd: number, atime: any, mtime: any): void {
  n.utimes(n.fdPath(fd), timeOf(atime, "atime"), timeOf(mtime, "mtime"));
}

export function mkdtempSync(prefix: any, options?: any): any {
  const o = optionsOf(options, { encoding: "utf8" });
  return nameAs(n.mkdtemp(pathOf(prefix, "prefix")), encodingOf(o.encoding));
}

const numericFlags: any = { 0: "r", 2: "r+", 577: "w", 705: "wx", 578: "w+", 706: "wx+", 1089: "a", 1217: "ax", 1090: "a+", 1218: "ax+" };

function flagsOf(f: any): string {
  if (f === undefined || f === null) return "r";
  if (typeof f === "number") {
    const s = numericFlags[f];
    if (s === undefined) throw nodeError(TypeError, "ERR_INVALID_ARG_VALUE", "The argument 'flags' is invalid. Received " + f);
    return s;
  }
  if (!/^(r|rs|sr|r\+|rs\+|sr\+|w|wx|xw|w\+|wx\+|xw\+|a|ax|xa|as|sa|a\+|ax\+|xa\+|as\+|sa\+)$/.test(f)) {
    throw nodeError(TypeError, "ERR_INVALID_ARG_VALUE", "The argument 'flags' is invalid. Received '" + f + "'");
  }
  return f;
}

export function openSync(p: any, flags?: any, mode?: any): number {
  return n.open(pathOf(p), flagsOf(flags), modeOf(mode, 0o666));
}

export function closeSync(fd: number): void {
  if (typeof fd !== "number") throw argType("fd", "of type number", fd);
  n.close(fd);
}

export function readSync(fd: number, buffer: any, offsetOrOptions?: any, length?: number, position?: any): number {
  if (!ArrayBuffer.isView(buffer)) throw argType("buffer", "an instance of Buffer, TypedArray, or DataView", buffer);
  let offset = offsetOrOptions;
  if (offsetOrOptions !== null && typeof offsetOrOptions === "object") {
    ({ offset = 0, length = buffer.byteLength - offset, position = null } = offsetOrOptions);
  }
  offset ??= 0;
  length ??= buffer.byteLength - offset;
  if (offset < 0 || offset > buffer.byteLength) throw outOfRange("offset", ">= 0 && <= " + buffer.byteLength, offset);
  if (length < 0 || offset + length > buffer.byteLength) throw outOfRange("length", ">= 0 && <= " + (buffer.byteLength - offset), length);
  const v = new Uint8Array(buffer.buffer, buffer.byteOffset + offset, length);
  const pos = position === null || position === undefined || position === -1 ? -1 : Number(position);
  return n.read(fd, v, pos);
}

export function writeSync(fd: number, data: any, a?: any, b?: any, c?: any): number {
  let bytes: Uint8Array, pos: any;
  if (typeof data === "string") {
    pos = a;
    bytes = Buffer.from(data, b ?? "utf8");
  } else {
    if (!ArrayBuffer.isView(data)) throw argType("buffer", "of type string or an instance of Buffer, TypedArray, or DataView", data);
    let offset = a, length = b;
    pos = c;
    if (a !== null && typeof a === "object") ({ offset = 0, length, position: pos = null } = a);
    offset ??= 0;
    length ??= data.byteLength - offset;
    bytes = new Uint8Array(data.buffer, data.byteOffset + offset, length);
  }
  return n.write(fd, bytes, pos === null || pos === undefined ? -1 : Number(pos));
}

export function fsyncSync(fd: number): void {
  n.fstat(fd);
}
export const fdatasyncSync = fsyncSync;

export function opendirSync(p: any, options?: any): any {
  return new Dir(pathOf(p), readdirSync(p, { ...options, withFileTypes: true }));
}

export class Dir {
  path: string;
  #entries: any[];
  #closed = false;
  constructor(p: string, entries: any[]) {
    this.path = p;
    this.#entries = entries;
  }
  readSync(): any {
    if (this.#closed) throw nodeError(Error, "ERR_DIR_CLOSED", "Directory handle was closed");
    return this.#entries.shift() ?? null;
  }
  read(cb?: any): any {
    if (cb) {
      later(() => cb(null, this.readSync()));
      return;
    }
    return Promise.resolve().then(() => this.readSync());
  }
  closeSync(): void {
    if (this.#closed) throw nodeError(Error, "ERR_DIR_CLOSED", "Directory handle was closed");
    this.#closed = true;
  }
  close(cb?: any): any {
    if (cb) {
      later(() => cb(null, this.closeSync()));
      return;
    }
    return Promise.resolve().then(() => this.closeSync());
  }
  async *[Symbol.asyncIterator](): AsyncGenerator<any> {
    try {
      let e;
      while ((e = this.readSync()) !== null) yield e;
    } finally {
      if (!this.#closed) this.closeSync();
    }
  }
}

function refused(name: string): () => never {
  return () => {
    throw nodeError(Error, "ERR_METHOD_NOT_IMPLEMENTED", "The " + name + " method is not implemented (Arbace's Bun layer, JS10.4)");
  };
}
export const watch = refused("fs.watch");
export const watchFile = refused("fs.watchFile");
export const unwatchFile = refused("fs.unwatchFile");
export const readvSync = refused("fs.readvSync");
export const writevSync = refused("fs.writevSync");

// The callback forms: the operation at once, its result to the callback at the loop's next turn.

function later(f: () => void): void {
  g.setImmediate(f);
}

function callbackForm(sync: (...a: any[]) => any, arity: number, map?: (r: any) => any[]): any {
  return function (...args: any[]) {
    let cb = args[args.length - 1];
    if (typeof cb !== "function") throw argType("cb", "of type function", cb);
    args.pop();
    void arity;
    let r: any;
    try {
      r = sync(...args);
    } catch (e) {
      later(() => cb(e));
      return;
    }
    later(() => (map ? cb(null, ...map(r)) : r === undefined ? cb(null) : cb(null, r)));
  };
}

export const access = callbackForm(accessSync, 2);
export const stat = callbackForm(statSync, 2);
export const lstat = callbackForm(lstatSync, 2);
export const fstat = callbackForm(fstatSync, 2);
export const readFile = callbackForm(readFileSync, 2);
export const writeFile = callbackForm(writeFileSync, 3);
export const appendFile = callbackForm(appendFileSync, 3);
export const readdir = callbackForm(readdirSync, 2);
export const mkdir = callbackForm(mkdirSync, 2);
export const rm = callbackForm(rmSync, 2);
export const rmdir = callbackForm(rmdirSync, 2);
export const unlink = callbackForm(unlinkSync, 1);
export const rename = callbackForm(renameSync, 2);
export const copyFile = callbackForm(copyFileSync, 3);
export const cp = callbackForm(cpSync, 3);
export const realpath: any = callbackForm(realpathSync, 2);
realpath.native = realpath;
export const readlink = callbackForm(readlinkSync, 2);
export const symlink = callbackForm(symlinkSync, 3);
export const chmod = callbackForm(chmodSync, 2);
export const chown = callbackForm(chownSync, 3);
export const lchown = chown;
export const truncate = callbackForm(truncateSync, 2);
export const ftruncate = callbackForm(ftruncateSync, 2);
export const utimes = callbackForm(utimesSync, 3);
export const lutimes = utimes;
export const futimes = callbackForm(futimesSync, 3);
export const mkdtemp = callbackForm(mkdtempSync, 2);
export const open = callbackForm(openSync, 3);
export const close = function (fd: number, cb?: any) {
  if (cb === undefined) cb = () => {};
  return callbackForm(closeSync, 1)(fd, cb);
};
export const fsync = callbackForm(fsyncSync, 1);
export const fdatasync = fsync;
export const opendir = callbackForm(opendirSync, 2);

export function exists(p: any, cb: any): void {
  validateFunction(cb, "cb");
  const r = existsSync(p);
  later(() => cb(r));
}

export function read(fd: number, buffer: any, offset?: any, length?: any, position?: any, cb?: any): void {
  const args = [...arguments];
  cb = args.pop();
  validateFunction(cb, "cb");
  let buf = args[1];
  if (buf === undefined || (buf !== null && typeof buf === "object" && !ArrayBuffer.isView(buf))) {
    const o = buf ?? {};
    buf = o.buffer ?? Buffer.alloc(16384);
    args[1] = buf;
    args[2] = { offset: o.offset ?? 0, length: o.length ?? buf.byteLength - (o.offset ?? 0), position: o.position ?? null };
  }
  let k: number;
  try {
    k = (readSync as any)(...args);
  } catch (e) {
    later(() => cb(e));
    return;
  }
  later(() => cb(null, k, buf));
}

export function write(fd: number, data: any, ...rest: any[]): void {
  const cb = rest.pop();
  validateFunction(cb, "cb");
  let k: number;
  try {
    k = writeSync(fd, data, ...rest);
  } catch (e) {
    later(() => cb(e));
    return;
  }
  later(() => cb(null, k, data));
}

export const readv = refused("fs.readv");
export const writev = refused("fs.writev");

// The promise forms (node:fs/promises).

export class FileHandle {
  fd: number;
  #closed = false;
  constructor(fd: number) {
    this.fd = fd;
  }
  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    closeSync(this.fd);
  }
  async stat(options?: any): Promise<any> {
    return fstatSync(this.fd, options);
  }
  async readFile(options?: any): Promise<any> {
    return readFileSync(this.fd, options);
  }
  async writeFile(data: any, options?: any): Promise<void> {
    const o = optionsOf(options, { encoding: "utf8" });
    writeAll(this.fd, bytesOf(data, o.encoding));
  }
  async appendFile(data: any, options?: any): Promise<void> {
    return this.writeFile(data, options);
  }
  async read(buffer?: any, offset?: any, length?: any, position?: any): Promise<any> {
    if (buffer === undefined || (buffer !== null && typeof buffer === "object" && !ArrayBuffer.isView(buffer))) {
      const o = buffer ?? {};
      buffer = o.buffer ?? Buffer.alloc(16384);
      offset = o.offset ?? 0;
      length = o.length ?? buffer.byteLength - offset;
      position = o.position ?? null;
    }
    const bytesRead = readSync(this.fd, buffer, offset, length, position);
    return { bytesRead, buffer };
  }
  async write(data: any, a?: any, b?: any, c?: any): Promise<any> {
    const bytesWritten = writeSync(this.fd, data, a, b, c);
    return { bytesWritten, buffer: data };
  }
  async truncate(len = 0): Promise<void> {
    ftruncateSync(this.fd, len);
  }
  async sync(): Promise<void> {
    fsyncSync(this.fd);
  }
  async datasync(): Promise<void> {
    fsyncSync(this.fd);
  }
  async chmod(mode: any): Promise<void> {
    chmodSync(n.fdPath(this.fd), mode);
  }
  async utimes(atime: any, mtime: any): Promise<void> {
    futimesSync(this.fd, atime, mtime);
  }
  async *readLines(options?: any): AsyncGenerator<string> {
    const text: string = readFileSync(this.fd, { encoding: options?.encoding ?? "utf8" });
    const lines = text.split(/\r?\n/);
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    for (const l of lines) yield l;
  }
  createReadStream(options?: any): any {
    return createReadStream(null, { ...options, fd: this });
  }
  createWriteStream(options?: any): any {
    return createWriteStream(null, { ...options, fd: this });
  }
  async [Symbol.asyncDispose ?? Symbol.for("Symbol.asyncDispose")](): Promise<void> {
    return this.close();
  }
}

function promiseForm(sync: (...a: any[]) => any): any {
  return async function (...args: any[]) {
    return sync(...args);
  };
}

// glob, globSync and promises.glob (JS10.13), as Node's documentation states them (fs.md): one pattern or an array of
// them, matched by Bun.Glob's matcher (bun/glob.ts) against the paths below options.cwd (process.cwd() when absent),
// relative and with "/"; the walk starts at a pattern's literal leading segments and descends no deeper than its segments
// unless it holds "**" ("a/**" matching "a" too); options.exclude, a function given the path (a Dirent with withFileTypes)
// or an array of patterns, prunes what it matches with what lies below; withFileTypes yields Dirents.
function globArgs(pattern: any, options: any): { patterns: string[]; cwd: string; exclude: any; types: boolean; follow: boolean } {
  const patterns = Array.isArray(pattern) ? pattern : [pattern];
  for (const p of patterns) if (typeof p !== "string") throw argType("pattern", "of type string or an instance of Array", pattern);
  if (options !== undefined && options !== null && typeof options !== "object") throw argType("options", "of type object", options);
  const o = options ?? {};
  const ex = o.exclude;
  if (ex !== undefined && typeof ex !== "function" && !Array.isArray(ex)) throw argType("options.exclude", "of type function or an instance of Array", ex);
  if (o.followSymlinks !== undefined && typeof o.followSymlinks !== "boolean") throw argType("options.followSymlinks", "of type boolean", o.followSymlinks);
  const cwd = o.cwd === undefined ? (globalThis as any).process.cwd() : pathOf(o.cwd, "options.cwd");
  return { patterns, cwd, exclude: ex, types: !!o.withFileTypes, follow: !!o.followSymlinks };
}

function globRun(a: ReturnType<typeof globArgs>): any[] {
  const out: any[] = [];
  const seen = new Set<string>();
  const exGlobs = Array.isArray(a.exclude) ? a.exclude.map((p: string) => new Glob(p)) : [];
  const abs = (rel: string) => (rel.startsWith("/") ? rel : rel === "" ? a.cwd : a.cwd + "/" + rel);
  const direntOf = (rel: string): any => {
    const full = abs(rel);
    const i = full.lastIndexOf("/");
    const st = lstatSync(full, { throwIfNoEntry: false });
    if (!st) return undefined;
    return new Dirent(full.slice(i + 1), st.isDirectory() ? "dir" : st.isSymbolicLink() ? "link" : "file", full.slice(0, i) || "/");
  };
  const excluded = (rel: string, d: any): boolean => {
    if (typeof a.exclude === "function") return !!a.exclude(a.types ? d ?? direntOf(rel) : rel);
    return exGlobs.some((g: any) => g.match(rel));
  };
  const add = (rel: string, d: any) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    out.push(a.types ? d ?? direntOf(rel) : rel);
  };
  for (const pattern of a.patterns) {
    const segs = pattern.split("/");
    let i = 0;
    while (i < segs.length && !/[*?[\]{}!]/.test(segs[i])) i++;
    const base = segs.slice(0, i).join("/");
    if (i === segs.length) {
      if (existsSync(abs(base)) && !excluded(base, undefined)) add(base, undefined);
      continue;
    }
    const rest = segs.slice(i);
    const limit = rest.includes("**") ? Infinity : rest.length;
    const g = new Glob(pattern);
    const tail = pattern.endsWith("/**") ? new Glob(pattern.slice(0, -3)) : null;
    if (tail && base && tail.match(base) && existsSync(abs(base))) {
      if (excluded(base, undefined)) continue;
      add(base, undefined);
    }
    const walk = (dir: string, depth: number) => {
      let ents: any[];
      try {
        ents = readdirSync(abs(dir), { withFileTypes: true });
      } catch {
        return;
      }
      for (const d of ents) {
        const rel = dir ? dir + "/" + d.name : d.name;
        if (excluded(rel, d)) continue;
        if (g.match(rel) || (tail && tail.match(rel))) add(rel, d);
        let isDir = d.isDirectory();
        if (!isDir && a.follow && d.isSymbolicLink()) isDir = !!statSync(abs(rel), { throwIfNoEntry: false })?.isDirectory();
        if (isDir && depth < limit) walk(rel, depth + 1);
      }
    };
    walk(base, 1);
  }
  return out;
}

export function globSync(pattern: any, options?: any): any[] {
  return globRun(globArgs(pattern, options));
}

export function glob(pattern: any, options: any, callback?: any): void {
  if (typeof options === "function") {
    callback = options;
    options = undefined;
  }
  validateFunction(callback, "callback");
  let r: any, err: any = null;
  try {
    r = globRun(globArgs(pattern, options));
  } catch (e) {
    err = e;
  }
  (globalThis as any).process.nextTick(() => (err ? callback(err) : callback(null, r)));
}

async function* globPromise(pattern: any, options?: any): AsyncGenerator<any> {
  yield* globRun(globArgs(pattern, options));
}
Object.defineProperty(globPromise, "name", { value: "glob" });

export const promises: any = {
  glob: globPromise,
  access: promiseForm(accessSync),
  stat: promiseForm(statSync),
  lstat: promiseForm(lstatSync),
  readFile: async (p: any, options?: any) => (p instanceof FileHandle ? p.readFile(options) : readFileSync(p, options)),
  writeFile: async (p: any, data: any, options?: any) => (p instanceof FileHandle ? p.writeFile(data, options) : writeFileSync(p, data, options)),
  appendFile: async (p: any, data: any, options?: any) => (p instanceof FileHandle ? p.appendFile(data, options) : appendFileSync(p, data, options)),
  readdir: promiseForm(readdirSync),
  mkdir: promiseForm(mkdirSync),
  rm: promiseForm(rmSync),
  rmdir: promiseForm(rmdirSync),
  unlink: promiseForm(unlinkSync),
  rename: promiseForm(renameSync),
  copyFile: promiseForm(copyFileSync),
  cp: promiseForm(cpSync),
  realpath: promiseForm(realpathSync),
  readlink: promiseForm(readlinkSync),
  symlink: promiseForm(symlinkSync),
  chmod: promiseForm(chmodSync),
  lchmod: undefined,
  chown: promiseForm(chownSync),
  lchown: promiseForm(chownSync),
  truncate: promiseForm(truncateSync),
  utimes: promiseForm(utimesSync),
  lutimes: promiseForm(utimesSync),
  mkdtemp: promiseForm(mkdtempSync),
  opendir: promiseForm(opendirSync),
  open: async (p: any, flags?: any, mode?: any) => new FileHandle(openSync(p, flags, mode)),
  watch: refused("fs.promises.watch"),
  constants,
  FileHandle,
};

// The streams, over node:stream.

import * as streamNS from "node:stream";
function stream(): any {
  return streamNS;
}

export function createReadStream(p: any, options?: any): any {
  const o = optionsOf(options, {});
  const { Readable } = stream();
  let fd: any = o.fd ?? null;
  if (fd instanceof FileHandle) fd = fd.fd;
  const start = o.start ?? 0;
  const end = o.end ?? Infinity;
  if (o.start !== undefined && typeof o.start !== "number") throw argType("start", "of type number", o.start);
  let pos = start;
  const hwm = o.highWaterMark ?? 65536;
  const path = fd === null ? pathOf(p) : undefined;
  const autoClose = o.autoClose ?? true;
  const r = new Readable({
    highWaterMark: hwm,
    encoding: o.encoding,
    construct(cb: any) {
      if (fd !== null) return cb();
      try {
        fd = openSync(path, o.flags ?? "r", o.mode);
      } catch (e) {
        return cb(e);
      }
      r.fd = fd;
      r.emit("open", fd);
      r.emit("ready");
      cb();
    },
    read(size: number) {
      const want = Math.min(size, end - pos + 1);
      if (want <= 0) return this.push(null);
      const b = Buffer.allocUnsafe(want);
      let k: number;
      try {
        k = n.read(fd, b, pos);
      } catch (e) {
        return this.destroy(e);
      }
      pos += k;
      r.bytesRead += k;
      this.push(k > 0 ? b.subarray(0, k) : null);
    },
    destroy(err: any, cb: any) {
      if (autoClose && fd !== null) {
        try {
          closeSync(fd);
        } catch {}
        later(() => r.emit("close"));
      }
      cb(err);
    },
    emitClose: false,
  });
  r.path = path;
  r.fd = fd;
  r.bytesRead = 0;
  r.pending = fd === null;
  r.close = (cb?: any) => r.destroy(null, cb);
  return r;
}

export function createWriteStream(p: any, options?: any): any {
  const o = optionsOf(options, {});
  const { Writable } = stream();
  let fd: any = o.fd ?? null;
  if (fd instanceof FileHandle) fd = fd.fd;
  const path = fd === null ? pathOf(p) : undefined;
  let pos = o.start ?? -1;
  const autoClose = o.autoClose ?? true;
  const w = new Writable({
    decodeStrings: true,
    defaultEncoding: o.encoding ?? "utf8",
    construct(cb: any) {
      if (fd !== null) return cb();
      try {
        fd = openSync(path, o.flags ?? "w", o.mode);
      } catch (e) {
        return cb(e);
      }
      w.fd = fd;
      w.emit("open", fd);
      w.emit("ready");
      cb();
    },
    write(chunk: any, _enc: string, cb: any) {
      try {
        let off = 0;
        while (off < chunk.length) {
          const k = n.write(fd, chunk.subarray(off), pos);
          off += k;
          if (pos >= 0) pos += k;
        }
        w.bytesWritten += chunk.length;
      } catch (e) {
        return cb(e);
      }
      cb();
    },
    destroy(err: any, cb: any) {
      if (autoClose && fd !== null) {
        try {
          closeSync(fd);
        } catch {}
        later(() => w.emit("close"));
      }
      cb(err);
    },
    emitClose: false,
  });
  w.path = path;
  w.fd = fd;
  w.bytesWritten = 0;
  w.pending = fd === null;
  w.close = (cb?: any) => {
    if (cb) w.once("close", cb);
    w.end();
  };
  return w;
}

export const ReadStream = function ReadStream(this: any, p: any, o?: any) {
  return createReadStream(p, o);
};
export const WriteStream = function WriteStream(this: any, p: any, o?: any) {
  return createWriteStream(p, o);
};

const fs: any = {
  constants, F_OK, R_OK, W_OK, X_OK, Stats, Dirent, Dir, FileHandle, ReadStream, WriteStream,
  existsSync, accessSync, statSync, lstatSync, fstatSync, readFileSync, writeFileSync, appendFileSync, readdirSync,
  mkdirSync, rmSync, rmdirSync, unlinkSync, renameSync, copyFileSync, cpSync, realpathSync, readlinkSync, symlinkSync,
  chmodSync, chownSync, lchownSync, truncateSync, ftruncateSync, utimesSync, lutimesSync, futimesSync, mkdtempSync,
  openSync, closeSync, readSync, writeSync, fsyncSync, fdatasyncSync, opendirSync, readvSync, writevSync,
  exists, access, stat, lstat, fstat, readFile, writeFile, appendFile, readdir, mkdir, rm, rmdir, unlink, rename,
  copyFile, cp, realpath, readlink, symlink, chmod, chown, lchown, truncate, ftruncate, utimes, lutimes, futimes,
  mkdtemp, open, close, fsync, fdatasync, opendir, read, write, readv, writev, watch, watchFile, unwatchFile,
  createReadStream, createWriteStream, promises, glob, globSync,
};
export default fs;
