// An unhandled rejection is reported once the queues are empty (Bun's and Node's processTicksAndRejections): a rejection
// handled in the same turn is not, one handled later by a then is not, and one left unhandled is printed (Bun's default
// mode, VirtualMachine.rs's unhandled_rejection_owned): the loop goes on, and the run ends with status 1.
const handledLate = Promise.reject(new Error("handled late"));
Promise.resolve().then(() => handledLate.catch(() => console.log("handled late: caught")));
Promise.reject(new Error("handled at once")).catch(e => console.log("handled at once:", e.message));
console.log("main done");
Bun.resolve("./nope.js", import.meta.dir);
setTimeout(() => console.log("the timer still runs after the report"), 0);
