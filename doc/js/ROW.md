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
  `strip/typescript` for the strip's passes: `pass`, plus `invalid-js` (JSS41 (a)). It also has a row `strip/ID` for each of the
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

- `:class-removed`: a class removed;
- `:record-changed`: one of test262's passes recorded as `fail/read`;
- `:list-shrunk`: a strip-error unit dropped from the list.

The record holds no per-unit list of the strip's refusals, only their count. `test/js/ts-strip-errors.edn` names the 176 units with
their StripError messages so that JSS42 can be applied unit by unit. It was made from a passing run of `bin/repr-js check typescript`
at `71c65478f`, whose counts are equal to the record's. It is a vector of pairs: one case has two units named `file3.ts`. Until the
check writes the list itself, a run whose refusals change must be carried into it by hand, and `--check` catches a size that
differs from the record's.

## 3. The classes and the rulings they cite

The user's rulings of 2026-12-11 on the read level, which later work will put into `bin/repr-js check`, classed here meanwhile:

| ruling | cases | class (file) | kind | before -> after |
|---|---|---|---|---|
| JSS39 (a): `CanBlockIsFalse` files not recorded | eval: none recorded already; read: the files read in both goals, host-independent | none | - | 0 -> 0 |
| JSS40 (a): test262's fixtures are input to their tests | 30 fixtures of `read-known.edn` | `:fixture` (read) | `:na` | 30 deferred -> 30 n/a |
| JSS41 (a): TypeScript's read judged by the verdict | accept-grammar 49 | `:accept-grammar` (read) | `:na` | 49 deferred -> 49 n/a |
| | reject-othercode 105, passes once the check's judge changes | `:reject-othercode` (read) | `:deferred` | 105 deferred (to pass) |
| | reject-es 33, accept-regex 16, manual 6, to fix or class | `:reject-es`, `:accept-regex`, `:manual` (read) | `:deferred` | 55 deferred |
| | the strip's invalid-js 449 | passes (print) | - | 449 non-passes -> 449 passes |
| JSS42: the strip's 176 strip-errors | 127 decorator units (auto-accessors; decorators on class expressions, anonymous classes, private members, a static block; a decorator naming a private member) | `:strip-decorator` (print) | `:na` | 127 deferred -> 127 n/a |
| | the other 49, to be built as a transform | `:strip-transform` (print) | `:deferred` | 49 deferred |

Two classes are named by no ruling, so both are `:deferred` (§5):

- `:reject-stricter`, read, 12 units. These are rejected where the baseline has no parse error.
- `:strip-known`, print, 12 units. Each is a stripped print that JavaScript rejects where tsc reports no paired code.

Every `:na` class's `:decided` cites the user with the date, as `crops.edn`'s `:na-rules :js` (D625-2 (a)) requires.

## 4. The crop, its independence, and what the scores wait for

`test/crops/crops.edn` has the crop as `{:id :js :name "JavaScript" :steps #"^(js|jsi)-" :branches #"^mac/js-"}`. Its only control
rule is the eval family's (`test/js/controls-eval.txt`). `bin/repr-js check` makes its four controls in its own run and holds them
there, with no file of them, so the read and print families have no rule. `test/crops/independence.edn` has five stages:

- read 1, eval 1, print 1 and judge 1: jsi built by TamaGo's go, `arbace.repr.js.check` and `arbace.js.check` on stage 0, and
  TypeScript's verdicts from the pinned corpus's own baselines (data, no tsc);
- AOT 0, because the stage does not exist until JS9.

No stage has a gate step. The user's ruling for queue 663 adds none before JS12. As a result, the four stages claimed at 1 are
printed UNVERIFIED (their score stands), and the gate-step maturity item is 0.

`bin/crops-score --ref js-row-1211`, at the commit that adds the row:

| | score | below 100 because |
|---|---|---|
| completeness | 73.0 | the mean of four cells, below |
| read | 99.8 (113,312 / 0 / 172; 79 n/a) | 105 reject-othercode (the check's judge, JSS41 (a)), 33 reject-es, 16 accept-regex, 6 manual (JS2's fixes or classing), 12 reject-stricter (a ruling or JS2's fix) |
| eval | 92.2 (73,817 / 0 / 6,247; 23 n/a) | 2,237 `:js5` (JS5's remaining slices: modules, explicit resource management, ...), 4,010 `:js6` (JS6: RegExp's matcher, Date) |
| AOT | 0 (no check yet) | JS9 (js2g, `test/js/check-aot.edn`) |
| print | 99.9 (116,715 / 0 / 61; 127 n/a) | 49 strip-transform (the strip's transform, JSS42), 12 strip-known (a ruling or the strip's fix) |
| maturity | 65.8 | the four cells recorded 75 (AOT, JS9); controls 20 (1 of 5 families: read's two and print's two wait for a control file of `bin/repr-js check`, or a rule the user accepts for its in-run controls); gate steps 0 (JS12, the user's ruling for queue 663); every non-pass classed 100, a REAP row 100, records without a host path 100 |
| independence | 80.0 | AOT 0 (JS9); read, eval, print and judge 1, UNVERIFIED until a gate step runs them (JS12) |

## 5. Questions

- `:reject-stricter` (12): (a) `:deferred`, JS2 to accept what typescript-go's parser accepts. This is a verdict JS2 gets wrong under
  JSS41 (a)'s rule, the mirror of accept-grammar. (b) `:na`, because tsc rejects the program anyway (its checker). Recommended (a),
  which is how the row classes them now.
- `:strip-known` (12): (a) `:deferred`; (b) split it. Five are import-defer units, a stage-3 feature that `features.edn` puts out of
  scope, so they would be `:na` as not recorded (§14). Seven are a stripped print's early error that tsc does not report: these stay
  `:deferred`, or the strip makes the print a module or a script as tsc's emit does. Recommended (b).
- The read and print families' controls: (a) `bin/repr-js check` writes its in-run controls to a file (`test/js/controls-read.txt`)
  that a `crops.edn` rule names; (b) a rule naming `arbace/repr/js/check.ae`'s control code. Recommended (a).
- CLAUDE.md: `test/docs/claude-md-test.bash` counts the rows and crops from `cells.edn` and `crops.edn`, and requires CLAUDE.md to
  say "seventeen rows, 68 cells since" and "each of the seventeen crops'". This branch may not edit CLAUDE.md, so the test fails on
  those two lines alone. (a) The main session changes the two phrases on this branch line. (b) The test counts the rows of a branch
  line that holds a write-ahead row apart. (c) It stays failing until JS12's landing. Recommended (a): one line, no other check
  affected.
