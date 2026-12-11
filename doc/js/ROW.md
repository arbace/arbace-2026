# JavaScript's row, on its branch line

Status: built on the branch `js-row-1211` (queue 663), at JS5.6b (`71c65478f`), scored apart with `bin/crops-score --ref`. Under
JSS2 (a) (the user, 2026-12-10; doc/js/JS-SURVEY.md §14) the row enters main's `test/reap/cells.edn` and `test/crops/crops.edn` at
JS12, in one commit, at or near 100; until then it lives on the branch line and is rebased as JS5's line moves, so that the score can
be watched as it moves. The plan is doc/js/JS-SURVEY.md §13.3 (the row) and §12 (independence); the precedent is MLIR's row
(doc/mlir/ROW.md) and its adapter.

## 1. The cells

`test/reap/cells.edn`'s `:js` ("JavaScript") is the last of `:languages`, after `:mlir` (§13.3 says after `:wasm`; it was written
before MLIR's row existed, and the newest row goes last). Every judge is the input's own: test262's negative metadata and harness
asserts, QuickJS's own asserts, a case's `:full` print byte for byte with its forms read back, TypeScript's error baselines by the
verdict. No engine and no tool runs at check time.

| cell | sources (reader) | record |
|---|---|---|
| read | `bin/repr-js check`: test262 in the goals its flags name with its harness, QuickJS's files, Arbace's own cases (`:asm-counts`, `:include #"^(test262\|quickjs\|arbace-own)"`); `bin/repr-js check typescript`: TypeScript's cases by unit (`:asm-counts`, `:include #"^typescript"`) | `test/js/read-reap.edn`, derived (§2) |
| eval | `bin/jsi check` (`:asm-rows :class-of :reason`); jsi selfcheck `:role :beside` (same reader) | `test/js/check-eval.edn`, `check-selfcheck.edn` |
| AOT | `bin/jsi check --aot`, `:until "JS9"`: "no check yet (JS9)" | `test/js/check-aot.edn` (JS9's) |
| print | `bin/repr-js check`'s print side, every case read (`:include #"^roundtrip/"`); the strip, TypeScript printed as JavaScript (`:include #"^strip/"`) | `test/js/print-reap.edn`, derived (§2) |

- The eval cell's classes are `test/js/divergences-eval.edn`, the check's own. Its `:pending` classes (`:js5`, `:js6`: a later
  milestone's construct or built-in, a file planned and not run or a run that reaches one) are work the plan schedules, so the
  cell's `:kind-map` makes them `:deferred`. Its `:na` class `:caller-extension` cites the user's ruling of 2026-12-11. Its
  `:decided` said "proposed at JS4.5a", which D625-2 (a)'s check reads as pending wording; it now says "raised at JS4.5a".
- The lower check (`test/js/check-lower.edn`) is not in the row. Its record is a census (`:units`, `:results`, `:digest`, `:dirs`,
  `:non-pass`) that no reader takes. It is all passes (57,601 of 57,601).
- The demos (`test/js/web`) are not in the read cell. Their check, `bin/repr-js check page`, records the page build's digests
  (`expected.sha256`), not a read verdict per module.
- Out-of-scope cases (a feature `test/js/features.edn` excludes: 2,597 of test262's, 2,296 of TypeScript's) are not recorded as
  cases. The records class them `out-of-scope`, and the row leaves them out (§14).

## 2. The adapter: `bin/repr-js reap-rows [--check]`

The read records (`test/js/read-results.edn`, `ts-results.edn`, written by `bin/repr-js check --record`) are counts by corpus and
verdict, which no reader of `test/reap/main.ae` takes. `main.ae` stays unchanged (main's ruling, 2026-12-11). As MLIR's
`bin/repr-mlir reap-rows` does, an adapter on JavaScript's side (`bin/lib/repr-js/reap-rows.bash`, `test/js/reap_rows.ae`, the
namespace `js.reap-rows`; Makefile `js-reap-rows`) derives two committed files from the records and their known files alone, with no
run. Both are in the shape of `:asm-counts`, rows `[ID {:stated N :met N :by {CLASS N}}]`, where `:stated` must equal `:met` plus the
classes' sum:

- `test/js/read-reap.edn` has a row `CORPUS` for each corpus's passes (every verdict `pass/...`). It also has a row `ID` for each known
  entry of that corpus, from `test/js/read-known.edn` and `ts-known.edn`'s `:known`. These are its non-passes, `fail/...` and
  `rejected-all/...`.
- `test/js/print-reap.edn` has a row `roundtrip/CORPUS` for each corpus's cases that read (every verdict `.../read`). Each of these
  was printed `:full` byte for byte and `:lines` read back to the same forms, or the check would fail. It has a row
  `strip/typescript` for the strip's passes: `pass`, plus `invalid-js` (JSS41 (a)) and `invalid-ts` (JSS42). It also has a row `strip/ID` for each of the
  strip's known units (`ts-known.edn`'s `:strip-known`) and each refused unit (`test/js/ts-strip-errors.edn`).

A class takes the entries of its `:known` file under its `:key` whose reason one of its `:match` finds and whose id every
`:id-match` finds, the first class that does. An entry that no class takes is `:unclassified`, and `bin/reap` fails on it. The
adapter holds the counts together:

- each corpus's non-passes equal its known entries;
- the record's `:known` equals their sum;
- the strip's `known` and `strip-error` counts equal the two lists' sizes;
- no other strip verdict appears.

`--check` requires all of this, plus the two files equal to their regeneration. It also requires the three controls of
`test/js/controls-reap-rows.edn` to be caught, each a change that `--check` must catch:

- `:class-removed`: a class removed (the class of `ts-known.edn`'s first entry: `read-known.edn` is empty since JSS40 (a));
- `:record-changed`: one of test262's passes recorded as `fail/read`;
- `:list-shrunk`: a strip-error unit dropped from the list.

The record holds only the strip's counts. `test/js/ts-strip-errors.edn` names the units: `bin/repr-js check typescript --record`
writes it from the passing run that writes the record (queue 663). `:strip-errors` holds the 127 units both strippers refuse and tsc
accepts, each with its StripError message. `:invalid-ts` holds the 39 refusals of a construct tsc rejects, each with its message and
the paired code. The lists are vectors because one case has two units named `file3.ts`. `--check` catches a list whose size differs
from the record's.

## 3. The classes and the rulings they cite

Queue 663 put the user's rulings of 2026-12-11 into `bin/repr-js check`, its TypeScript reader and its strip (doc/js/SPEC.md §12.5,
"As built: the read level's rulings"). The classes left:

| ruling | cases | class (file) | kind | before -> after |
|---|---|---|---|---|
| JSS39 (a): `CanBlockIsFalse` files not recorded | eval: none recorded already; read: the files read in both goals, host-independent | none | - | 0 -> 0 |
| JSS40 (a): test262's fixtures are input to their tests | 30 fixtures | none: the check's rule (the record's `:classed` "fixture") | - | 30 n/a -> no cases |
| JSS41 (a): TypeScript's read judged by the verdict | accept-grammar 49 | `:accept-grammar` (read) | `:na` | 49 n/a -> 49 n/a |
| | reject-othercode 105, reject-es 33 | passes (the verdict rule) | - | 138 deferred -> 138 passes |
| | reject-stricter 12 | 9 fixed (JS2's ports, the pretty baselines read); 3 `:reject-stricter` (read) | `:deferred` | 12 deferred -> 3 deferred |
| | accept-regex 16 | 1 fixed (TS1538); 15 `:accept-regex` (read), the case's `@target` | `:deferred` | 16 deferred -> 15 deferred |
| | manual 6 | `:manual` (read) | `:deferred` | 6 deferred -> 6 deferred |
| | the strip's invalid-js | passes (print) | - | 449 -> 455 passes (6 new, from the reader's fixes) |
| JSS42: the strip's 176 strip-errors | 127 decorator units | `:strip-decorator` (print) | `:na` | 127 n/a -> 127 n/a |
| | 39 constructs tsc rejects | passes, `invalid-ts` (the check's `:strip` pairs) | - | 39 deferred -> 39 passes |
| | 6 destructuring exports in a namespace | passes (the strip's transform) | - | 6 deferred -> 6 passes |
| | 4 whose tsc emit is invalid JavaScript | `:strip-tsc-emit` (print) | `:deferred` | 4 deferred -> 4 deferred |
| `:strip-known` (no ruling) | 5 in `import defer` | none: the check classes them out of scope (the record's `:classed` "import-defer") | - | 5 deferred -> no cases |
| | the other 7 | `:strip-known` (print) | `:deferred` | 7 deferred -> 7 deferred |

Every `:na` class's `:decided` cites the user with the date, as `crops.edn`'s `:na-rules :js` (D625-2 (a)) requires. The empty
classes are gone (`:fixture`, `:reject-othercode`, `:reject-es`, `:strip-transform`).

## 4. The crop, its independence, and what the scores wait for

`test/crops/crops.edn` has the crop as `{:id :js :name "JavaScript" :steps #"^(js|jsi)-" :branches #"^mac/js-"}`. Its control
rules are the eval family's (`test/js/controls-eval.txt`) and, since queue 663, the read and print families': `bin/repr-js check`
runs or judges each line of `test/js/controls-read.txt` and `controls-print.txt` whose subject is one of its cases, and fails on a
`_control/` line it does not catch. `test/crops/independence.edn` has five stages:

- read 1, eval 1, print 1 and judge 1: jsi built by TamaGo's go, `arbace.repr.js.check` and `arbace.js.check` on stage 0, and
  TypeScript's verdicts from the pinned corpus's own baselines (data, no tsc);
- AOT 0, because the stage does not exist until JS9.

No stage has a gate step. The user's ruling for queue 663 adds none before JS12. As a result, the four stages claimed at 1 are
printed UNVERIFIED (their score stands), and the gate-step maturity item is 0.

`bin/crops-score --ref js-row-1211`, before queue 663's rulings (`4c4e3d4c2`) and after:

| | before | after | below 100 because |
|---|---|---|---|
| completeness | 73.0 | 73.0 | the mean of four cells, below |
| read | 99.8 (113,312 / 0 / 172; 79 n/a) | 99.98 (113,460 / 0 / 24; 49 n/a) | 15 accept-regex and 6 manual (an option or a program the judge does not model), 3 reject-stricter (two JSDoc types, one strict-mode difference) |
| eval | 92.2 (73,817 / 0 / 6,247; 23 n/a) | 92.2 (unchanged) | 2,237 `:js5` (JS5's remaining slices), 4,010 `:js6` (JS6: RegExp's matcher, Date) |
| AOT | 0 (no check yet) | 0 (no check yet) | JS9 (js2g, `test/js/check-aot.edn`) |
| print | 99.9 (116,715 / 0 / 61; 127 n/a) | 99.99 (116,772 / 0 / 11; 127 n/a) | 7 strip-known (the strip's or a ruling), 4 strip-tsc-emit (a ruling) |
| maturity | 65.8 | 79.2 | the four cells recorded 75 (AOT, JS9); gate steps 0 (JS12); controls 20 -> 100 (5 of 5 families); every non-pass classed 100, a REAP row 100, records without a host path 100 |
| independence | 80.0 | 80.0 | AOT 0 (JS9); read, eval, print and judge 1, UNVERIFIED until a gate step runs them (JS12) |

## 5. Questions

- `:strip-tsc-emit` (4): `'use strict'` over non-simple parameters at the case's `@target` es2015 (2) and `import()` with no or three
  arguments (2). tsc reports no error and emits them unchanged, so its own output is invalid JavaScript today. (a) `:na`: there is no
  tsc lowering to copy, and the units are tests of tsc's diagnostics. (b) `:deferred`: the strip lowers them anyway (parameters
  moved into the body, as tsc does for ES5). Recommended (a).
- `:strip-known` (7): the brief asked the strip to choose script or module as tsc does. That covers 3 of them at most, and only with
  the cases' options (`@module`, module detection), which the strip does not see. The other 4 are early errors tsc does not report
  (a `catch` pattern redeclared by `var`, a name declared twice, `with (1) return;`, `export * from` a name inside a namespace).
  (a) `:deferred`, the strip to take the cases' options; (b) `:na`, tsc's own emit being invalid JavaScript as for the 4 above.
  Recommended (a) for the 3, (b) for the 4.
- `:accept-regex` (15) and `:manual` (6): an option the judge does not model (`@target`, `ignoreDeprecations`) or a unit outside
  the program. (a) `:deferred`, the judge to read the cases' options; (b) `:na`, a reader is judged at its own target, ESNext.
  Recommended (b).
- `:reject-stricter` (3): (a) `:deferred`, JS2 to read the two JSDoc types and the strict default; (b) `:na`, as typescript-go's parser
  at the pin rejects the JSDoc types too and the third is an option. Recommended (b).
- The JSS42 (ii) classification: 39 of the 49 are constructs tsc rejects, classed as verdict agreements as the ruling asks for
  `'use strict'` and empty bodies, rather than built. (a) Keep them as agreements; (b) build them anyway (Bun's transpiler does).
  Recommended (a).
- CLAUDE.md: `test/docs/claude-md-test.bash` counts the rows and crops from `cells.edn` and `crops.edn`, and requires CLAUDE.md to
  say "seventeen rows, 68 cells since" and "each of the seventeen crops'". This branch may not edit CLAUDE.md, so the test fails on
  those two lines alone. (a) The main session changes the two phrases on this branch line. (b) The test counts the rows of a branch
  line that holds a write-ahead row apart. (c) It stays failing until JS12's landing. Recommended (a): one line, no other check
  affected.
