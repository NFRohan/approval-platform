// ================================================================ the dashboard's figures open their lists
// Each of the four cards across the top is a link to the list it counts,
// already narrowed, and that list's count is the card's.
const WHO = 'EMP-0410';
const tile = async (l) => Number(await page.evaluate((l) => document.querySelector(`[data-mini="${l}"] [data-mini-value]`)?.textContent.trim(), l));
const chipCount = async (name) => Number(((await page.getByRole('button', { name: new RegExp(`^${name}\\s*\\d+$`) }).innerText().catch(() => '')).match(/(\d+)\s*$/) ?? [])[1] ?? NaN);
const toDash = async () => { await page.goto(`${BASE}/?as=${WHO}`); await settle(4000); };
const open = async (l) => { await page.locator(`a.dash-mini[data-mini="${l}"]`).click(); await settle(3500); };

await toDash();
ok('the four cards are links', (await page.locator('a.dash-mini').count()) === 4);

// Approved: the history, approvals only, the last 90 days.
const approved = await tile('Approved');
await open('Approved');
ok('Approved opens the history, approvals only, last 90 days',
  page.url().includes('/approvals/history') && /filter=approved/.test(page.url()) && /days=90/.test(page.url())
  && (await page.getByRole('button', { name: /^Approved\s*\d+$/ }).getAttribute('aria-pressed')) === 'true'
  && (await page.getByRole('button', { name: /last 90 days/i }).count()) === 1, page.url());
ok('...with as many as the card counts', (await chipCount('Approved')) === approved, `${await chipCount('Approved')} vs ${approved}`);

// Missed deadline: decisions made late in the window, plus steps still waiting past theirs.
await toDash();
const missed = await tile('Missed deadline');
await open('Missed deadline');
const lateDecided = (await chipCount('After deadline')) || 0;
const stillLate = Number(((await page.locator('[data-testid="overdue-now"]').innerText().catch(() => '0')).match(/^(\d+)/) ?? [])[1] ?? 0);
ok('Missed deadline opens the history at the late decisions', /filter=late/.test(page.url()) && (await page.getByRole('button', { name: /^After deadline/ }).getAttribute('aria-pressed').catch(() => null)) === 'true', page.url());
ok('...late decisions and those still waiting late add up to the card', lateDecided + stillLate === missed, `${lateDecided} + ${stillLate} vs ${missed}`);

// In progress: my submissions, the open ones.
await toDash();
const inProgress = await tile('In progress');
await open('In progress');
ok('In progress opens My Submissions, open ones only', page.url().includes('/submissions') && (await page.getByLabel('Status').inputValue()) === 'open', page.url());
const openNow = (await one(`select count(*)::int n from public.form_submissions where tenant_id = $1 and submitted_by = $2 and status in ('submitted','in_progress','on_hold') and archived_at is null`, [tenant, WHO])).n;
ok('...which the card counts', inProgress === openNow, `${inProgress} vs ${openNow}`);

// Coming your way: the Approvals page, at that list.
await toDash();
const coming = await tile('Coming your way');
await open('Coming your way');
ok('Coming your way opens Approvals at that list', page.url().includes('/approvals') && page.url().endsWith('#coming-your-way')
  && (coming === 0 || (await page.locator('#coming-your-way').count()) === 1), page.url());

// Reached from another page, the design's rules see the cards' styles as the
// browser writes them (6 Dec: the card links were drawn as grey buttons, and
// inner tiles): a card looks like the queue panel beside it.
await page.goto(`${BASE}/forms?as=${WHO}`); await settle(2500);
await page.locator('a[href="/"]:visible').first().click(); await settle(3500);
const looks = await page.evaluate(() => {
  const f = (el) => { if (!el) return null; const s = getComputedStyle(el); return [s.backgroundColor, s.borderTopColor, s.borderRadius].join(' | '); };
  return { card: f(document.querySelector('a.dash-mini > div')), queue: f([...document.querySelectorAll('h2')].find((h) => /Your queue/.test(h.textContent))?.closest('section')) };
});
ok('reached from another page, a card looks like the panels beside it', looks.card && looks.card === looks.queue && looks.card.startsWith('rgb(255, 255, 255)'), JSON.stringify(looks));

ok('no page errors', pageErrors.length === 0, pageErrors.slice(0, 3).join(' | '));
await browser.close(); await local.stop();
console.log(failures ? `\n${failures} FAILED` : '\nALL DASHBOARD LINK CHECKS PASSED');
process.exit(failures ? 1 : 0);
