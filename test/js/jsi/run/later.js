// §11.4.4: a construct of a later milestone aborts the run when reached, never when it is only declared: the function that
// runs RegExp's matcher is made, its call aborts with JS6's reason (generators run since JS5.1, async functions since JS5.2a,
// async generators since JS5.2b, BigInt's arithmetic since JS5.5; RegExp's matcher is JS6's).
function m() { return /a/.exec('a'); }
print(typeof m);
m();
print('not reached');
