// Bun.serve's idle time while the program's loop is held: a stream whose next piece is late because the loop runs something
// else is not idle and arrives whole, however long that takes; once the loop is free, a response that gives nothing is idle
// and its connection is closed (JS11.4 STR; Bun's fetch.stream.test.ts under load).
const hold = (ms: number) => { const t = performance.now(); while (performance.now() - t < ms); };

let quiet: () => void = () => {};
using server = Bun.serve({
  port: 0,
  idleTimeout: 1,
  async fetch(req) {
    if (new URL(req.url).pathname === "/quiet") return new Response(new ReadableStream({ start(c) { c.enqueue("head;"); }, cancel() { quiet(); } }));
    return new Response(
      new ReadableStream({
        async pull(c) {
          c.enqueue("first;");
          // 0.9 s held, 0.6 s free: 1.5 s without a byte, of which the connection was idle for 0.6
          await Bun.sleep(10);
          hold(900);
          await Bun.sleep(600);
          c.enqueue("second;");
          // 2.4 s held, with a turn between
          for (let i = 0; i < 6; i++) {
            hold(400);
            await Bun.sleep(1);
          }
          c.enqueue("third");
          c.close();
        },
      }),
    );
  },
});

const whole = await fetch(server.url).then(r => r.text()).catch(e => e.code);
console.log("a stream behind a held loop:", whole);

const told = new Promise<string>(r => (quiet = () => r("told")));
const t0 = performance.now();
const cut = await fetch(new URL("/quiet", server.url)).then(r => r.text()).catch(e => e.code);
const took = performance.now() - t0;
console.log("a stream that gives nothing:", cut, took > 900 && took < 4000 ? "at its idle time" : took, await told);
