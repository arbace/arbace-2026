// §11.4.4, §11.7.3: a construct of a later milestone is noted when reached, never when it is only declared: the function that
// reads the one standard global rt has not built (Intl, ECMA-402's, JS6.5's question) is made, its call throws the ReferenceError
// of an unresolved name and the run is noted with that slice (generators run since JS5.1, async functions since JS5.2a, async
// generators since JS5.2b, BigInt's arithmetic since JS5.5, RegExp's matcher since JS6.1, the property escapes since JS6.3a and
// JS6.3b, Date since JS6.4).
function m() { return Intl.DateTimeFormat; }
print(typeof m);
m();
print('not reached');
