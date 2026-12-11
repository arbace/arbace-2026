// §11.7.3: a standard built-in not built yet is noted with its slice when a run reaches it (ArrayBuffer is JS5's).
var o = { a: 1 };
try { new ArrayBuffer(1); } catch (e) { print(e.constructor === ReferenceError); }
