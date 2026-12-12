// node:url (doc/js/SPEC.md §17.2's JS10.4) as Node's documentation states it (url.md): the legacy API (parse, format,
// resolve, Url) and the file URL helpers (fileURLToPath, pathToFileURL, urlToHttpOptions, domainToASCII for ASCII
// names); URL and URLSearchParams are the globals' (the WHATWG classes are JS10.6's), absent until they are. Arbace's
// own, from the documentation.
import * as qs from "node:querystring";
import * as path from "node:path";
import { argType, nodeError } from "arbace:layer/internal/errors";

const g: any = globalThis;
export const URL = g.URL;
export const URLSearchParams = g.URLSearchParams;

export function Url(this: any): void {
  this.protocol = null;
  this.slashes = null;
  this.auth = null;
  this.host = null;
  this.port = null;
  this.hostname = null;
  this.hash = null;
  this.search = null;
  this.query = null;
  this.pathname = null;
  this.path = null;
  this.href = null;
}

const slashed: any = { "http:": true, "https:": true, "ftp:": true, "gopher:": true, "file:": true, "ws:": true, "wss:": true };

export function parse(url: any, parseQuery = false, slashesDenoteHost = false): any {
  if (url instanceof (Url as any)) return url;
  if (typeof url !== "string") throw argType("url", "of type string", url);
  const u: any = new (Url as any)();
  let rest = url.trim();
  const hashAt = rest.indexOf("#");
  if (hashAt >= 0) {
    u.hash = rest.slice(hashAt);
    rest = rest.slice(0, hashAt);
  }
  const qAt = rest.indexOf("?");
  if (qAt >= 0) {
    u.search = rest.slice(qAt);
    u.query = rest.slice(qAt + 1);
    rest = rest.slice(0, qAt);
  } else if (parseQuery) {
    u.search = "";
    u.query = {};
  }
  if (parseQuery && typeof u.query === "string") u.query = qs.parse(u.query);
  rest = rest.replace(/\\/g, "/");
  const proto = /^([a-zA-Z][a-zA-Z0-9+\-.]*:)/.exec(rest);
  if (proto) {
    u.protocol = proto[1].toLowerCase();
    rest = rest.slice(proto[1].length);
  }
  if ((slashesDenoteHost || proto) && rest.startsWith("//") && !(proto && u.protocol === "javascript:")) {
    if (!(rest.startsWith("///") && !slashed[u.protocol]) || slashed[u.protocol]) {
      u.slashes = true;
      rest = rest.slice(2);
      let end = rest.search(/[\/]/);
      if (end < 0) end = rest.length;
      let host = rest.slice(0, end);
      rest = rest.slice(end);
      const at = host.lastIndexOf("@");
      if (at >= 0) {
        u.auth = decodeURIComponent(host.slice(0, at));
        host = host.slice(at + 1);
      }
      const pm = /:(\d*)$/.exec(host);
      if (pm) {
        if (pm[1]) u.port = pm[1];
        host = host.slice(0, host.length - pm[0].length);
      }
      u.hostname = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1).toLowerCase() : host.toLowerCase();
      u.host = (host.startsWith("[") ? "[" + u.hostname + "]" : u.hostname) + (u.port ? ":" + u.port : "");
      if (slashed[u.protocol] && rest === "") rest = "/";
    }
  }
  if (rest) u.pathname = rest;
  else if (slashed[u.protocol] && u.hostname) u.pathname = "/";
  if (u.pathname !== null || u.search !== null) u.path = (u.pathname ?? "") + (u.search ?? "");
  u.href = format(u);
  return u;
}

function escapeChars(s: string): string {
  return s.replace(/[#?]/g, encodeURIComponent);
}

export function format(obj: any, options?: any): string {
  if (typeof obj === "string") obj = parse(obj);
  else if (typeof obj !== "object" || obj === null) throw argType("urlObject", "of type object or string", obj);
  else if (g.URL && obj instanceof g.URL) {
    const o = { auth: true, fragment: true, search: true, unicode: false, ...options };
    let s = obj.protocol;
    if (obj.host) {
      s += "//";
      if (o.auth && (obj.username || obj.password)) s += obj.username + (obj.password ? ":" + obj.password : "") + "@";
      s += obj.host;
    }
    s += obj.pathname;
    if (o.search) s += obj.search;
    if (o.fragment) s += obj.hash;
    return s;
  }
  let auth = obj.auth || "";
  if (auth) auth = encodeURIComponent(auth).replace(/%3A/i, ":") + "@";
  let protocol = obj.protocol || "";
  let pathname = obj.pathname || "";
  let hash = obj.hash || "";
  let host = "";
  let query = "";
  if (obj.host) host = auth + obj.host;
  else if (obj.hostname) {
    host = auth + (obj.hostname.includes(":") ? "[" + obj.hostname + "]" : obj.hostname);
    if (obj.port) host += ":" + obj.port;
  }
  if (obj.query !== null && typeof obj.query === "object") query = qs.stringify(obj.query);
  let search = obj.search || (query && "?" + query) || "";
  if (protocol && !protocol.endsWith(":")) protocol += ":";
  if (obj.slashes || ((!protocol || slashed[protocol]) && host)) {
    host = "//" + host;
    if (pathname && pathname[0] !== "/") pathname = "/" + pathname;
  } else if (!host && slashed[protocol] && protocol !== "file:" && obj.slashes) host = "//";
  if (hash && hash[0] !== "#") hash = "#" + hash;
  if (search && search[0] !== "?") search = "?" + search;
  pathname = escapeChars(pathname);
  search = search.replace(/#/g, "%23");
  return protocol + host + pathname + search + hash;
}

export function resolve(from: string, to: string): string {
  return format(resolveObject(from, to));
}

export function resolveObject(source: any, relative: any): any {
  const base = typeof source === "string" ? parse(source) : source;
  const rel = typeof relative === "string" ? parse(relative) : relative;
  const out: any = new (Url as any)();
  if (rel.protocol && rel.protocol !== base.protocol) return Object.assign(out, rel);
  if (rel.slashes || rel.host) {
    Object.assign(out, rel);
    out.protocol = base.protocol;
    out.href = format(out);
    return out;
  }
  Object.assign(out, base);
  out.hash = rel.hash;
  if (!rel.pathname) {
    if (rel.search !== null) {
      out.search = rel.search;
      out.query = rel.query;
    }
  } else {
    let p = rel.pathname;
    if (p[0] !== "/") {
      const dir = (base.pathname || "/").replace(/[^/]*$/, "");
      p = dir + p;
    }
    const segs: string[] = [];
    const parts = p.split("/");
    for (let i = 0; i < parts.length; i++) {
      const s = parts[i];
      if (s === "..") {
        if (segs.length > 1) segs.pop();
        if (i === parts.length - 1) segs.push("");
      } else if (s === ".") {
        if (i === parts.length - 1) segs.push("");
      } else segs.push(s);
    }
    out.pathname = segs.join("/") || "/";
    if (!out.pathname.startsWith("/")) out.pathname = "/" + out.pathname;
    out.search = rel.search;
    out.query = rel.query;
  }
  out.path = (out.pathname ?? "") + (out.search ?? "");
  out.href = format(out);
  return out;
}

(Url as any).prototype.parse = function (url: string, pq?: boolean, sd?: boolean) {
  return Object.assign(this, parse(url, pq, sd));
};
(Url as any).prototype.format = function () {
  return format(this);
};
(Url as any).prototype.resolve = function (to: string) {
  return resolve(format(this), to);
};
(Url as any).prototype.resolveObject = function (to: string) {
  return resolveObject(this, to);
};

export function fileURLToPath(url: any, options?: any): string {
  let href: string;
  if (typeof url === "string") href = url;
  else if (url && typeof url.href === "string") href = url.href;
  else throw argType("path", "of type string or an instance of URL", url);
  const m = /^file:(?:\/\/([^/?#]*))?([^?#]*)/i.exec(href);
  if (!/^file:/i.test(href)) throw nodeError(TypeError, "ERR_INVALID_URL_SCHEME", "The URL must be of scheme file");
  if (!m) throw nodeError(TypeError, "ERR_INVALID_URL", "Invalid URL");
  const host = m[1] ?? "";
  const p = m[2] || "/";
  if (options?.windows) {
    let s = p.replace(/\//g, "\\");
    if (host && host !== "localhost") return "\\\\" + host + decodeURIComponent(s);
    s = decodeURIComponent(s);
    if (/^\\[a-zA-Z]:/.test(s)) return s.slice(1);
    throw nodeError(TypeError, "ERR_INVALID_FILE_URL_PATH", "File URL path must be absolute");
  }
  if (host !== "" && host !== "localhost") {
    throw nodeError(TypeError, "ERR_INVALID_FILE_URL_HOST", 'File URL host must be "localhost" or empty on linux');
  }
  if (/%2f/i.test(p)) throw nodeError(TypeError, "ERR_INVALID_FILE_URL_PATH", "File URL path must not include encoded / characters");
  return decodeURIComponent(p);
}

function encodePath(p: string): string {
  let s = "";
  for (const ch of p) {
    if (/[A-Za-z0-9\-._~!$&'()*+,;=:@\/]/.test(ch)) s += ch;
    else s += encodeURIComponent(ch);
  }
  return s;
}

export function pathToFileURL(p: string, options?: any): any {
  if (typeof p !== "string") throw argType("path", "of type string", p);
  let abs: string;
  if (options?.windows) abs = "/" + path.win32.resolve(p).replace(/\\/g, "/");
  else {
    abs = path.resolve(p);
    if (p.endsWith("/") && !abs.endsWith("/")) abs += "/";
  }
  const href = "file://" + encodePath(abs);
  return g.URL ? new g.URL(href) : { href, protocol: "file:", pathname: encodePath(abs), toString: () => href };
}

export function urlToHttpOptions(url: any): any {
  const o: any = {
    protocol: url.protocol,
    hostname: typeof url.hostname === "string" && url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname,
    hash: url.hash,
    search: url.search,
    pathname: url.pathname,
    path: (url.pathname || "") + (url.search || ""),
    href: url.href,
  };
  if (url.port !== "") o.port = Number(url.port);
  if (url.username || url.password) o.auth = decodeURIComponent(url.username) + ":" + decodeURIComponent(url.password);
  return o;
}

export function domainToASCII(d: string): string {
  return /^[\x00-\x7f]*$/.test(d) ? d.toLowerCase() : "";
}
export function domainToUnicode(d: string): string {
  return d.toLowerCase();
}

export default {
  URL, URLSearchParams, Url, parse, format, resolve, resolveObject, fileURLToPath, pathToFileURL, urlToHttpOptions,
  domainToASCII, domainToUnicode,
};
