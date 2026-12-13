// Bun.serve's response sink and TLS sockets as Bun's tests state them (doc/js/SPEC.md §17.4, JS11.4 last-S): a direct stream's
// body framed by the transport (whole and unflushed at its end: a Content-Length; flushed or past the sink's high water mark of
// 256 bytes: chunked; a pull that throws before any byte: no response at all), close() with a falsy argument a clean close, end()
// parked on a stalled client returning a promise, the cancel and the request's signal of a client that went away with the
// connection-closed AbortError, requestIP() null once the response completed, a stream's small writes of one tick sent together,
// joined Content-Length fields answered as 0, fetch's request target without a repeated leading slash, a whole response written
// beside the program (a graceful stop waits while a paused client holds it), and TLS: Bun.listen's getPeerCertificate(),
// upgradeTLS({ isServer }) with tls or a secureContext, node:tls's Server over a Duplex emitted as its 'connection'. The
// certificate: the TLS sample's (test/js/bun-serve/tls), the client's as the server's.
import { connect } from "node:net";
import tls from "node:tls";
import { Duplex } from "node:stream";
import { writeFileSync } from "node:fs";
const validCert = `-----BEGIN CERTIFICATE-----
MIIBqzCCAVGgAwIBAgIEaVW5ADAKBggqhkjOPQQDAjAYMRYwFAYDVQQDEw1hcmJh
Y2Utc2FtcGxlMCAXDTI2MDEwMTAwMDAwMFoYDzIxMjYwMTAxMDAwMDAwWjAYMRYw
FAYDVQQDEw1hcmJhY2Utc2FtcGxlMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE
Zv8/a6jPGb5W7wpYaheVHfHnma7ehGTOgST5bv4UXZO4BY42NCk6/la+V6QFf6zT
XKvyC0Y5xVdIy5HBdue3w6OBhjCBgzAOBgNVHQ8BAf8EBAMCAoQwEwYDVR0lBAww
CgYIKwYBBQUHAwEwDwYDVR0TAQH/BAUwAwEB/zAdBgNVHQ4EFgQUDDCmQB2pkT5f
LK7l2jHaTkwG48IwLAYDVR0RBCUwI4IJbG9jYWxob3N0hwR/AAABhxAAAAAAAAAA
AAAAAAAAAAABMAoGCCqGSM49BAMCA0gAMEUCIEQlFf4IX7yR+9JHr+Ti0Wg+r++Y
AbD6NI1N7wSeoTLjAiEAq3XyNYSoSyqJL7LsP9Uy0nbi2rORFL5772FyBoDQV/0=
-----END CERTIFICATE-----
`;
const validKey = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgz5MuiTUhDuImE4xt
XW9cznf6Bt7PL0cVUnkYzBuLIfOhRANCAARm/z9rqM8ZvlbvClhqF5Ud8eeZrt6E
ZM6BJPlu/hRdk7gFjjY0KTr+Vr5XpAV/rNNcq/ILRjnFV0jLkcF257fD
-----END PRIVATE KEY-----
`;

const out: string[] = [];
const say = (...a: any[]) => out.push(a.join(" "));
const later = () => new Promise<void>(r => setImmediate(r));

// raw: a request's whole reply on its own connection (the client closes after the server does)
function raw(port: number, text: string): Promise<string> {
  return new Promise(resolve => {
    let data = "";
    const s = connect(port, "127.0.0.1", () => s.write(text));
    s.on("data", d => (data += d.toString("latin1")));
    s.on("error", () => {});
    s.on("close", () => resolve(data));
  });
}
const framing = (reply: string) => {
  const head = reply.slice(0, reply.indexOf("\r\n\r\n")).toLowerCase();
  return /content-length: (\d+)/.exec(head)?.[0] ?? (/transfer-encoding: chunked/.test(head) ? "chunked" : "none");
};

// the direct stream's framing
{
  const shapes: Record<string, (c: any) => unknown> = {
    "write, close": c => { c.write("hello"); c.write("world"); c.close(); },
    "async write, microtask, close": async c => { c.write("seed"); await Promise.resolve(); c.close(); },
    "close without writing": c => c.close(),
    "flush midway": c => { c.write("hello"); c.flush(); c.write("world"); c.close(); },
    "a write of 256 bytes": c => { c.write("x".repeat(256)); c.close(); },
    "write, task, write, close": async c => { c.write("hello"); await later(); c.write("world"); c.close(); },
  };
  for (const [name, pull] of Object.entries(shapes)) {
    using server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response(new ReadableStream({ type: "direct", pull } as any)) });
    say("direct", name + ":", framing(await raw(server.port, "GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n")));
  }
  using throwing = Bun.serve({
    port: 0, hostname: "127.0.0.1", development: false, error: () => new Response("from error()", { status: 500 }),
    fetch: () => new Response(new ReadableStream({ type: "direct", pull() { throw new Error("boom"); } } as any)),
  });
  const origError = console.error;
  console.error = () => {};
  say("direct pull throws:", JSON.stringify(await raw(throwing.port, "GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n")));
  console.error = origError;
}

// close(falsy) and close(error)
for (const arg of [0, "", new Error("source failed")]) {
  const s = new ReadableStream({ type: "direct", async pull(c: any) { c.write("hello "); await later(); c.write("world"); c.close(arg); } } as any);
  say("close(" + (arg instanceof Error ? "error" : JSON.stringify(arg)) + "):", await new Response(s).text().then(t => "body " + t, e => "failed " + e.message));
}

// end() on a stalled client: a promise; the request pending until the body is sent, its framing a Content-Length
{
  const payload = Buffer.alloc(8 << 20, "x");
  let parked: any;
  const ended = Promise.withResolvers<void>();
  using server = Bun.serve({
    port: 0, hostname: "127.0.0.1", idleTimeout: 0,
    fetch: () => new Response(new ReadableStream({ type: "direct", async pull(c: any) { c.write(payload); parked = c.end(); ended.resolve(); await new Promise(() => {}); } } as any, { highWaterMark: payload.length + 1 })),
  });
  const got = Promise.withResolvers<string>();
  let head = "", body = -1;
  const s = connect(server.port, "127.0.0.1", () => { s.write("GET / HTTP/1.1\r\nHost: x\r\n\r\n"); s.pause(); });
  s.on("data", d => {
    if (body < 0) { head += d.toString("latin1"); const i = head.indexOf("\r\n\r\n"); if (i < 0) return; body = head.length - i - 4; head = head.slice(0, i); }
    else body += d.length;
    if (body >= payload.length) got.resolve(framing(head + "\r\n\r\n") + " " + body);
  });
  await ended.promise;
  const pending = server.pendingRequests;
  s.resume();
  say("end() parked:", parked instanceof Promise, "pending", pending, "then", await got.promise);
  s.destroy();
}

// the client went away: the cancel's and the signal's reason
{
  const cancelled = Promise.withResolvers<any>();
  let signal: AbortSignal;
  using server = Bun.serve({
    port: 0, hostname: "127.0.0.1", idleTimeout: 0,
    fetch(req) {
      signal = req.signal;
      return new Response(new ReadableStream({ type: "direct", async pull(c: any) { c.write("partial"); await c.flush(); await new Promise(() => {}); }, cancel: (r: any) => cancelled.resolve(r) } as any));
    },
  });
  const s = connect(server.port, "127.0.0.1", () => s.write("GET / HTTP/1.1\r\nHost: x\r\n\r\n"));
  s.on("error", () => {});
  await new Promise(r => s.once("data", r));
  s.destroy();
  const r = await cancelled.promise;
  say("cancel reason:", r?.name, r?.message, "| signal:", signal!.reason?.name, signal!.reason?.message);
}

// requestIP() once the response completed
{
  let request: any;
  using server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(req, srv) { request = req; say("requestIP in the handler:", srv.requestIP(req)?.address); return new Response("ok"); } });
  await (await fetch(server.url)).text();
  say("requestIP after the response:", JSON.stringify(server.requestIP(request)));
}

// a stream's writes of one tick go out together
{
  const received = Promise.withResolvers<void>();
  using server = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    fetch: () => new Response({ async *[Symbol.asyncIterator]() { yield "one\n"; yield Buffer.from("two\n"); await received.promise; yield "three\n"; } } as any),
  });
  const chunks: string[] = [];
  for await (const c of (await fetch(server.url)).body!) { chunks.push(Buffer.from(c).toString()); received.resolve(); }
  say("chunks:", JSON.stringify(chunks));
}

// joined Content-Length fields, and fetch's request target
{
  using server = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    fetch: req => new URL(req.url).pathname === "/cl" ? new Response(null, { headers: [["Content-Length", "1"], ["Content-Length", "2"]] }) : new Response(new URL(req.url).pathname),
  });
  const reply = await raw(server.port, "HEAD /cl HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");
  say("joined Content-Length:", /content-length: (.*)\r\n/i.exec(reply)?.[1]);
  say("the target of the server's URL and /p:", await (await fetch(server.url + "/p")).text());
}

// a whole response written beside the program: a graceful stop waits for it while the client is paused
{
  writeFileSync("/tmp/big.bin", Buffer.alloc(4 << 20, "x"));
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 255, fetch: () => new Response(Bun.file("/tmp/big.bin")) });
  let bytes = 0, closed = false;
  const first = Promise.withResolvers<void>();
  const c = connect(server.port, "127.0.0.1", () => c.write("GET / HTTP/1.1\r\nHost: x\r\n\r\n"));
  c.on("data", d => { bytes += d.length; first.resolve(); });
  c.on("close", () => (closed = true));
  await first.promise;
  c.pause();
  let resolved = false;
  const stopped = server.stop(false).then(() => (resolved = true));
  await later();
  const early = resolved;
  c.resume();
  while (!closed) await later();
  await stopped;
  say("graceful stop:", "resolved early", early, "then", resolved, "all bytes", bytes > 4 << 20);
}

// TLS: the peer's certificate, upgradeTLS, node:tls over a Duplex
{
  const credentials = { key: validKey, cert: validCert };
  const reply = (who: string) => `HTTP/1.1 200 OK\r\nContent-Length: ${who.length}\r\nConnection: close\r\n\r\n${who}`;
  const peer = (s: any) => s.getPeerCertificate()?.subject?.CN ?? "anonymous";
  const handlers = { data(s: any) { s.end(reply(peer(s))); }, error() {} };
  function ask(port: number, client: any): Promise<string> {
    const { promise, resolve } = Promise.withResolvers<string>();
    let got = "";
    Bun.connect({
      hostname: "127.0.0.1", port, tls: { rejectUnauthorized: false, ...client },
      socket: { handshake: s => void s.write("GET / HTTP/1.1\r\n\r\n"), data: (_s, d) => void (got += d), close: () => resolve(got ? got.split("\r\n\r\n")[1] : "refused"), error() {} },
    });
    return promise;
  }
  const policy = { ...credentials, requestCert: true, rejectUnauthorized: false };
  const listener = Bun.listen({ port: 0, hostname: "127.0.0.1", tls: policy, socket: handlers });
  const upgrade = (o: any) => Bun.listen({ port: 0, hostname: "127.0.0.1", socket: { data(r: any, initialData: any) { r.upgradeTLS({ isServer: true, initialData, socket: handlers, ...o }); }, error() {} } });
  const withTls = upgrade({ tls: policy });
  const withContext = upgrade({ secureContext: tls.createSecureContext(policy).context });
  class Over extends Duplex {
    constructor(private s: any) { super(); s.on("data", (d: any) => this.push(d)); s.on("end", () => this.push(null)); s.on("close", () => this.destroy()); s.on("error", () => {}); }
    _read() {}
    _write(c: any, e: any, cb: any) { this.s.write(c, e, cb); }
    _final(cb: any) { this.s.end(cb); }
  }
  const tserver = tls.createServer(policy, s => { s.on("error", () => {}); s.once("data", () => s.end(reply(peer(s)))); });
  const { createServer } = await import("node:net");
  const overDuplex = createServer(r => tserver.emit("connection", new Over(r)));
  await new Promise<void>(r => overDuplex.listen(0, "127.0.0.1", () => r()));
  for (const [kind, port] of [["Bun.listen", listener.port], ["upgradeTLS tls", withTls.port], ["upgradeTLS secureContext", withContext.port], ["tls.Server over a Duplex", (overDuplex.address() as any).port]] as const) {
    say(kind + ":", await ask(port, {}), "|", await ask(port, credentials));
  }
  listener.stop(true);
  withTls.stop(true);
  withContext.stop(true);
  overDuplex.close();
}

console.log(out.join("\n"));
