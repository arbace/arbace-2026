// What JS10.1 refuses by name (doc/js/SPEC.md §17.2): decorators without tsconfig.json's experimentalDecorators (here no
// tsconfig.json), JSX, a file kind no loader of JS10.1 reads, an import attribute's unknown type, and a missing module.
for (const spec of ["./decorated.ts", "./view.tsx", "./style.css", "./missing.ts"]) {
  try {
    await import(spec);
    console.log(spec + ": loaded");
  } catch (e) {
    console.log(spec + ": " + (e as Error).name + " " + ((e as any).code ?? "") + ": " + (e as Error).message);
  }
}
try {
  await import("./data.json", { with: { type: "yaml" } });
} catch (e) {
  console.log("type yaml: " + (e as Error).name + " " + ((e as any).code ?? "") + ": " + (e as Error).message);
}
await import("./decorated.ts");
