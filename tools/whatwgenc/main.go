// Command whatwgenc writes the WHATWG Encoding Standard's labels and the indexes its decoders read as one compact text file,
// go/arbace/js/whatwg/encoding-indexes.txt (doc/js/SPEC.md, JS11.4's encoding bucket), from the files of
// github.com/whatwg/encoding at the commit tools/js/whatwg-encoding.sha256 pins: encodings.json and the index-*.txt files
// the decoders use. bin/jsi encoding gen runs it; bin/jsi encoding check runs it again and compares byte for byte.
//
//	whatwgenc SRC COMMIT OUT [CONTROL]
//
// SRC holds the pinned files; COMMIT names the commit in the header; CONTROL (a negative control's) changes the first entry
// of index jis0208 before the output is written.
//
// The output: '#' lines (the provenance), then
//
//	label NAME LABEL...          an encoding's name as encodings.json spells it, then its labels
//	index NAME COUNT             an index (NAME as its file's, index-NAME.txt), COUNT pointers from 0, then its entries,
//	                             32 to a line: "." an unmapped pointer, else the code point minus the previous mapped
//	                             code point of the index (the first's minus 0), in decimal
//	ranges NAME COUNT            index gb18030 ranges: COUNT lines "POINTER CODEPOINT", in decimal
package main

import (
	"bufio"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

type group struct {
	Encodings []struct {
		Labels []string `json:"labels"`
		Name   string   `json:"name"`
	} `json:"encodings"`
	Heading string `json:"heading"`
}

// the multi-byte indexes the decoders read (iso-2022-jp-katakana is the ISO-2022-JP encoder's alone)
var multi = []string{"big5", "euc-kr", "gb18030", "jis0208", "jis0212"}

func die(f string, a ...any) {
	fmt.Fprintf(os.Stderr, "whatwgenc: "+f+"\n", a...)
	os.Exit(1)
}

func sum(path string) string {
	b, err := os.ReadFile(path)
	if err != nil {
		die("%v", err)
	}
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}

// entries reads an index file's "POINTER<TAB>0xCODEPOINT..." lines
func entries(path string) [][2]int {
	f, err := os.Open(path)
	if err != nil {
		die("%v", err)
	}
	defer f.Close()
	var out [][2]int
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		l := sc.Text()
		if strings.HasPrefix(l, "#") || strings.TrimSpace(l) == "" {
			continue
		}
		fs := strings.Fields(l)
		if len(fs) < 2 {
			die("%s: %q", path, l)
		}
		p, err1 := strconv.Atoi(fs[0])
		c, err2 := strconv.ParseInt(strings.TrimPrefix(fs[1], "0x"), 16, 32)
		if err1 != nil || err2 != nil || !strings.HasPrefix(fs[1], "0x") {
			die("%s: %q", path, l)
		}
		out = append(out, [2]int{p, int(c)})
	}
	if err := sc.Err(); err != nil {
		die("%v", err)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i][0] < out[j][0] })
	return out
}

func main() {
	if len(os.Args) != 4 && len(os.Args) != 5 {
		die("usage: whatwgenc SRC COMMIT OUT [CONTROL]")
	}
	src, commit, outPath := os.Args[1], os.Args[2], os.Args[3]
	control := len(os.Args) == 5
	var groups []group
	jb, err := os.ReadFile(filepath.Join(src, "encodings.json"))
	if err != nil {
		die("%v", err)
	}
	if err := json.Unmarshal(jb, &groups); err != nil {
		die("encodings.json: %v", err)
	}
	var w strings.Builder
	w.WriteString("# The WHATWG Encoding Standard's labels and the indexes its decoders read (JS11.4's encoding bucket), written by\n")
	w.WriteString("# `bin/jsi encoding gen` (tools/whatwgenc) from github.com/whatwg/encoding at " + commit + ",\n")
	w.WriteString("# the files tools/js/whatwg-encoding.sha256 pins. The Encoding Standard: Copyright © WHATWG (Apple, Google, Mozilla,\n")
	w.WriteString("# Microsoft), licensed under CC BY 4.0 (LICENSE.md). Read by go/arbace/js/whatwg/encoding.go; the format is tools/whatwgenc's.\n")
	var files []string
	files = append(files, "encodings.json")
	var single []string
	for _, g := range groups {
		for _, e := range g.Encodings {
			fmt.Fprintf(&w, "label %s %s\n", e.Name, strings.Join(e.Labels, " "))
			if g.Heading == "Legacy single-byte encodings" {
				single = append(single, strings.ToLower(e.Name))
			}
		}
	}
	var idx []string
	for _, s := range single {
		if s == "iso-8859-8-i" { // decodes with index ISO-8859-8
			continue
		}
		idx = append(idx, s)
	}
	idx = append(idx, multi...)
	for _, name := range idx {
		path := filepath.Join(src, "index-"+name+".txt")
		files = append(files, filepath.Base(path))
		es := entries(path)
		if control && name == "jis0208" && len(es) > 0 {
			es[0][1]++
		}
		n := 0
		if len(es) > 0 {
			n = es[len(es)-1][0] + 1
		}
		if contains(single, name) {
			n = 128
		}
		fmt.Fprintf(&w, "index %s %d\n", name, n)
		toks := make([]string, n)
		for i := range toks {
			toks[i] = "."
		}
		last := 0
		for _, e := range es {
			if e[0] < 0 || e[0] >= n || toks[e[0]] != "." {
				die("%s: pointer %d", path, e[0])
			}
			toks[e[0]] = strconv.Itoa(e[1] - last)
			last = e[1]
		}
		for i := 0; i < n; i += 32 {
			j := min(i+32, n)
			w.WriteString(strings.Join(toks[i:j], " "))
			w.WriteByte('\n')
		}
	}
	rp := filepath.Join(src, "index-gb18030-ranges.txt")
	files = append(files, filepath.Base(rp))
	rs := entries(rp)
	fmt.Fprintf(&w, "ranges gb18030-ranges %d\n", len(rs))
	for _, r := range rs {
		fmt.Fprintf(&w, "%d %d\n", r[0], r[1])
	}
	var head strings.Builder
	for _, f := range files {
		fmt.Fprintf(&head, "#   %s sha256 %s\n", f, sum(filepath.Join(src, f)))
	}
	text := w.String()
	cut := strings.Index(text, "label ")
	text = text[:cut] + head.String() + text[cut:]
	if err := os.WriteFile(outPath, []byte(text), 0o644); err != nil {
		die("%v", err)
	}
}

func contains(xs []string, x string) bool {
	for _, y := range xs {
		if y == x {
			return true
		}
	}
	return false
}
