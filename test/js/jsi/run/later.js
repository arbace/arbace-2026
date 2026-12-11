// §11.4.4: a construct of a later milestone aborts the run when reached, never when it is only declared: the async generator
// function is made, its call aborts with JS5's reason (generators run since JS5.1, async functions since JS5.2a; async
// generators are JS5.2b's).
async function* ag() { yield 1; }
print(typeof ag);
ag();
print('not reached');
