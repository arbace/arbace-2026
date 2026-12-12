// The install: each class a global of the realm (writable, configurable, not enumerable, as Web IDL's interface objects),
// but those the host keeps its own (host.skip); the classes returned, for the host.
{
  const skip = new Set(host.skip);
  for (const name of Object.keys(exportsObject)) {
    if (!skip.has(name) && !name.startsWith("$")) {
      $defineProperty(host.global, name, { value: exportsObject[name], writable: true, enumerable: false, configurable: true });
    }
  }
}
return exportsObject;
