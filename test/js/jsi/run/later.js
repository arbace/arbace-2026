// §11.4.4: a construct of a later milestone aborts the run when reached, never when it is only declared: the async function
// is made, its call aborts with JS5's reason (generators run since JS5.1; async functions are JS5.2's).
async function af() { await 1; }
print(typeof af);
af();
print('not reached');
