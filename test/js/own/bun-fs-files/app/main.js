// JS11.4 FILES (fs-stats-truncate.test.ts, fs-oom.test.ts, the Windows files of js/node/fs): bun:internal-for-testing's
// createStatsForIno gives a Stats whose ino is the unsigned 64-bit value as a double (no clamp to INT64_MAX) and a BigIntStats
// whose ino is the int64 with the same bits; translateUVErrorToE and translateNtStatusToE answer undefined off Windows; a whole
// read (readFileSync of a path, of a descriptor, Bun.file's) refuses what is past the allocation limit with ENOMEM from "read" (the
// path in the message for a path) and stops at the limit: an endless device (/dev/full reads zeros) ends in ENOMEM at jsi's one-block
// bound, the synthetic limit lowering it, Bun.file's not by the synthetic limit (arrayBuffer reads the whole file).
const fs = require("fs");
const { createStatsForIno, memfd_create, setSyntheticAllocationLimitForTesting, translateUVErrorToE, translateNtStatusToE } =
  require("bun:internal-for-testing");
const code = f => {
  try {
    const v = f();
    return "ok " + v;
  } catch (e) {
    return (e.code ?? "") + " " + (e.errno ?? "") + " " + (e.syscall ?? "") + " " + e.message;
  }
};

const cases = [0n, 1n, (1n << 53n) - 1n, (1n << 63n) - 1n, 1n << 63n, 9225185599684229422n, (1n << 64n) - 1n];
console.log("number ino:", cases.map(i => createStatsForIno(i, false).ino === Number(i)).join(","));
console.log("bigint ino:", cases.map(i => createStatsForIno(i, true).ino === BigInt.asIntN(64, i)).join(","));
const s = createStatsForIno(1n << 63n, true);
console.log("kinds:", typeof createStatsForIno(1n, false).ino, typeof s.ino, typeof s.size, s instanceof fs.Stats, s.isFile());
console.log("windows hooks:", translateUVErrorToE(-4058), translateNtStatusToE(0xc0000121));

// a descriptor of 3 MiB, the limit 1 MiB: ENOMEM from read, no path; unset (the default), the whole file
const MiB = 1024 * 1024;
const fd = memfd_create(3 * MiB);
fs.writeSync(fd, new Uint8Array(MiB).fill(7), 0, MiB, 2 * MiB);
console.log("memfd size:", fs.fstatSync(fd).size);
const before = setSyntheticAllocationLimitForTesting(1 * MiB);
console.log("fd, limit 1 MiB:", code(() => fs.readFileSync(fd)));
console.log("fd utf8:", code(() => fs.readFileSync(fd, "utf8")));
fs.closeSync(fd);
// the limit unset (the default): the whole file, from a fresh descriptor (the refused reads moved the first's position)
setSyntheticAllocationLimitForTesting(undefined);
const fd1 = memfd_create(3 * MiB);
console.log("fd, no limit:", code(() => fs.readFileSync(fd1).length));
fs.closeSync(fd1);

// a regular file: the size is known, so the refusal comes before any read; Bun.file's arrayBuffer is not bound by the synthetic limit
fs.writeFileSync("/tmp/three.bin", new Uint8Array(3 * MiB));
setSyntheticAllocationLimitForTesting(1 * MiB);
console.log("path, limit 1 MiB:", code(() => fs.readFileSync("/tmp/three.bin")));
console.log("path hex:", code(() => fs.readFileSync("/tmp/three.bin", "hex")));
Bun.file("/tmp/three.bin").arrayBuffer().then(async ab => {
  console.log("Bun.file arrayBuffer:", ab.byteLength);
  console.log("Bun.file text:", await Bun.file("/tmp/three.bin").text().then(() => "ok", e => e.code));
  // an endless device: ENOMEM at the limit, the path in the message
  console.log("/dev/full, limit 1 MiB:", code(() => fs.readFileSync("/dev/full")));
  console.log("/dev/full hex:", code(() => fs.readFileSync("/dev/full", "hex")));
  const dfd = fs.openSync("/dev/full", "r");
  console.log("/dev/full fd:", code(() => fs.readFileSync(dfd)));
  fs.closeSync(dfd);
  // no synthetic limit: the same end for a path, a descriptor and Bun.file's
  setSyntheticAllocationLimitForTesting(before);
  console.log("default, path:", code(() => fs.readFileSync("/dev/full")));
  const fd2 = fs.openSync("/dev/full", "r");
  console.log("default, fd:", code(() => fs.readFileSync(fd2)));
  fs.closeSync(fd2);
  console.log("default, Bun.file:", await Bun.file("/dev/full").text().then(() => "ok", e => e.code + " " + e.message));
  console.log("/dev/null:", code(() => fs.readFileSync("/dev/null").length));
  console.log("missing:", code(() => fs.readFileSync("/tmp/none")));
});
