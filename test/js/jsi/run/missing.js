// §11.7.3: a standard built-in not built yet is noted with its slice when a run reaches it (Intl is JS6's; DisposableStack, JS5's, until JS5.8).
var o = { a: 1 };
try { Intl.DateTimeFormat; } catch (e) { print(e.constructor === ReferenceError); }
