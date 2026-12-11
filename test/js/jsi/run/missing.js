// §11.7.3: a standard built-in not built yet is noted with its slice when a run reaches it (SharedArrayBuffer is JS5.6b's).
var o = { a: 1 };
try { new SharedArrayBuffer(1); } catch (e) { print(e.constructor === ReferenceError); }
