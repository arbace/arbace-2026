// The sandbox (doc/js/SPEC.md §17.2's JS10.1): files only through the run's mounts; a specifier whose path leaves them is
// refused with ERR_ACCESS_DENIED, whatever spells it.
import inside from "./sub/inside.js";
console.log("inside: " + inside);
for (const spec of ["../outside.js", "/outside.js", "/app/../outside.js", "file:///outside.js", "/etc/hostname", "./sub/../../outside.js"]) {
  try {
    await import(spec);
    console.log(spec + ": loaded");
  } catch (e) {
    console.log(spec + ": " + e.code);
  }
}
try {
  require("../outside.js");
} catch (e) {
  console.log("require ../outside.js: " + e.code);
}
console.log("an absolute guest path inside: " + (await import("/app/sub/inside.js")).default);
await import("../outside.js");
