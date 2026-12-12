// Arbace's own case of the WHATWG classes (doc/js/SPEC.md §17.2's JS10.6): each check prints "ok NAME" when the value is the
// standard's, else "FAIL NAME: got ... want ..."; want.out is every line ok.
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  console.log(g === w ? "ok " + name : "FAIL " + name + ": got " + g + " want " + w);
};
const throws = (name, f, want) => {
  try { f(); console.log("FAIL " + name + ": no exception"); } catch (e) { eq(name, e.name, want); }
};
const rejects = async (name, p, want) => {
  try { await p; console.log("FAIL " + name + ": no rejection"); } catch (e) { eq(name, e.name, want); }
};

// Fetch: Headers (names case-insensitive, values normalized, combined and sorted in iteration, set-cookie apart, the
// guards, invalid names and values)
const h = new Headers({ "Content-Type": "text/plain", "X-B": " 1 " });
h.append("x-b", "2");
h.append("Set-Cookie", "a=1");
h.append("set-cookie", "b=2");
h.append("X-A", "z");
eq("iteration sorted and combined", [...h], [["content-type", "text/plain"], ["set-cookie", "a=1"], ["set-cookie", "b=2"], ["x-a", "z"], ["x-b", "1, 2"]]);
eq("get", [h.get("X-B"), h.get("missing"), h.get("set-cookie")], ["1, 2", null, "a=1, b=2"]);
eq("getSetCookie", h.getSetCookie(), ["a=1", "b=2"]);
h.set("X-B", "3");
h.delete("content-type");
eq("set and delete", [h.get("x-b"), h.has("Content-Type")], ["3", false]);
eq("keys and values", [[...h.keys()], [...h.values()]], [["set-cookie", "set-cookie", "x-a", "x-b"], ["a=1", "b=2", "z", "3"]]);
const fe = [];
h.forEach((v, k, self) => fe.push(k + "=" + v + (self === h)));
eq("forEach", fe, ["set-cookie=a=1true", "set-cookie=b=2true", "x-a=ztrue", "x-b=3true"]);
eq("from pairs and Headers", [[...new Headers([["a", "1"], ["a", "2"]])], [...new Headers(new Headers({ q: "r" }))]], [[["a", "1, 2"]], [["q", "r"]]]);
throws("invalid name", () => new Headers({ "a b": "1" }), "TypeError");
throws("invalid value", () => h.set("x", "a\nb"), "TypeError");
throws("non-latin1 value", () => h.set("x", "€"), "TypeError");
throws("pair of three", () => new Headers([["a", "b", "c"]]), "TypeError");
throws("immutable", () => Response.error().headers.set("a", "b"), "TypeError");
throws("immutable redirect", () => Response.redirect("http://h/").headers.append("a", "b"), "TypeError");
const it = h.entries();
h.set("aaa", "first");
eq("iterator sees the live list", it.next().value, ["aaa", "first"]);
eq("toStringTag", Object.prototype.toString.call(h), "[object Headers]");
