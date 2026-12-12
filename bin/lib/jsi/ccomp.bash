#!/bin/bash
# The Bun host's C libraries (JS11.4 round 2; doc/js/SPEC.md §17.4): node:zlib's brotli (google/brotli 1.1.0) and zstd (facebook/zstd 1.5.7)
# are the libraries themselves, built by ci's builder into node programs and run through arbace/clib by the glue go/arbace/js/bun/ccomp, as
# bun:sqlite runs SQLite. zstd's node program is pyi's (go/arbace/clib/zstd, tools/pyi/clib/zstd: bin/pyi-clib); brotli's is made here,
# its package in the crop's own paths (go/arbace/js/bun/brotli: no file under go/arbace/clib/, goi's table unchanged, gate_key unmoved):
#
#   bin/lib/jsi/ccomp.bash key brotli     the build's key: bin/pyi-clib's key (the tarball's pin, lib.conf, the glue, repr/c, ci's builder, musl)
#                                         with this script and its Python
#   bin/lib/jsi/ccomp.bash build brotli   the tarball fetched (bin/pyi-clib fetch brotli: the one network step, the main checkout's
#                                         .tmp/cache/clib, checked by lib.conf's SHA-256), the library built by ci's builder (the node program
#                                         .tmp/jsi-ccomp/brotli/brotli.nodes, kept by the key: about 30 minutes, 4.5 GiB, interpreted), its constant
#                                         initializers made data (ccomp-nodes.py data: 140 MB of stores to 8 MB), written as Go and read into
#                                         the forms go/arbace/js/bun/brotli.ae and brotli/nodes.ae (repr/go's native reader)
#   bin/lib/jsi/ccomp.bash verify brotli built afresh into .tmp/jsi-ccomp/brotli/verify and compared with the committed forms
# Out of every key: bin/lib/jsi/ is the crop's script library.
set -euo pipefail
root=$(cd "$(dirname "$0")/../../.." && pwd)
. "$root/bin/lib/tmpdir.bash"
. "$root/bin/lib/tools.bash"
die() { echo "ccomp: $*" >&2; exit 1; }
cmd=${1:-}; lib=${2:-}
[ -n "$cmd" ] && [ -n "$lib" ] || { sed -n '2,/^set -/p' "$0" | sed '$d; s/^# \{0,1\}//' >&2; exit 2; }
dir=$root/tools/pyi/clib/$lib
[ -f "$dir/lib.conf" ] || die "no library $lib (tools/pyi/clib/$lib/lib.conf)"
url= sha256= top= cflags= sources= glue= includes=
. "$dir/lib.conf"
work=$root/.tmp/jsi-ccomp/$lib
here=$root/bin/lib/jsi

key() {
  { "$root/bin/pyi-clib" key "$lib"; sha256sum "$here/ccomp.bash" "$here/ccomp-nodes.py" | cut -c1-64; } | sha256sum | cut -c1-64
}

# nodes_into OUT: the node program (OUT/LIB.nodes), kept by its key
nodes_into() {
  local out=$1 k tb src rdir rsrc f files=() incs=()
  k=$(key)
  if [ -f "$out/$lib.nodes" ] && [ "$(cat "$out/nodes.key" 2>/dev/null)" = "$k" ]; then return 0; fi
  "$root/bin/pyi-clib" fetch "$lib" > "$out.fetch" || die "fetch"
  tb=$(cat "$out.fetch"); rm -f "$out.fetch"
  . "$root/bin/lib/crops/musl-hold.bash"; ci_musl_hold >/dev/null
  rm -rf "$out/src"; mkdir -p "$out/src"
  tar -xf "$tb" -C "$out/src"
  src=$out/src/$top
  rdir=${dir#"$root"/}; rsrc=${src#"$root"/}
  for f in $glue; do files+=("$rdir/$f"); done
  for f in $sources; do files+=("$rsrc/$f"); done
  incs=(-I"$rdir" -I"$rsrc")
  for f in $includes; do incs+=(-I"$rsrc/$f"); done
  (cd "$root" && ARBACE_PATH_FIRST=1 ARBACE_NO_AOT=1 ARBACE_NO_IMAGE=1 \
    "$root/bin/ci" nodes $cflags "${incs[@]}" -o "$out/$lib.nodes" "${files[@]}") > "$out/nodes.log" 2>&1 \
    || { grep -v '^Reflection\|^Auto-boxing\|recur arg' "$out/nodes.log" >&2; die "ci's builder refused $lib"; }
  rm -rf "$out/src"
  echo "$k" > "$out/nodes.key"
}

# forms_into OUT: the package's forms (OUT/forms/go/arbace/js/bun/LIB{.ae,/nodes.ae})
forms_into() {
  local out=$1 k
  k=$(key)
  nodes_into "$out"
  python3 -I -S -B "$here/ccomp-nodes.py" data "$out/$lib.nodes" "$out/$lib.data.nodes"
  rm -rf "$out/go" "$out/forms"; mkdir -p "$out/go/js/bun/$lib"
  printf 'module arbace\n\ngo 1.27\n' > "$out/go/go.mod"
  python3 -I -S -B "$here/ccomp-nodes.py" go "$out/$lib.data.nodes" "$out/go/js/bun/$lib/nodes.go" "$lib" "$k" "$sha256" "$url"
  (cd "$out/go" && "$root/bin/repr-go" read --goos linux --goarch amd64 --out "$out/forms" "./js/bun/$lib") > "$out/read.log" 2>&1 \
    || { cat "$out/read.log" >&2; die "the node program's Go does not read"; }
}

case $cmd in
  key) key ;;
  build)
    forms_into "$work/build"
    rm -rf "$root/go/arbace/js/bun/$lib" "$root/go/arbace/js/bun/$lib.ae"
    cp -r "$work/build/forms/go/arbace/js/bun/$lib" "$work/build/forms/go/arbace/js/bun/$lib.ae" "$root/go/arbace/js/bun/"
    echo "go/arbace/js/bun/$lib built (key $(key))" ;;
  verify)
    forms_into "$work/verify"
    if diff -r "$root/go/arbace/js/bun/$lib" "$work/verify/forms/go/arbace/js/bun/$lib" >/dev/null \
       && cmp -s "$root/go/arbace/js/bun/$lib.ae" "$work/verify/forms/go/arbace/js/bun/$lib.ae"; then
      echo "ccomp: go/arbace/js/bun/$lib is the build's, byte for byte"
    else
      echo "ccomp: go/arbace/js/bun/$lib DIFFERS from the build"; exit 1
    fi ;;
  *) sed -n '2,/^set -/p' "$0" | sed '$d; s/^# \{0,1\}//' >&2; exit 2 ;;
esac
