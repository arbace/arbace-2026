// §11.7.3: a standard built-in not built yet is noted with its slice when a run reaches it (DisposableStack is JS5's).
var o = { a: 1 };
try { new DisposableStack(); } catch (e) { print(e.constructor === ReferenceError); }
