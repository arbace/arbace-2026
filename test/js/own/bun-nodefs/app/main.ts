// node:fs's behaviours of JS11.4 (nodefs-url), each against what Node's fs documentation and Linux state: the path limits
// (ENAMETOOLONG before any lookup: a path of 4096 bytes or more, a name of more than 255), the mode bits of mkdir, the Stats
// constructor, the Dir class, fs.cp's error codes and symlinks, symlink and readlink, statfs, process.chdir (a directory of a
// mount only: the sandbox refuses the rest) and the numeric open flags.
import fs from "node:fs";
import path from "node:path";

const code = (f: () => unknown) => {
  try {
    f();
    return "no error";
  } catch (e: any) {
    return String(e.code);
  }
};

const root = fs.mkdtempSync("/tmp/nodefs-");

// path limits
const longName = "a".repeat(256);
const longPath = "/tmp/" + "d/".repeat(2100) + "f";
console.log("name over 255:", code(() => fs.readFileSync(path.join(root, longName))));
console.log("path over 4095:", code(() => fs.statSync(longPath)));
console.log("path over 4095, mkdir:", code(() => fs.mkdirSync(longPath, { recursive: true })));
console.log("name of 255:", code(() => fs.readFileSync(path.join(root, "a".repeat(255)))));

// mode bits
const m = path.join(root, "sticky");
fs.mkdirSync(m, { mode: 0o1777 });
console.log("sticky bit kept:", ((fs.statSync(m).mode & 0o7777) & 0o1000) !== 0);

// Stats
console.log("Stats without new:", (fs.Stats as any)(0, 0o100644, 1, 0, 0, 0, 4096, 0, 0, 0, 0, 0).isFile());
console.log("statfs:", typeof fs.statfsSync(root).bsize, fs.statfsSync(root).bsize > 0);

// Dir
fs.writeFileSync(path.join(root, "b.txt"), "b");
fs.writeFileSync(path.join(root, "a.txt"), "a");
const dir = fs.opendirSync(root);
const names: string[] = [];
let e;
while ((e = dir.readSync())) names.push(e.name);
dir.closeSync();
console.log("dir:", names.filter((n) => n.endsWith(".txt")).sort().join(","));
console.log("dir closed twice:", code(() => dir.closeSync()));

// symlink and readlink
fs.symlinkSync("a.txt", path.join(root, "rel-link"));
console.log("readlink relative:", fs.readlinkSync(path.join(root, "rel-link")));
fs.symlinkSync(path.join(root, "b.txt"), path.join(root, "abs-link"));
console.log("readlink absolute:", fs.readlinkSync(path.join(root, "abs-link")) === path.join(root, "b.txt"));
console.log("symlink to a path outside every mount:", code(() => fs.symlinkSync("/etc/passwd", path.join(root, "out-link"))));

// cp
fs.mkdirSync(path.join(root, "src/sub"), { recursive: true });
fs.writeFileSync(path.join(root, "src/sub/x"), "x");
fs.chmodSync(path.join(root, "src/sub/x"), 0o640);
fs.symlinkSync("sub/x", path.join(root, "src/ln"));
fs.cpSync(path.join(root, "src"), path.join(root, "dst"), { recursive: true });
console.log("cp copy:", fs.readFileSync(path.join(root, "dst/sub/x"), "utf8"), (fs.statSync(path.join(root, "dst/sub/x")).mode & 0o777).toString(8));
console.log("cp symlink kept:", fs.lstatSync(path.join(root, "dst/ln")).isSymbolicLink(), fs.readlinkSync(path.join(root, "dst/ln")) === path.join(root, "src/sub/x"));
console.log("cp into itself:", code(() => fs.cpSync(path.join(root, "src"), path.join(root, "src/sub/in"), { recursive: true })));
console.log("cp directory without recursive:", code(() => fs.cpSync(path.join(root, "src"), path.join(root, "dst2"))));

// numeric open flags
const f = path.join(root, "flags.txt");
fs.writeFileSync(f, "0123456789");
fs.writeFileSync(f, "ZZ", { flag: fs.constants.O_WRONLY });
console.log("O_WRONLY keeps the tail:", fs.readFileSync(f, "utf8"));
console.log("O_WRONLY on a missing file:", code(() => fs.writeFileSync(path.join(root, "none"), "x", { flag: fs.constants.O_WRONLY })));
console.log("O_CREAT|O_EXCL on an existing file:", code(() => fs.writeFileSync(f, "x", { flag: fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL })));

// the lowest free descriptor
const fd1 = fs.openSync(f, "r");
fs.closeSync(fd1);
const fd2 = fs.openSync(f, "r");
console.log("descriptor reused:", fd1 === fd2);
fs.closeSync(fd2);

// chdir
process.chdir("/tmp");
console.log("chdir:", process.cwd());
console.log("relative path after chdir:", fs.existsSync(path.relative("/tmp", root)));
console.log("chdir to a missing directory:", code(() => process.chdir(path.join(root, "missing"))));
console.log("chdir to a file:", code(() => process.chdir(f)));
console.log("chdir outside every mount:", code(() => process.chdir("/etc")));
console.log("cwd after the refusals:", process.cwd());
process.chdir("/app");
console.log("back:", process.cwd());

fs.rmSync(root, { recursive: true, force: true });
