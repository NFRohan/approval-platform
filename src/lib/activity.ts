// When the person last did something here, and the idle limit, kept by the
// IdleWatcher. A refused session after that long without use was the idle
// limit, and the sign-in page should say so (see sessionEnded in db.ts).
export const activity = { last: Date.now(), limitMs: 300_000 };

/** Has the person been away for about the idle limit? A few seconds' grace: the server's clock starts at the request, ours once the page is up. */
export const looksIdle = () => Date.now() - activity.last >= activity.limitMs - 15_000;
