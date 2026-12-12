// An error thrown by a later task is reported and the loop goes on, as Bun's does (VirtualMachine.rs's uncaught_exception):
// the other timers still run, "beforeExit" is skipped, the "exit" listeners see code 1, and the run ends with status 1
// after Bun's version note. An error thrown by the entry itself ends the run at once (run_command.rs).
setTimeout(() => {
  throw new Error("from a timer");
});
setTimeout(() => console.log("later timer ran"), 20);
setImmediate(() => console.log("immediate ran"));
process.on("beforeExit", () => console.log("beforeExit (must not run)"));
process.on("exit", code => console.log("exit", code));
