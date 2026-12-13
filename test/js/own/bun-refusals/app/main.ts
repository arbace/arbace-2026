// What JS10.1 refuses by name (doc/js/SPEC.md §17.2): decorators without tsconfig.json's experimentalDecorators (here no
// tsconfig.json), JSX, a file kind no loader of JS10.1 reads, an import attribute's unknown type, and a missing module; and an
// HTML import, which Bun bundles (Bun.build, the bundler, parked by the survey's §10.2): its refusal names the parking.
for (const spec of ["./decorated.ts", "./view.tsx", "./style.css", "./page.html", "./missing.ts"]) {
  try {
    await import(spec);
    console.log(spec + ": loaded");
  } catch (e) {
    console.log(spec + ": " + (e as Error).name + " " + ((e as any).code ?? "") + ": " + (e as Error).message);
  }
}
for (const type of ["css", "html"]) {
  try {
    await import("./data.json", { with: { type } });
  } catch (e) {
    console.log("type " + type + ": " + (e as Error).name + " " + ((e as any).code ?? "") + ": " + (e as Error).message);
  }
}
await import("./decorated.ts");
