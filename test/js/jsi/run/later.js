// §11.4.4: a construct of a later milestone aborts the run when reached, never when it is only declared: the function that
// runs a Unicode property escape is made, its call aborts with JS6.3's reason (generators run since JS5.1, async functions
// since JS5.2a, async generators since JS5.2b, BigInt's arithmetic since JS5.5, RegExp's matcher since JS6.1; the property
// escapes' tables are JS6.3's).
function m() { return /\p{L}/u.exec('a'); }
print(typeof m);
m();
print('not reached');
