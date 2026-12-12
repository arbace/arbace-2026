# bin/jsi bun (doc/js/SPEC.md §17.2's JS10.1, queue 663): JavaScript and TypeScript run as Bun runs them, on jsi's Bun host
# (go/arbace/js/bun: Bun's resolution, CommonJS and ES modules, TypeScript stripped as it loads, JSON, TOML and text
# imports, the builtins' registry, files only through mounts) by the Bun driver (go/arbace/jsi/bun): a build of its own,
# keyed by its forms and js's, so that jsi's own build (bin/jsi build) never compiles the Bun host; and the check of the Bun
# samples. Sourced by bin/jsi with its root and the verb's arguments; corpora.bash and tools.bash sourced first.
#
#   bun run [--mount GUEST=HOST[:ro]]... [--cwd GUEST] [--conditions NAME]... FILE [ARG...]
#                                    one run of the driver (its usage: go/arbace/jsi/bun's header); without --mount FILE's
#                                    directory is mounted at /app
#   bun --check [--record] [--work DIR]
#                                    the Bun samples: test/js/bun-apps/NAME (rows app/NAME) and jsi's own Bun cases
#                                    test/js/own/bun-NAME (rows own/bun-NAME), each run from its directory with its args file
#                                    and judged by its own statement (want.out byte for byte, want.status, default 0, want.err's
#                                    first line, else an empty standard error); the controls test/js/controls-bun.txt's; against
#                                    test/js/bun-results.edn, classes test/js/divergences-bun.edn (arbace.js.bun)
#
# The work (default .tmp/jsi/bun/check): runs/ID (out, err, status), rows.tsv, controls.tsv, results.edn. The build:
# .tmp/jsi/bun/{print,print-root,bun,key}. Memory: the print about 1 GB, go build about 1 GB, one at a time; a run under
# ulimit -v 4 GiB.

bun_dir=$root/.tmp/jsi/bun

bun_exe() { echo "${JSI_BUN_EXE:-$bun_dir/bun}"; }

bun_usage() { sed -n '7,16p' "$root/bin/lib/jsi/bun.bash" | sed 's/^# \{0,1\}//' >&2; exit 2; }

# bun_key: the SHA-256 of the driver's forms, js's (the Bun host among them, the page world's WebAssembly API not) and Go's
# VERSION
bun_key() {
  local goroot; goroot=$(jscorp_goroot)
  { (cd "$root" && find go/arbace/js.ae go/arbace/js go/arbace/jsi/bun.ae go/arbace/jsi/bun -type f \
       -not -path "go/arbace/js/page/wasm*" | LC_ALL=C sort | xargs sha256sum)
    (cd "$root" && find $bun_sqlite_links -type f | LC_ALL=C sort | xargs sha256sum)
    head -1 "$goroot/VERSION"; } | sha256sum | cut -c1-64
}

# bun_sqlite_links (JS10.8): what bun:sqlite's glue (go/arbace/js/bun/sqlite) links beside js's: ci's back end, crt and
# arbace/clib with SQLite's node program (arbace/clib/sqlite, shared with pyi), paths under the root; in the driver's key
# and print, never in jsi's own
bun_sqlite_links="go/arbace/ci.ae go/arbace/ci go/arbace/crt.ae go/arbace/crt go/arbace/clib.ae go/arbace/clib/clib.ae
  go/arbace/clib/clib_test.ae go/arbace/clib/sqlite.ae go/arbace/clib/sqlite"

# bun_build: the driver built when its key changed ($JSI_BUN_EXE: that executable instead); prints nothing
bun_build() {
  [ -z "${JSI_BUN_EXE:-}" ] || return 0
  local key goroot out=$bun_dir/print src=$bun_dir/print-root exe=$bun_dir/bun
  goroot=$(jscorp_goroot)
  key=$(bun_key)
  if [ -x "$exe" ] && [ "$(cat "$bun_dir/key" 2>/dev/null)" = "$key" ]; then return 0; fi
  rm -rf "$out" "$src"; mkdir -p "$src/go/arbace/jsi"
  ln -s "$root/go/arbace/js.ae" "$src/go/arbace/"
  cp -rs "$root/go/arbace/js" "$src/go/arbace/"
  rm -rf "$src/go/arbace/js/page/wasm" "$src/go/arbace/js/page/wasm.ae"
  ln -s "$root/go/arbace/jsi/bun.ae" "$root/go/arbace/jsi/bun" "$src/go/arbace/jsi/"
  local f; mkdir -p "$src/go/arbace/clib"
  for f in $bun_sqlite_links; do ln -s "$root/$f" "$src/$(dirname "$f")/"; done
  ARBACE_PRINT_GOMEMLIMIT=${ARBACE_PRINT_GOMEMLIMIT:-1500MiB} "$root/bin/build-go" --print-only --module arbace --work "$out" "$src" >&2
  (cd "$out/mod" && export GOROOT="$goroot" GOTOOLCHAIN=local GOFLAGS= GOWORK=off GO111MODULE=on GOPROXY=off CGO_ENABLED=0 \
     GOCACHE="${JSI_BUN_GOCACHE:-${GOCACHE:-$bun_dir/gocache}}" GOMAXPROCS=${GOMAXPROCS:-4} &&
     "$goroot/bin/go" build -p 2 -trimpath -o "$exe.new" ./jsi/bun/)
  mv -f "$exe.new" "$exe"
  echo "$key" > "$bun_dir/key"
}

bun_clean() { grep -m1 . "$1" | cut -c1-160 | tr '\t"\\' '  /'; }

# bun_row ID DIR [WANT-DIR [EXTRA...]]: DIR's sample run from DIR with its args (EXTRA: more of the driver's options, before
# them), judged against WANT-DIR's statement (default DIR's; another's for a control); a rows.tsv line
bun_row() {
  local id=$1 d=$2 wd=${3:-$2} o st want
  shift 2; [ $# -gt 0 ] && shift
  o=$work/runs/$(echo "$id" | tr '/' '_'); rm -rf "$o"; mkdir -p "$o"
  [ -f "$d/args" ] || { printf '%s\tfail\tno args file\n' "$id"; return; }
  st=0
  (cd "$d" && ulimit -v 4194304 && exec timeout "${JSI_BUN_TIMEOUT:-300}" "$(bun_exe)" run "$@" $(cat args)) \
    > "$o/out" 2> "$o/err" < /dev/null || st=$?
  echo "$st" > "$o/status"
  want=0; [ -f "$wd/want.status" ] && want=$(cat "$wd/want.status")
  if [ "$st" != "$want" ]; then
    printf '%s\tfail\tstatus %s, stated %s: %s\n' "$id" "$st" "$want" "$(bun_clean "$o/err")"; return
  fi
  if ! cmp -s "$o/out" "$wd/want.out"; then
    printf '%s\tfail\tstandard output differs from want.out at line %s\n' "$id" \
      "$(cmp "$o/out" "$wd/want.out" 2>&1 | sed -n 's/.*line \([0-9]*\).*/\1/p')"; return
  fi
  if [ -f "$wd/want.err" ]; then
    [ "$(head -1 "$o/err")" = "$(head -1 "$wd/want.err")" ] || { printf '%s\tfail\tstandard error'"'"'s first line differs from want.err: %s\n' "$id" "$(bun_clean "$o/err")"; return; }
  elif [ -s "$o/err" ]; then
    printf '%s\tfail\tstandard error not empty: %s\n' "$id" "$(bun_clean "$o/err")"; return
  fi
  printf '%s\tpass\t\n' "$id"
}

# bun_sqlite_row ID DIR (JS10.8): a bun:sqlite sample (test/js/bun-sqlite/NAME, rows sqlite/NAME) run by bun_row from a copy
# whose args have @scratch, a fresh empty directory of the run's (its writable mount), put in; judged by DIR's statement
bun_sqlite_row() {
  local id=$1 d=$2 cp sc
  cp=$work/copies/$(echo "$id" | tr / _); sc=$work/scratch/$(echo "$id" | tr / _)
  rm -rf "$cp" "$sc"; mkdir -p "$(dirname "$cp")" "$sc"; cp -r "$d" "$cp"
  sed -i "s|@scratch|$sc|g" "$cp/args"
  bun_row "$id" "$cp" "$d"
}

# bun_subject ID: a row's directory
bun_subject() {
  case $1 in
    app/*) echo "$root/test/js/bun-apps/${1#app/}" ;;
    own/*) echo "$root/test/js/own/${1#own/}" ;;
    sqlite/*) echo "$root/test/js/bun-sqlite/${1#sqlite/}" ;;
  esac
}

# bun_control ID VERDICT-ROW: a controls.tsv line: a _control/ must fail, a _check/ pass
bun_control() {
  local id=$1 v=$2
  case $id in
    _check/*) case $v in *"	pass	"*) printf '%s\theld\tpasses, as it must\n' "$id" ;;
                *) printf '%s\tBROKEN\tmust pass: %s\n' "$id" "$(echo "$v" | tr '\t' ' ')" ;; esac ;;
    *) case $v in *"	fail	"*) printf '%s\theld\tfails as it must: %s\n' "$id" "$(echo "$v" | cut -f3 | cut -c1-120)" ;;
         *) printf '%s\tBROKEN\tmust fail: %s\n' "$id" "$(echo "$v" | tr '\t' ' ')" ;; esac ;;
  esac
}

bun_check() {
  local record=check work=$bun_dir/check d n cid subj mode a b c sd cp v
  while [ $# -gt 0 ]; do
    case $1 in
      --record) record=record ;;
      --work) work=$(realpath -m "$2"); shift ;;
      *) bun_usage ;;
    esac
    shift
  done
  bun_build
  rm -rf "$work"; mkdir -p "$work/runs"
  : > "$work/rows.tsv"; : > "$work/controls.tsv"
  for d in "$root"/test/js/bun-apps/*/; do
    n=$(basename "$d"); bun_row "app/$n" "${d%/}" >> "$work/rows.tsv"
  done
  for d in "$root"/test/js/own/bun-*/; do
    n=$(basename "$d"); bun_row "own/$n" "${d%/}" >> "$work/rows.tsv"
  done
  for d in "$root"/test/js/bun-sqlite/*/; do
    n=$(basename "$d"); bun_sqlite_row "sqlite/$n" "${d%/}" >> "$work/rows.tsv"
  done
  # the controls (each run under its own ID, judged by the rows' judge against its subject's statement): swap-condition FILE A
  # B (a copy of the sample whose FILE, a package.json, has the targets of its first conditions A and B swapped: the other
  # file loads), mount-parent (the sample with its own directory mounted at / beside its mounts: what the sandbox refuses is
  # reachable), self (the sample as it is)
  while read -r cid subj mode a b c; do
    case $cid in ''|'#'*) continue ;; esac
    sd=$(bun_subject "$subj")
    [ -n "$sd" ] && [ -d "$sd" ] || { printf '%s\tBROKEN\tno subject %s\n' "$cid" "$subj" >> "$work/controls.tsv"; continue; }
    case $mode in
      swap-condition)
        cp=$work/copies/$(echo "$cid" | tr '/' '_'); rm -rf "$cp"; mkdir -p "$(dirname "$cp")"; cp -r "$sd" "$cp"
        [ -f "$cp/$a" ] || { printf '%s\tBROKEN\tno file %s in %s\n' "$cid" "$a" "$subj" >> "$work/controls.tsv"; continue; }
        B=$b C=$c perl -0pi -e 's/("\Q$ENV{B}\E"\s*:\s*)("[^"]*")(.*?"\Q$ENV{C}\E"\s*:\s*)("[^"]*")/$1$4$3$2/s or die "no swap\n"' "$cp/$a" \
          || { printf '%s\tBROKEN\tthe conditions %s and %s not found in %s\n' "$cid" "$b" "$c" "$a" >> "$work/controls.tsv"; continue; }
        v=$(bun_row "$cid" "$cp" "$sd") ;;
      mount-parent) v=$(bun_row "$cid" "$sd" "$sd" --cwd /app --mount "/=$sd") ;;
      self) v=$(bun_row "$cid" "$sd") ;;
      sqlite-self) v=$(bun_sqlite_row "$cid" "$sd") ;;
      sqlite-fault) v=$(JSI_BUN_SQLITE_FAULT=$a bun_sqlite_row "$cid" "$sd") ;;
      *) printf '%s\tBROKEN\tunknown mode %s\n' "$cid" "$mode" >> "$work/controls.tsv"; continue ;;
    esac
    bun_control "$cid" "$v" >> "$work/controls.tsv"
  done < "$root/test/js/controls-bun.txt"
  cd "$root"
  arbace_tool -m arbace.js.bun check "$work" test/js/bun-results.edn test/js/divergences-bun.edn "$record"
}

bun_main() {
  case ${1:-} in
    --check) shift; bun_check "$@"; return ;;
    run) ;;
    *) bun_usage ;;
  esac
  bun_build
  (ulimit -v 4194304; exec "$(bun_exe)" "$@")
}
