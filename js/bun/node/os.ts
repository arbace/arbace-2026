// node:os (doc/js/SPEC.md §17.2's JS10.4): fixed answers, the same on every host (§17.4: a run is a function of its
// inputs): a Linux machine (its arch and platform process's) named localhost, one user bun in /home/bun, 4 CPUs, 8 GiB of which 4 free, up an hour.
// The constants are Linux's (signals, errno, priorities, dlopen) as Node's documentation lists them (os.md). Arbace's
// own, from the documentation.
import { getSystemErrorMap } from "node:util";

export const EOL = "\n";
export const devNull = "/dev/null";
// arch and platform are process's (JS10.3: Go's GOARCH, the driver's --platform), one source; linux x64 without it.
const proc = (): any => (globalThis as any).process;
export function arch(): string {
  return proc()?.arch ?? "x64";
}
export function platform(): string {
  return proc()?.platform ?? "linux";
}
export function type(): string {
  return "Linux";
}
export function release(): string {
  return "6.0.0";
}
export function version(): string {
  return "#1 SMP";
}
export function machine(): string {
  return arch() === "arm64" ? "aarch64" : "x86_64";
}
export function hostname(): string {
  return "localhost";
}
export function homedir(): string {
  return "/home/bun";
}
export function tmpdir(): string {
  return "/tmp";
}
export function endianness(): string {
  return "LE";
}
export function uptime(): number {
  return 3600;
}
export function loadavg(): number[] {
  return [0, 0, 0];
}
export function totalmem(): number {
  return 8 * 1024 ** 3;
}
export function freemem(): number {
  return 4 * 1024 ** 3;
}
export function availableParallelism(): number {
  return 4;
}
export function cpus(): any[] {
  const out = [];
  for (let i = 0; i < 4; i++) {
    out.push({ model: "Arbace virtual CPU", speed: 2000, times: { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 } });
  }
  return out;
}
export function networkInterfaces(): any {
  return {
    lo: [
      { address: "127.0.0.1", netmask: "255.0.0.0", family: "IPv4", mac: "00:00:00:00:00:00", internal: true, cidr: "127.0.0.1/8" },
    ],
  };
}
export function userInfo(options?: any): any {
  const enc = options?.encoding;
  const u: any = { uid: 1000, gid: 1000, username: "bun", homedir: "/home/bun", shell: "/bin/sh" };
  if (enc === "buffer") {
    const { Buffer } = (globalThis as any);
    for (const k of ["username", "homedir", "shell"]) u[k] = Buffer.from(u[k]);
  }
  return u;
}
const priorities = new Map<number, number>();
export function getPriority(pid = 0): number {
  return priorities.get(pid) ?? 0;
}
export function setPriority(pid: any, priority?: any): void {
  if (priority === undefined) {
    priority = pid;
    pid = 0;
  }
  priorities.set(pid, priority);
}

const signals: any = {
  SIGHUP: 1, SIGINT: 2, SIGQUIT: 3, SIGILL: 4, SIGTRAP: 5, SIGABRT: 6, SIGIOT: 6, SIGBUS: 7, SIGFPE: 8, SIGKILL: 9,
  SIGUSR1: 10, SIGSEGV: 11, SIGUSR2: 12, SIGPIPE: 13, SIGALRM: 14, SIGTERM: 15, SIGCHLD: 17, SIGSTKFLT: 16, SIGCONT: 18,
  SIGSTOP: 19, SIGTSTP: 20, SIGTTIN: 21, SIGTTOU: 22, SIGURG: 23, SIGXCPU: 24, SIGXFSZ: 25, SIGVTALRM: 26, SIGPROF: 27,
  SIGWINCH: 28, SIGIO: 29, SIGPOLL: 29, SIGPWR: 30, SIGSYS: 31,
};
const errno: any = {};
for (const [n, [name]] of getSystemErrorMap() as Map<number, [string, string]>) errno[name] = -n;
const priority = {
  PRIORITY_LOW: 19, PRIORITY_BELOW_NORMAL: 10, PRIORITY_NORMAL: 0, PRIORITY_ABOVE_NORMAL: -7, PRIORITY_HIGH: -14,
  PRIORITY_HIGHEST: -20,
};
const dlopen = { RTLD_LAZY: 1, RTLD_NOW: 2, RTLD_GLOBAL: 256, RTLD_LOCAL: 0, RTLD_DEEPBIND: 8 };
export const constants = Object.freeze({
  UV_UDP_REUSEADDR: 4, dlopen: Object.freeze(dlopen), errno: Object.freeze(errno), signals: Object.freeze(signals),
  priority: Object.freeze(priority),
});

export default {
  EOL, devNull, arch, platform, type, release, version, machine, hostname, homedir, tmpdir, endianness, uptime, loadavg,
  totalmem, freemem, availableParallelism, cpus, networkInterfaces, userInfo, getPriority, setPriority, constants,
};
