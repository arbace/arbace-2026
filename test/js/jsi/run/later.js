// §11.4.4: a construct of a later milestone aborts the run when reached, never when it is only declared: the function with
// BigInt arithmetic is made, its call aborts with JS5's reason (generators run since JS5.1, async functions since JS5.2a,
// async generators since JS5.2b; BigInt's arithmetic is a later slice's).
function big() { return 1n + 2n; }
print(typeof big);
big();
print('not reached');
