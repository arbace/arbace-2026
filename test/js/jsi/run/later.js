// §11.4.4: a construct of a later milestone aborts the run when reached, never when it is only declared: the function that
// runs a Unicode property escape whose data waits for the UCD 17.0.0 fetch is made, its call aborts with JS6.3b's reason
// (generators run since JS5.1, async functions since JS5.2a, async generators since JS5.2b, BigInt's arithmetic since JS5.5,
// RegExp's matcher since JS6.1, the property escapes from the UCD files at hand since JS6.3a; Script_Extensions is JS6.3b's).
function m() { return /\p{scx=Latn}/u.exec('a'); }
print(typeof m);
m();
print('not reached');
