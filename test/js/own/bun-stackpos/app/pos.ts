class TSError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TSError";
  }
}
export function tsError(): Error { return new Error("in typescript"); }
export function tsNamed(): Error { return new TSError("derived in typescript"); }
