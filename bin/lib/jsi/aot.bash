# jsi's AOT level (doc/js/SPEC.md §14; JS9.2, queue 663): js2g (go/arbace/js/aot, run by `jsi js2g`) writes the units an AOT
# program knows at build as Go, which TamaGo's go builds with rt and jsi's runner into one program (the machine linked in for
# the code made at run time). Sourced by bin/jsi with its root, which calls jsi_aot_main VERB ARGS... for the verbs js2g and
# aot-own; corpora.bash, build.bash, tools.bash and check.bash sourced first.
#
#   js2g [OPTIONS] LIST OUT              jsi js2g: LIST's runs' units (run-batch's list) as Go, OUT/units.go (jsi's usage)
#   aot-own [--work DIR]                 JS9.2: jsi's own run cases (test/js/jsi/run/NAME.js, judged by NAME.out as the eval
#                                        level judges them) and QuickJS's four tests (completed, as at eval) built by js2g into
#                                        one program and run, each with no function of a unit known at build entered on the
#                                        machine (interp-static 0), with the own lines of test/js/controls-aot.txt
#                                        (wrong-case: a program whose js.binary calls js.delete's case, its run must fail;
#                                        stale-shape: a unit registered from a text one statement longer, refused at attach,
#                                        must be refused; as-interpreted: the units left on the machine, must be refused;
#                                        self: must pass)
#
# The programs' module is .tmp/jsi/aot/mod: jsi's printed module's js tree (bin/jsi build's print, linked) and jsi's command as
# a library (aotjsi: its package clause and main renamed, so each program's main is a few lines and jsi's package is compiled
# once), each program a directory p/NAME with its units' package and its main; their Go cache .tmp/jsi/aot/gocache, never the
# gate's. Memory: a build of a few hundred units about 0.5 GB; each run under ulimit -v 4 GiB. Out of every key: bin/lib/jsi/ is
# the crop's script library.

jsi_aot_usage() { sed -n '6,15p' "$root/bin/lib/jsi/aot.bash" | sed 's/^# \{0,1\}//' >&2; exit 2; }

declare -F jscorp_root >/dev/null || . "$root/bin/lib/repr-js/corpora.bash"
declare -F jsi_build >/dev/null || . "$root/bin/lib/repr-js/build.bash"
declare -F arbace_tool >/dev/null || . "$root/bin/lib/tools.bash"

jsi_aot_dir=$root/.tmp/jsi/aot

# jsi_aot_go ARGS...: TamaGo's go in the AOT module with its own cache
jsi_aot_go() {
  local goroot; goroot=$(jscorp_goroot)
  (cd "$jsi_aot_dir/mod" && export GOROOT="$goroot" GOTOOLCHAIN=local GOFLAGS= GOWORK=off GO111MODULE=on GOPROXY=off CGO_ENABLED=0 \
     GOCACHE="${JSI_AOT_GOCACHE:-$jsi_aot_dir/gocache}" GOMAXPROCS=${GOMAXPROCS:-4} && "$goroot/bin/go" "$@")
}

# jsi_aot_module: the programs' module made again from bin/jsi build's print (jsi built first when its forms changed)
jsi_aot_module() {
  local pm=$jsi_dir/print/mod m=$jsi_aot_dir/mod f
  jsi_build
  [ -d "$pm/js" ] && [ -d "$pm/jsi" ] || { echo "jsi aot: no print of jsi's module at $pm" >&2; return 1; }
  mkdir -p "$m"
  printf 'module arbace\n\ngo 1.27\n' > "$m/go.mod"
  rm -rf "$m/js" "$m/aotjsi"
  ln -s "$pm/js" "$m/js"
  mkdir -p "$m/aotjsi"
  for f in "$pm"/jsi/*.go; do
    sed -e '0,/^package main$/s//package aotjsi/' -e 's/^func main() {$/func Main() {/' "$f" > "$m/aotjsi/$(basename "$f")"
  done
  grep -q '^func Main() {$' "$m"/aotjsi/*.go || { echo "jsi aot: jsi's main not found in its print" >&2; return 1; }
}

# jsi_aot_main_go NAME [IMPORT...]: the main of the program p/NAME: aotjsi's Main with its units' package and the imports
jsi_aot_main_go() {
  local name=$1 i; shift
  printf 'package main\n\nimport (\n\t"arbace/aotjsi"\n\n\t_ "arbace/p/%s/units"\n' "$name"
  for i in "$@"; do printf '\t_ "%s"\n' "$i"; done
  printf ')\n\nfunc main() { aotjsi.Main() }\n'
}

# jsi_aot_program NAME LIST OUT [JS2G-OPTION...]: LIST's units written by js2g into p/NAME (its harness files with them, from
# test262's harness directory) and built into OUT (an executable); js2g's lines in OUT.units
jsi_aot_program() {
  local name=$1 list=$2 out=$3 p t262; shift 3
  p=$jsi_aot_dir/mod/p/$name
  t262=$(jscorp_root test262)
  rm -rf "$p"; mkdir -p "$p/units" "$p/main"
  ( ulimit -v 4194304; "$(jsi_exe)" js2g --pkg units --harness "$t262/harness" --root "$t262" "$@" "$list" "$p/units" ) > "$out.units" ||
    { echo "jsi aot: js2g failed on $list" >&2; return 1; }
  jsi_aot_main_go "$name" > "$p/main/main.go"
  jsi_aot_go build -p 2 -trimpath -buildvcs=false -o "$out" "./p/$name/main" ||
    { echo "jsi aot: the program $name did not build" >&2; return 1; }
}

# jsi_aot_own_run PROG NAME [FLAG...]: an own case's run on PROG: pass, or fail with the reason (the output against NAME.out,
# then interp-static)
jsi_aot_own_run() {
  local prog=$1 name=$2 got err st; shift 2
  got=$( (cd "$root" && ulimit -v 4194304 && "$prog" run --zone utc "$@" "test/js/jsi/run/$name.js") 2> "$work/own-$name.err" || true)
  st=$(sed -n 's/^jsi aot: interp-static \([0-9]*\) .*/\1/p' "$work/own-$name.err")
  if [ "$got" != "$(cat "$root/test/js/jsi/run/$name.out")" ]; then
    printf 'fail\tgot %s\n' "$(printf '%s' "$got" | tr '\n\t' '| ' | cut -c1-200)"
  elif [ "${st:-x}" != 0 ]; then printf 'fail\tinterpreted: %s functions of test/js/jsi/run/%s.js\n' "${st:-?}" "$name"
  else printf 'pass\t\n'; fi
}

jsi_aot_own() {
  local work=$jsi_aot_dir/own t0 f n q rc=0
  while [ $# -gt 0 ]; do
    case $1 in
      --work) work=$2; shift ;;
      *) jsi_aot_usage ;;
    esac
    shift
  done
  case $work in /*) ;; *) work=$PWD/$work ;; esac
  t0=$(date -u +%s)
  rm -rf "$work"; mkdir -p "$work"
  jsi_aot_module || return 1
  q=$(jscorp_quickjs_root)
  : > "$work/list.tsv"
  for f in "$root"/test/js/jsi/run/*.js; do printf 'own:%s\traw\t%s\t-\n' "$(basename "$f" .js)" "$f"; done >> "$work/list.tsv"
  for f in test_closure.js test_language.js test_loop.js test_bigint.js; do
    printf 'quickjs:tests/%s\tquickjs\t%s/tests/%s\t-\n' "$f" "$q" "$f"
  done > "$work/qjs.tsv"
  cat "$work/qjs.tsv" >> "$work/list.tsv"
  jsi_aot_program own "$work/list.tsv" "$work/prog" || return 1
  # the own cases, then QuickJS's (run-batch's outcome line: ID OUTCOME MISSING STEPS US FIFTH STATIC DYNAMIC UNIT)
  : > "$work/rows.tsv"
  for f in "$root"/test/js/jsi/run/*.js; do
    n=$(basename "$f" .js)
    printf 'own:%s\t%s\n' "$n" "$(jsi_aot_own_run "$work/prog" "$n")" >> "$work/rows.tsv"
  done
  (ulimit -v 4194304; "$work/prog" run-batch --harness "$(jscorp_root test262)/harness" "$work/qjs.tsv") > "$work/qjs.out" || rc=1
  awk -F'\t' '{ if ($2 != "completed") print $1 "\tfail\t" $2; else if ($7 != 0) print $1 "\tfail\tinterpreted: " $7 " functions of " $9
                else print $1 "\tpass\t" }' "$work/qjs.out" >> "$work/rows.tsv"
  # the controls (test/js/controls-aot.txt's own lines): their programs built apart
  local id subj mode alt held want got ctlbad=0
  : > "$work/controls.tsv"
  while read -r id subj mode; do
    case $subj in own:*) ;; *) continue ;; esac
    n=${subj#own:}
    want=pass; case $id in _control/*) want=fail ;; esac
    case $mode in
      self) got=$(jsi_aot_own_run "$work/prog" "$n") ;;
      as-interpreted) got=$(jsi_aot_own_run "$work/prog" "$n" --aot-disable) ;;
      wrong-case)
        [ -x "$work/prog-wrong" ] || jsi_aot_program own-wrong "$work/list.tsv" "$work/prog-wrong" --swap js.binary=js.delete || return 1
        got=$(jsi_aot_own_run "$work/prog-wrong" "$n") ;;
      stale-shape)
        # the subject's text with an expression statement more (`0;` at its end: a js.const and a completion more in the
        # sloppy script's top level), its unit registered under the original's key
        alt=$work/stale-$n.js
        { cat "$root/test/js/jsi/run/$n.js"; printf '0;\n'; } > "$alt"
        jsi_aot_program own-stale-$n "$work/list.tsv" "$work/prog-stale-$n" --rekey "$root/test/js/jsi/run/$n.js=$alt" || return 1
        got=$(jsi_aot_own_run "$work/prog-stale-$n" "$n") ;;
      *) got=$(printf 'none\tunknown mode %s' "$mode") ;;
    esac
    held=no; [ "${got%%$'\t'*}" = "$want" ] && held=yes
    [ $held = yes ] || ctlbad=$((ctlbad + 1))
    printf '%s\t%s\t%s %s judged %s, must %s\n' "$id" "$held" "$subj" "$mode" "$(printf '%s' "$got" | tr '\t' ' ')" "$want" >> "$work/controls.tsv"
  done < <(grep -v '^#' "$root/test/js/controls-aot.txt" | awk 'NF >= 3')
  local npass nrows
  nrows=$(wc -l < "$work/rows.tsv"); npass=$(awk -F'\t' '$2 == "pass"' "$work/rows.tsv" | wc -l)
  awk -F'\t' '$2 != "pass" { print "jsi aot-own: FAIL " $1 ": " $3 }' "$work/rows.tsv"
  awk -F'\t' '{ print "jsi aot-own: " ($2 == "yes" ? "held" : "BROKEN") " " $1 ": " $3 }' "$work/controls.tsv"
  echo "jsi aot-own: $nrows rows, $npass pass; $(wc -l < "$work/controls.tsv") controls, $ctlbad not as they must be; wall $(( $(date -u +%s) - t0 )) s"
  rm -f "$work"/prog*
  [ "$npass" = "$nrows" ] && [ $ctlbad = 0 ] && [ $rc = 0 ] && [ -s "$work/controls.tsv" ] || { echo "jsi aot-own: FAIL" >&2; return 1; }
  echo "jsi aot-own: ok"
}

jsi_aot_main() {
  local verb=${1:-}; shift || true
  case $verb in
    js2g) jsi_build; exec "$(jsi_exe)" js2g "$@" ;;
    aot-own) jsi_aot_own "$@" ;;
    *) jsi_aot_usage ;;
  esac
}
