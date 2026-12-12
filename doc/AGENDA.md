# Agenda

Where the work stands, as of 2026-12-12, 17:00 UTC. This file is rewritten as things change. The history is in
[JOURNAL.md](JOURNAL.md) and in the journals at the tags (list at the end). The agenda before this rewrite (as of 2026-12-10,
13:45) is at commit `3889d1f6c`: `git show 3889d1f6c:doc/AGENDA.md`.

## The goal: `arbace-reaps-18-crops-v1`, the great-great milestone with the class-file and JavaScript crops at 100%

The user's /goal (2026-12-11, widening that of 2026-12-09): the great-great milestone (doc/GREAT-GREAT-SURVEY.md, GGS1-GGS24
(a)) with the JVM class-file crop and the JavaScript crop at 100%, every other crop staying at 100, tagged
`arbace-reaps-18-crops-v1`: sixteen crops, the class files' row (JV9) and JavaScript's (JS12). **Stop before GG3** (the freeze)
for the user's evaluation; every GitHub tag, upload or release asked first. GG1 and GG2 are built and on main.

- **Main** is at `4ea03871c` (window3-1211's gated commit, 2026-12-12), after `3889d1f6c` (window2-1210's final, 2026-12-11; its
  essential gate failed at `generated` alone, a stale `CompilerNodes.ae`, fixed in window3).
- **window3-1211** (`4ea03871c` on mac): the providers (jdk-providers-1211, providers-fix-1212), JV7's javad patches and JV9's
  splice (jv7-1210), jrt's reflection-caller fix (compiled-caller-1212); `gate_key` `c5de779db0ea` (built, 4,944 s), javac's key
  `5980e82469b8` (no tool built at it: no essential step needs one; the full gate's `javac-tool` builds it). Java and the JVM
  .class crop at 100/100/100; `bin/reap` 68 of 68 cells, 0 problems; `bin/crops-score --judge --strict`: 17 crops.
  Its essential gate (15:13-16:39) failed at `java-check-judge` alone: the eight jls programs merged in window3 (t09936-t09940,
  t10323, t10706, t11089) lack their golden files and review (`test/java/jls/NAME.out`, `golden.edn`, JCV2). Main fast-forwarded
  to `4ea03871c` (origin; mac main and next) by the standing policy; the golden files are window3's next commit.
- **The JavaScript line** (the Mac's, `mac/js5-1211`, `f94e3a0b7` at 15:07): JS1-JS10 and JS11.2-JS11.3 done (Bun's host,
  bun:test, Node's modules, Bun.serve on its own HTTP/1.1 engine, bun:sqlite, Bun.spawn in the sandbox; `bin/jsi bun --check` 183
  rows, Bun's selection at AOT 18,458 rows); JS10.11, JS10.13 and JS10.14 (TLS and fetch's streams, Node's modules, Bun's runtime
  leftovers) running, then eval and AOT recorded once; the gate fragment `test/gate/crops/js.edn` written, not spliced (JS12).
  Chromium's pin for JS8.4's oracle stream made (`tools/js/chromium-apks.sha256`, chromium-headless-shell 159.0.8154.58,
  SwiftShader in its closure); whether WebGPU runs headless on it is the probe's question (below).

## The crops' scores

`bin/crops-score` on window3: seventeen crops at 100/100/100 (2026-12-12): the sixteen of 2026-12-09 and the JVM class files.
JavaScript, the eighteenth, enters with its row at JS12, at or near 100 (JSS2 (a)).

## Rulings of 2026-12-11 and 12-12 (the user; the JS ones in doc/js/JS-SURVEY.md)

- Java: t04608 (CheckSecurityProvider): java.xml.crypto and jdk.security.jgss built into the world, SunPCSC and SunPKCS11 as on a
  host without the native libraries; judged on javac's tool at interp, n/a at compiled (`:xmldsig-provider-compiled`).
  t05793 into `:exhaustive-loops`. The JVM class files' weekly check over the nine modules (`jvm-source-weekly`).
- JavaScript: the read and strip rulings and JSS39-JSS56 (12-11), JSS68's licences (W3C's IDL and WGSL word lists with their
  notice, webgpu-samples' BSD-3 subset, the npm dependencies by pin, read in place), JSS71-JSS79 (12-12, as recommended; bun
  1.4.5's musl binary by pin for the oracle tier), JS8.2's own wasmimport bridge kept.

## Next, in rough order

1. The eight jls programs' golden files and their review (window3's next commit), checked by `bin/java-check golden` and the
   judge; the next window's essential gate covers them.
2. The JavaScript integration (JS12): main merged into `js5-1211`, the three gap slices, eval and AOT recorded once, the row
   and the fragment spliced (`wasm.edn`'s change with it), arbace.js's notice and LICENSE.md's entry corrected, wai's
   corpus-bound essentials run once on the integration's head, CLAUDE.md's lines for the crop and the browser's pin; `bin/reap`
   and `bin/crops-score` over eighteen crops; that window's one essential gate.
3. **Stop before GG3**: the state brought to the user; the tag `arbace-reaps-18-crops-v1` and any GitHub step only on the user's
   word. Then GG3-GG5 (the freeze, the cut and the trim, the clean run cloned from GitHub), GG6 after the cut.
4. After the milestone (with the decisions above: the world caller's access rule, j2g's per-method refusal, K2's KDS20-KDS24):
   the own native-ISA AOT (the long-term back end); the nine modules on Arbace; the kernel-demo's K2 (c2r;
   KDS20-KDS24 to decide); RF14a phase 3 (Rust's front compiled); the refocus in the fresh repo (doc/CORE-SURVEY.md: the common
   representation, CRS3-CRS24 open, with the inputs of 2026-12-12: Futamura's lessons, the memory worlds, MLIR's place among them).

## The Ghidra demo (as of 2026-12-06; re-judged after the tag)

The demo's repo `/root/ghidra-demo` (github.com/arbace/ghidra-demo, EPL 1.0), Ghidra 12.2 pinned and never edited. G1 judged (its
four jobs), G3 judged (88 of 88 exports equal); G2 at 792 of 793 (round 4 to judge testBadXml with jrt's properties format); G4
built at the fifth try, its judged build restarted with F1; G5's decompile built by the host's g++ in the oracle tier, its first Go
build armed on 12-06. Decisions taken: GH4 (ii), GJ1, GJ2, GX1 (a), GY1 (a), G4's jdom2 patch (a), G5 without DecompilerDependent (a).

## Decisions pending for the user

- **The parts of the nine modules that make no sense on Arbace**, as they are measured (likely candidates: jlink and jmod making
  HotSpot runtime images, Unsafe's raw memory, the JVM's attach and launcher pieces).
- **JS11.4's triage:** a pending Bun row goes to n/a or by design only under a ruling; new kinds come as questions.

## Decided on 2026-12-12 (the user, each as recommended)

- **Bun's tests in JavaScript's eval and AOT cells** before the tag: JS enters below 100, the tag waits for JS11.4 (the
  catch-all pending triaged into ruled classes, the gaps filled).
- **The JS integration now, two gates:** its window's essential gate tonight with JS below 100, a second at the tag's head
  (JS11.4's changes are under crop paths, out of every key).
- **JS8.4's browser probe here, once:** the pinned Chromium (bin/jsi chromium fetch, by SHA-256, into `.tmp`), one headless
  request for a WebGPU adapter on a local page.
- **World code reflecting on a program's private member** (unchecked at interp and compiled; the JDK refuses): recorded as a
  known divergence, the JDK's rule after the milestone (doc/classes/JAVA-CONFORMANCE-SURVEY.md).
- **j2g's refusal of a class absent from the world:** after the milestone, the method that names it refused alone (it throws
  NoClassDefFoundError when called, as the JVM links lazily), the rest of the class translated.
- **The kernel-demo's K2:** KDS20-KDS24 adopted (a compiled host for K1-scale reads, header units or a parse cache across units,
  ci's checker over the kernel's units, stage 0's stack for deep nesting, a boot-level mutant control), after the milestone.
- **doc/CORE-SURVEY.md** gains "Ownership is not garbage collection at compile time" (input to CRS3).

## Standing rules

These are the user's rules that still govern the work, beyond what CLAUDE.md states.

- **Priorities** (2026-12-08; the goal widened 2026-12-11): the milestone with the class files and JavaScript, then the kernel-demo,
  then the core. The nine modules and java.base's completion fill spare capacity (2026-12-07). The Ghidra demo as capacity
  allows.
- **Gates.** No `bin/gate` without the user's word, but for the milestone gates the user decided. A consolidation gate never holds
  main: pass or fail, main fast-forwards and the faults are fixed in the next cycle (2026-11-25). Day merges go to next or to an
  integration branch first.
- **Disk:** at least 40 GB free before a night; clean the disk when needed; never trim Go's cache while a build runs; before
  removing a worktree, grep the run scripts and caches for its absolute paths.
- **Heavy lock:** N slots (4 on this host), each job capped by cgroup at 125% of its declaration.
- **Branches:** work branches go to `mac`; GitHub's origin holds only main and the frozen branches.
- **The Mac:** the JavaScript crop (`mac/js*`); reviews and small tasks. The host writes the journal, the agenda and tags.
- **/root/alliin and /root/jdk26slim** are the user's to retire: nothing here touches them (2026-12-08).
- **The Ghidra demo:** its own repo, Ghidra pinned and never edited; only general machinery goes into Arbace.

## Parked lines

- **The box** (parked 2026-10-26): `go/arbace/crt` uses `syscall.Access` and `Stat_t`, which TamaGo lacks.
- **The macOS UI** and **the iOS app** ([IOS-REPL-SURVEY.md](IOS-REPL-SURVEY.md)): parked 2026-10-26.
- **No new crops** beyond MLIR, class files and JavaScript for a while (the user, 2026-12-08).
- **Long-long-term crop ideas** (the user, 2026-12-12; ideas, not plans: no survey or work before the user says so):
  **Swift** for its role in desktop UI (the parked macOS UI and iOS app); **Lean 4** for its proofs (its reference counting with
  in-place reuse is also one of doc/CORE-SURVEY.md's lifetime examples); **Mojo** for its possible value in heterogeneous AI
  infrastructure (built on MLIR, which is already a crop).

## History (pointers)

- [JOURNAL.md](JOURNAL.md): everything since 2026-12-08, append-only.
- Journals at the tags:
  - [`arbace-reaps-15-crops-v1`](https://github.com/arbace/arbace/blob/arbace-reaps-15-crops-v1/doc/JOURNAL.md): 2026-11-07 to 12-08;
  - [`arbace-reaps-4-crops-v1`](https://github.com/arbace/arbace/blob/arbace-reaps-4-crops-v1/doc/JOURNAL.md): 2026-11-01 to 11-07;
  - [`arbace-reaps-3-crops-v2`](https://github.com/arbace/arbace/blob/arbace-reaps-3-crops-v2/doc/JOURNAL.md): 2026-10-27 to 11-01;
  - [`arbace-reaps-3-crops-v1`](https://github.com/arbace/arbace/blob/arbace-reaps-3-crops-v1/doc/JOURNAL.md): 2026-10-20 to 10-27;
  - [`arbace-interprets-go1.27.1-v1`](https://github.com/arbace/arbace/blob/arbace-interprets-go1.27.1-v1/doc/JOURNAL.md):
    2026-10-15 to 10-20;
  - [`arbace-inside-itself-v1`](https://github.com/arbace/arbace/blob/arbace-inside-itself-v1/doc/JOURNAL.md): 2026-10-11 to 10-15;
  - the frozen branches `arbace-for-golang` and `arbace-for-java-26`, before that.
- Milestones between the tags `arbace-reaps-4-crops-v1` (2026-11-07) and `arbace-reaps-15-crops-v1` (2026-12-08), with no tag of their own: eleven more REAP rows (fifteen
  in all); every crop at 100 completeness (2026-11-30); the JVM-free essential gate (2026-12-01); the seeds `3c48859d` (11-17) and
  `c8aea390` (11-30); every crop at 100/100/100 (2026-12-08).
- Older agenda sections are in git history: `e1b520659` (2026-12-06, the goal's Rust and Ghidra phases, the branches' states) and
  `9d841f72b` (the goal's earlier phases, the gate diet GD1-GD4, the consolidations of 11-15/17 and 11-18/19, the crops' per-survey
  decisions as of 11-10).
