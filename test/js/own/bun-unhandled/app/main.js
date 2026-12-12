// An unhandled rejection is reported once the queues are empty (Bun's and Node's processTicksAndRejections): a rejection
// handled in the same turn is not, one handled later by a then is not, and the first left unhandled is printed as an
// uncaught error: status 1, the rest of the program's output already written.
const handledLate = Promise.reject(new Error("handled late"));
Promise.resolve().then(() => handledLate.catch(() => console.log("handled late: caught")));
Promise.reject(new Error("handled at once")).catch(e => console.log("handled at once:", e.message));
console.log("main done");
Bun.resolve("./nope.js", import.meta.dir);
setTimeout(() => console.log("never: the process ended at the unhandled rejection"), 0);
