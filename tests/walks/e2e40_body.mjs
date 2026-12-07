// ================================================================ rate limiting (src/server/rate-limit.ts)
// Run with RATE_SIGNIN=4 and RATE_API=5 (tests/walks/run.cjs): sign-in and the
// open API turn a flood away with "too many" (a 429 with Retry-After for the API).

// Sign-in: the harness's own sign-in was one; three wrong passwords make four; the fifth is refused.
await ctx.clearCookies();
await page.goto(BASE + '/login'); await settle(2000);
let msg = '';
for (let i = 0; i < 4; i++) {
  await page.locator('input[autocomplete="username"]').fill(USER);
  await page.locator('input[autocomplete="current-password"]').fill('not-the-password-' + i);
  await page.locator('input[autocomplete="current-password"]').press('Enter');
  await settle(1500);
  msg = await text();
}
ok('sign-in: past the limit, attempts are refused as too many', /Too many sign-in attempts/.test(msg), msg.replace(/\s+/g, ' ').slice(0, 300));

// The open API: five calls answered (unauthorised here), the sixth refused with 429 and Retry-After.
const codes = [];
let retry = null;
for (let i = 0; i < 6; i++) {
  const r = await server.fetch(new Request(BASE + '/api/v1/requests', { headers: { authorization: 'Bearer ams_test_flood' } }));
  codes.push(r.status);
  if (r.status === 429) retry = r.headers.get('retry-after');
}
ok('API: the sixth call in a minute gets 429 with Retry-After', codes.slice(0, 5).every((c) => c !== 429) && codes[5] === 429 && Number(retry) > 0, JSON.stringify({ codes, retry }));

await browser.close(); await local.stop();
console.log(failures ? `\n${failures} FAILED` : '\nALL RATE LIMIT CHECKS PASSED');
process.exit(failures ? 1 : 0);
