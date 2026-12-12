# bin/jsi bun (doc/js/SPEC.md §17.2's JS10.1, queue 663): JavaScript and TypeScript run as Bun runs them, on jsi's Bun host
# (go/arbace/js/bun: Bun's resolution, CommonJS and ES modules, TypeScript stripped as it loads, JSON, TOML and text
# imports, the builtins' registry, files only through mounts) by the Bun driver (go/arbace/jsi/bun): a build of its own,
# keyed by its forms and js's, so that jsi's own build (bin/jsi build) never compiles the Bun host; and the check of the Bun
# samples. Sourced by bin/jsi with its root and the verb's arguments; corpora.bash and tools.bash sourced first.
#
#   bun run [--mount GUEST=HOST[:ro]|GUEST=:tmp]... [--cwd GUEST] [--conditions NAME]... [--layer DIR] FILE [ARG...]
#                                    one run of the driver (its usage: go/arbace/jsi/bun's header); without --mount FILE's
#                                    directory is mounted at /app
#   bun --check [--record] [--work DIR]
#                                    the Bun samples: test/js/bun-apps/NAME (rows app/NAME) and jsi's own Bun cases
#                                    test/js/own/bun-NAME (rows own/bun-NAME), each run from its directory with its args file
#                                    and judged by its own statement (want.out byte for byte, want.status, default 0, want.err's
#                                    first line, else an empty standard error); the controls test/js/controls-bun.txt's; against
#                                    test/js/bun-results.edn, classes test/js/divergences-bun.edn (arbace.js.bun)
#                                    JS10.4: also Node's modules' samples, test/js/bun-node/NAME (rows node/NAME), and the
#                                    controls' modes replace FILE FROM TO (a copy of the sample) and layer-replace FILE FROM TO
#                                    (a copy of js/bun, the Node layer, run by --layer); %20 a space in FROM and TO
#
# The work (default .tmp/jsi/bun/check): runs/ID (out, err, status), rows.tsv, controls.tsv, results.edn. The build:
# .tmp/jsi/bun/{print,print-root,bun,key}. Memory: the print about 1 GB, go build about 1 GB, one at a time; a run under
# ulimit -v 4 GiB.

bun_dir=$root/.tmp/jsi/bun

bun_exe() { echo "${JSI_BUN_EXE:-$bun_dir/bun}"; }

bun_usage() { sed -n '7,19p' "$root/bin/lib/jsi/bun.bash" | sed 's/^# \{0,1\}//' >&2; exit 2; }

# bun_key: the SHA-256 of the driver's forms, js's (the Bun host among them, the page world's WebAssembly API not) and Go's
# VERSION; and js/bun, the Node layer's TypeScript the driver embeds (JS10.4)
bun_key() {
  local goroot; goroot=$(jscorp_goroot)
  { (cd "$root" && find go/arbace/js.ae go/arbace/js go/arbace/jsi/bun.ae go/arbace/jsi/bun js/bun -type f \
       -not -path "go/arbace/js/page/wasm*" | LC_ALL=C sort | xargs sha256sum)
    head -1 "$goroot/VERSION"; } | sha256sum | cut -c1-64
}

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
  ARBACE_PRINT_GOMEMLIMIT=${ARBACE_PRINT_GOMEMLIMIT:-1500MiB} "$root/bin/build-go" --print-only --module arbace --work "$out" "$src" >&2
  # the Node layer (JS10.4): js/bun embedded as the package arbace/js/bunts, made here (not forms: go:embed's files)
  mkdir -p "$out/mod/js/bunts" && cp -r "$root/js/bun" "$out/mod/js/bunts/src"
  printf '%s\n' "// Package bunts is the Node layer's TypeScript (js/bun), embedded: made by bin/lib/jsi/bun.bash." "package bunts" "" \
    "import (" "  \"embed\"" "  \"io/fs\"" ")" "" "//go:embed src" "var src embed.FS" "" \
    "// Sources is js/bun's tree." "func Sources() fs.FS { s, _ := fs.Sub(src, \"src\"); return s }" > "$out/mod/js/bunts/bunts.go"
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

# bun_subject ID: a row's directory
bun_subject() {
  case $1 in
    app/*) echo "$root/test/js/bun-apps/${1#app/}" ;;
    own/*) echo "$root/test/js/own/${1#own/}" ;;
    node/*) echo "$root/test/js/bun-node/${1#node/}" ;;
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
  for d in "$root"/test/js/bun-node/*/; do
    n=$(basename "$d"); bun_row "node/$n" "${d%/}" >> "$work/rows.tsv"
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
      replace|layer-replace)
        cp=$work/copies/$(echo "$cid" | tr '/' '_'); rm -rf "$cp"; mkdir -p "$(dirname "$cp")"
        if [ "$mode" = replace ]; then cp -r "$sd" "$cp"; else cp -r "$root/js/bun" "$cp"; fi
        [ -f "$cp/$a" ] || { printf '%s\tBROKEN\tno file %s\n' "$cid" "$a" >> "$work/controls.tsv"; continue; }
        F=${b//%20/ } T=${c//%20/ } perl -0pi -e 's/\Q$ENV{F}\E/$ENV{T}/ or die "no match\n"' "$cp/$a" \
          || { printf '%s\tBROKEN\t%s not found in %s\n' "$cid" "$b" "$a" >> "$work/controls.tsv"; continue; }
        if [ "$mode" = replace ]; then v=$(bun_row "$cid" "$cp" "$sd"); else v=$(bun_row "$cid" "$sd" "$sd" --layer "$cp"); fi ;;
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
