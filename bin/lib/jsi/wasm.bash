# bin/jsi wasm (doc/js/SPEC.md §16.2-§16.3; JS8.1, queue 663; JSS69 (a)): jsi in the page, jsi.wasm (go/arbace/jsi/web, bin/jsi
# build --wasm) started by its loader (js/web/loader.js) through Go's wasm_exec.js, judged headless on jsi's own page world
# through the shim (bin/jsi shim page: WebAssembly's API over wai, the browser's glue the loader and wasm_exec.js, unedited).
# Sourced by bin/jsi with its root and the verb's arguments; corpora.bash, build.bash and tools.bash sourced first.
#
#   wasm run [--strict|--module] FILE...
#                     the files run by jsi.wasm in a page as `jsi run --zone utc` runs them (print's lines and the outcome);
#                     each file's directory served (its files, not below), so that its imports resolve
#   wasm --check [--record] [--work DIR]
#                     jsi.wasm in one page runs jsi's own run cases (test/js/jsi/run/*.js, kind run, as `bin/jsi check` runs
#                     them) and the runs of test/js/essential-wasm.txt (a sample of the eval level's essential subset, kind
#                     test262, as run-batch runs them: the harness files, the test, its module files); each judged by native
#                     jsi's run of the same files in the same process's terms: an own case's lines (print's and the outcome)
#                     equal to `jsi run --zone utc`'s, a test262 run's outcome and missing lines equal to `jsi run-batch`'s;
#                     the negative controls test/js/controls-wasm.txt; rows wasm/ID in test/js/page-results.edn (the page/
#                     rows left to bin/jsi page --check), classes test/js/divergences-page.edn (arbace.js.page wasm)
#
# The page (WORK/page): loader.js and wasm_exec.js copied, jsi.wasm linked, own/ the own cases, t262 a link to test262's
# root, engine.json the manifest (jsi's key, the files, the runs). The work (default .tmp/jsi/wasm/check): page/, wasm.out
# (the page's console), wasm.err, wasm.time, blocks/ (one file a run), ref/ (native jsi's), rows.tsv, controls.tsv,
# results.edn. Memory: the page's run is one shim process (jsi.wasm interpreted by wai), under ulimit -v 4 GiB.

jsi_wasm_dir=$root/.tmp/jsi/wasm

jsi_wasm_usage() { sed -n '6,16p' "$root/bin/lib/jsi/wasm.bash" | sed 's/^# \{0,1\}//' >&2; exit 2; }

# jsi_wasm_page DIR WASM: a page of jsi's loader in DIR (engine.json written by the caller), WASM linked as its jsi.wasm
jsi_wasm_page() {
  local goroot; goroot=$(jscorp_goroot)
  rm -rf "$1"; mkdir -p "$1"
  cp "$root/js/web/loader.js" "$1/loader.js"
  cp "$goroot/lib/wasm/wasm_exec.js" "$1/wasm_exec.js"
  ln -s "$2" "$1/jsi.wasm"
}

# jsi_wasm_run_page OUT PAGE: the page run by the shim's driver: OUT.out (the page's console), OUT.err, OUT.time, OUT.status
jsi_wasm_run_page() {
  local o=$1 pg=$2 st=0
  (ulimit -v 4194304; command time -v -o "$o.time" timeout "${JSI_WASM_TIMEOUT:-1200}" "$(shim_exe)" page --entry loader.js "$pg") \
    > "$o.out" 2> "$o.err" < /dev/null || st=$?
  echo "$st" > "$o.status"
}

# jsi_wasm_json_list WORD...: the words as a JSON array of strings (paths: no quote, backslash or control character)
jsi_wasm_json_list() { local s="" w; for w in "$@"; do s="$s${s:+, }\"$w\""; done; printf '[%s]' "$s"; }

# jsi_wasm_deps T262 PATH: the files a test262 file reaches by relative specifiers (its module graph and dynamic imports),
# transitively, as paths below T262 (a specifier that names no file left out: the run's own error)
jsi_wasm_deps() {
  local t262=$1 todo=("$2") seen=" $2 " p d s q
  while [ ${#todo[@]} -gt 0 ]; do
    p=${todo[0]}; todo=("${todo[@]:1}"); d=$(dirname "$p")
    for s in $(grep -oE "['\"]\.\.?/[^'\"]+['\"]" "$t262/$p" 2>/dev/null | tr -d "'\"" | LC_ALL=C sort -u); do
      q=$(realpath -m --relative-to="$t262" "$t262/$d/$s")
      case $q in ../*) continue ;; esac
      [ -f "$t262/$q" ] || continue
      case $seen in *" $q "*) continue ;; esac
      seen="$seen$q "; todo+=("$q"); echo "$q"
    done
  done
}

# jsi_wasm_check_plan WORK: WORK/sample.tsv, test/js/essential-wasm.txt's IDs' runs from the eval level's plan (ID, mode, path,
# includes), each listed ID planned (an ID the plan lacks fails the check)
jsi_wasm_check_plan() {
  local work=$1
  grep -v '^#' "$root/test/js/essential-wasm.txt" | awk 'NF { print $1 }' > "$work/sample.ids"
  jsi_check_plan "$t262" > "$work/plan.tsv"
  awk -F'\t' 'NR == FNR { want[$1] = 1; next } ($1 in want) && $2 == "run" { print $1 "\t" $4 "\t" $3 "\t" $5 }' \
    "$work/sample.ids" "$work/plan.tsv" > "$work/sample.tsv"
  awk -F'\t' 'NR == FNR { have[$1] = 1; next } !($1 in have)' "$work/sample.tsv" "$work/sample.ids" > "$work/sample.missing"
  if [ -s "$work/sample.missing" ]; then
    echo "jsi wasm: IDs of test/js/essential-wasm.txt the plan lacks: $(head -5 "$work/sample.missing" | tr '\n' ' ')" >&2; return 1
  fi
}

# jsi_wasm_manifest WORK KEY: WORK/page/engine.json: the own cases (kind run) and the sample's runs (kind test262), their files
jsi_wasm_manifest() {
  local work=$1 key=$2 f n id mode path incl files runs="" all=() pre p
  for f in "$root"/test/js/jsi/run/*.js; do
    n=$(basename "$f" .js)
    mkdir -p "$work/page/own"; ln -s "$f" "$work/page/own/$n.js"
    all+=("own/$n.js")
    runs="$runs${runs:+,
 }{\"id\": \"own:$n\", \"kind\": \"run\", \"goal\": \"script\", \"files\": $(jsi_wasm_json_list "own/$n.js")}"
  done
  ln -s "$t262" "$work/page/t262"
  while IFS=$'\t' read -r id mode path incl; do
    pre=()
    if [ "${mode%%,*}" != raw ]; then
      pre=(assert.js sta.js)
      case ,$mode, in *,async,*) pre+=(doneprintHandle.js) ;; esac
      [ "$incl" = - ] || [ -z "$incl" ] || pre+=($(echo "$incl" | tr ',' ' '))
    fi
    files=()
    for p in ${pre[@]+"${pre[@]}"}; do files+=("t262/harness/$p"); done
    files+=("t262/$path")
    all+=("${files[@]}")
    for p in $(jsi_wasm_deps "$t262" "$path"); do all+=("t262/$p"); done
    runs="$runs${runs:+,
 }{\"id\": \"$id\", \"kind\": \"test262\", \"mode\": \"$mode\", \"files\": $(jsi_wasm_json_list "${files[@]}")}"
  done < "$work/sample.tsv"
  printf '{"key": "%s",\n "files": %s,\n "runs": [\n %s]}\n' "$key" \
    "$(jsi_wasm_json_list $(printf '%s\n' "${all[@]}" | LC_ALL=C sort -u))" "$runs" > "$work/page/engine.json"
}

# jsi_wasm_blocks OUT DIR: the page's console split into DIR/ID, one file a run (the lines after its "=== ID" head)
jsi_wasm_blocks() {
  rm -rf "$2"; mkdir -p "$2"
  awk -v d="$2" '/^=== / { if (f != "") close(f); n = substr($0, 5); gsub(/\//, "|", n); f = d "/" n; printf "" > f; next } f != "" { print > f }' "$1"
}

# jsi_wasm_judge_own NAME BLOCK REF: a row: the own case's lines in the page equal to native jsi's
jsi_wasm_judge_own() {
  if [ ! -f "$2" ]; then printf 'wasm/own:%s\tfail\tno lines in the page'"'"'s console\n' "$1"
  elif cmp -s "$2" "$3"; then printf 'wasm/own:%s\tpass\t\n' "$1"
  else printf 'wasm/own:%s\tfail\tline %s differs from native jsi'"'"'s: %s\n' "$1" \
         "$(cmp "$2" "$3" 2>&1 | sed -n 's/.*line \([0-9]*\).*/\1/p')" "$(head -c 300 "$2" | tr '\n\t' '| ' | tr -d '"\\')"; fi
}

# jsi_wasm_judge_t262 ID BLOCK REF-LINE: a row: the run's outcome and missing lines in the page equal to run-batch's fields
jsi_wasm_judge_t262() {
  local id=$1 got want res miss
  res=$(printf '%s' "$3" | cut -f2); miss=$(printf '%s' "$3" | cut -f3)
  want=$res; [ "$miss" = - ] || want="$want
missing $miss"
  if [ ! -f "$2" ]; then printf 'wasm/%s\tfail\tno lines in the page'"'"'s console\n' "$id"; return; fi
  got=$(cat "$2")
  if [ -z "$res" ]; then printf 'wasm/%s\tfail\tno native run\n' "$id"
  elif [ "$got" = "$want" ]; then printf 'wasm/%s\tpass\t\n' "$id"
  else printf 'wasm/%s\tfail\t%s, native %s\n' "$id" "$(printf '%s' "$got" | tr '\n\t' '| ' | cut -c1-200 | tr -d '"\\')" \
         "$(printf '%s' "$want" | tr '\n\t' '| ' | cut -c1-200 | tr -d '"\\')"; fi
}

# jsi_wasm_row ID BLOCK-DIR [REF-ID]: ID's row, its block judged against REF-ID's native run (default its own)
jsi_wasm_row() {
  local id=$1 bd=$2 ref=${3:-$1} b
  b=$bd/$(printf '%s' "$id" | tr '/' '|')
  case $id in
    own:*) jsi_wasm_judge_own "${id#own:}" "$b" "$work/ref/own/${ref#own:}.out" ;;
    *) jsi_wasm_judge_t262 "$id" "$b" "$(awk -F'\t' -v i="$ref" '$1 == i' "$work/ref/t262.out")" ;;
  esac
}

jsi_wasm_check() {
  local record=check work=$jsi_wasm_dir/check exe wasm key t262 f n id subj mode other v t0
  while [ $# -gt 0 ]; do
    case $1 in
      --record) record=record ;;
      --work) work=$(realpath -m "$2"); shift ;;
      *) jsi_wasm_usage ;;
    esac
    shift
  done
  t0=$(date -u +%s)
  jsi_wasm_build; shim_build
  exe=$(jsi_exe); wasm=$(jsi_wasm); key=$(jsi_key); t262=$(jscorp_root test262)
  rm -rf "$work"; mkdir -p "$work/ref/own"
  jsi_wasm_check_plan "$work" || return 1
  # the page: every run in one jsi.wasm, the module's start paid once
  jsi_wasm_page "$work/page" "$wasm"
  jsi_wasm_manifest "$work" "$key"
  jsi_wasm_run_page "$work/wasm" "$work/page"
  jsi_wasm_blocks "$work/wasm.out" "$work/blocks"
  # native jsi's runs of the same files: the own cases as bin/jsi check runs them, the sample by run-batch
  for f in "$root"/test/js/jsi/run/*.js; do
    n=$(basename "$f" .js)
    (cd "$root" && ulimit -v 4194304 && "$exe" run --zone utc "test/js/jsi/run/$n.js") > "$work/ref/own/$n.out" 2>&1 || true
  done
  awk -F'\t' -v R="$t262" '{ print $1 "\t" $2 "\t" R "/" $3 "\t" $4 }' "$work/sample.tsv" > "$work/ref/t262.tsv"
  (ulimit -v 4194304; "$exe" run-batch --harness "$t262/harness" "$work/ref/t262.tsv") > "$work/ref/t262.out" 2> "$work/ref/t262.err" || true
  # the rows
  : > "$work/rows.tsv"
  for f in "$root"/test/js/jsi/run/*.js; do jsi_wasm_row "own:$(basename "$f" .js)" "$work/blocks" >> "$work/rows.tsv"; done
  while IFS=$'\t' read -r id _; do jsi_wasm_row "$id" "$work/blocks" >> "$work/rows.tsv"; done < "$work/sample.tsv"
  # the controls: vs OTHER (the subject's run judged by OTHER's native run), key (a page whose jsi.wasm is linked at another
  # key: refused, so the subject's row fails), self (a _check/: the subject's own row)
  : > "$work/controls.tsv"
  while read -r id subj mode other; do
    case $id in ''|'#'*) continue ;; esac
    case $mode in
      vs) v=$(jsi_wasm_row "$subj" "$work/blocks" "$other") ;;
      self) v=$(jsi_wasm_row "$subj" "$work/blocks") ;;
      key)
        mkdir -p "$work/ctl"
        jsi_wasm_link "$(printf 'another %s' "$key" | sha256sum | cut -c1-64)" "$work/ctl/other.wasm"
        jsi_wasm_page "$work/ctl/page" "$work/ctl/other.wasm"
        mkdir -p "$work/ctl/page/own"; ln -s "$root/test/js/jsi/run/${subj#own:}.js" "$work/ctl/page/own/"
        printf '{"key": "%s", "files": ["own/%s.js"], "runs": [{"id": "%s", "kind": "run", "goal": "script", "files": ["own/%s.js"]}]}\n' \
          "$key" "${subj#own:}" "$subj" "${subj#own:}" > "$work/ctl/page/engine.json"
        jsi_wasm_run_page "$work/ctl/wasm" "$work/ctl/page"
        jsi_wasm_blocks "$work/ctl/wasm.out" "$work/ctl/blocks"
        v=$(jsi_wasm_row "$subj" "$work/ctl/blocks")
        [ -s "$work/ctl/blocks/$subj" ] || v="$v (the console: $(head -1 "$work/ctl/wasm.out" | cut -c1-120 | tr -d '"\\'))" ;;
      *) printf '%s\tBROKEN\tunknown mode %s\n' "$id" "$mode" >> "$work/controls.tsv"; continue ;;
    esac
    shim_control "$id" "$v" >> "$work/controls.tsv"
  done < "$root/test/js/controls-wasm.txt"
  {
    echo "jsi wasm: jsi.wasm $(stat -c %s "$(readlink -f "$wasm")") bytes at key $(cut -c1-12 <<< "$key"); the page's run: status $(cat "$work/wasm.status"), wall $(sed -n 's/.*Elapsed (wall clock) time (h:mm:ss or m:ss): //p' "$work/wasm.time"), peak RSS $(sed -n 's/.*Maximum resident set size (kbytes): //p' "$work/wasm.time") KiB; $(wc -l < "$work/rows.tsv") runs"
    echo "jsi wasm: wall $(( $(date -u +%s) - t0 )) s"
  } > "$work/summary.txt"
  cat "$work/summary.txt"
  cd "$root"
  arbace_tool -m arbace.js.page wasm "$work" test/js/page-results.edn test/js/divergences-page.edn "$record"
}

# jsi_wasm_run_files [--strict|--module] FILE...: `jsi run --zone utc`'s run of the files by jsi.wasm in a page
jsi_wasm_run_files() {
  local goal=script work=$jsi_wasm_dir/run f g names=() served=() n=0
  case ${1:-} in --strict) goal=strict; shift ;; --module) goal=module; shift ;; esac
  [ $# -gt 0 ] || jsi_wasm_usage
  jsi_wasm_build; shim_build
  jsi_wasm_page "$work/page" "$(jsi_wasm)"
  mkdir -p "$work/page/f"
  for f in "$@"; do
    [ -f "$f" ] || { echo "jsi wasm: no file $f" >&2; return 2; }
    # the file's directory served whole (its regular files, not below), so that its imports resolve
    n=$((n + 1)); ln -s "$(dirname "$(realpath "$f")")" "$work/page/f/$n"
    names+=("f/$n/$(basename "$f")")
    for g in "$(dirname "$(realpath "$f")")"/*; do [ -f "$g" ] && served+=("f/$n/$(basename "$g")"); done
  done
  printf '{"key": "%s", "files": %s, "runs": [{"kind": "run", "goal": "%s", "files": %s}]}\n' "$(jsi_key)" \
    "$(jsi_wasm_json_list "${served[@]}")" "$goal" "$(jsi_wasm_json_list "${names[@]}")" > "$work/page/engine.json"
  jsi_wasm_run_page "$work/run" "$work/page"
  cat "$work/run.out"; cat "$work/run.err" >&2
  [ "$(tail -1 "$work/run.out")" = completed ]
}

jsi_wasm_main() {
  case ${1:-} in
    --check) shift; jsi_wasm_check "$@" ;;
    run) shift; jsi_wasm_run_files "$@" ;;
    *) jsi_wasm_usage ;;
  esac
}
