// =====================================================================
// npm run test:units — the small pieces of logic that broke this week,
// checked on their own, offline: formulas (no eval, under the content
// security policy), field limits, dd/MM/yyyy entry and display, and the
// spreadsheet-formula guard on CSV exports.
// =====================================================================

import { createServer } from 'vite';

const NL = '\n';
let passed = 0;
const failures = [];
function check(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { passed++; console.log(`  pass: ${label}`); }
  else { failures.push(label); console.log(`  FAIL: ${label} — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); }
}

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
const { evaluateFormula } = await vite.ssrLoadModule('/src/lib/formula.ts');
const { validateField } = await vite.ssrLoadModule('/src/lib/validateField.ts');
const { parseDate, isoToDmy, withSlashes } = await vite.ssrLoadModule('/src/components/DateInput.tsx');
const { fmtDate } = await vite.ssrLoadModule('/src/lib/dates.ts');
const { escapeCsvCell } = await vite.ssrLoadModule('/src/lib/csv.ts');
const { readCampaignMail, readPeriod, readAmount, readDate } = await vite.ssrLoadModule('/src/lib/campaign-mail.ts');

// ---------------------------------------------------------------- formulas
console.log(NL + 'formulas');
const F = [
  { id: 'u', label: 'Units', kind: 'number' },
  { id: 'c', label: 'Unit cost', kind: 'money' },
  { id: 't', label: 'Line total', kind: 'calculation', formula: '{Units} * {Unit cost}' },
  { id: 'v', label: 'With VAT', kind: 'calculation', formula: 'ROUND({Line total} * 1.15)' },
  { id: 'x', label: 'Loop', kind: 'calculation', formula: '{Loop} + 1' },
];
const V = { u: '2', c: '30,000' };
check('a product of two answers (30,000 read as a number)', evaluateFormula('{Units} * {Unit cost}', F, V), 60000);
check('a calculation built on another calculation', evaluateFormula(F[3].formula, F, V, 'v'), 69000);
check('precedence: 2 + 3 * 4', evaluateFormula('2 + 3 * 4', F, {}), 14);
check('brackets: (2 + 3) * 4', evaluateFormula('(2 + 3) * 4', F, {}), 20);
check('MAX and MIN', evaluateFormula('MAX(1, 7, 3) - MIN(4, 2)', F, {}), 5);
check('a system figure ({ALLOWANCE})', evaluateFormula('{ALLOWANCE} / 2', F, {}), 10000);
check('a formula naming itself is 0, not a hang', evaluateFormula('{Loop} + 1', F, {}, 'x'), 1);
check('code is not run: alert(1)', evaluateFormula('alert(1)', F, {}), null);
check('code is not run: constructor tricks', evaluateFormula('[].constructor.constructor("return 1")()', F, {}), null);
check('dividing by zero is no answer', evaluateFormula('1 / 0', F, {}) === null || !Number.isFinite(evaluateFormula('1 / 0', F, {})), true);

// ---------------------------------------------------------------- field limits
console.log(NL + 'field limits');
const units = { label: 'Units', kind: 'number', required: true, validation: { min: 1, max: 10 } };
check('12 where at most 10 is allowed', validateField(units, '12'), 'Units must be at most 10');
check('0 where at least 1 is needed', validateField(units, '0'), 'Units must be at least 1');
check('5 is fine', validateField(units, '5'), null);
check('empty and required', validateField(units, ''), 'Units is required');
check('a word in a number field', validateField(units, 'ten'), 'Units must be a number');
const name = { label: 'Name', kind: 'text', required: false, validation: { minLength: 3, maxLength: 5 } };
check('too short', validateField(name, 'ab'), 'Name must be at least 3 characters');
check('too long', validateField(name, 'abcdef'), 'Name must be at most 5 characters');
check('not required and empty: no limits apply', validateField(name, ''), null);
check('a required checkbox left unticked is missing',
  validateField({ label: 'I confirm', kind: 'checkbox', required: true }, false), 'I confirm is required');

// ---------------------------------------------------------------- dates, dd/MM/yyyy
console.log(NL + 'dates');
check('typing 02112026 reads 02/11/2026', withSlashes('02112026'), '02/11/2026');
check('typing 0211 reads 02/11', withSlashes('0211'), '02/11');
check('slashes typed by hand are kept', withSlashes('2/11/2026'), '2/11/2026');
check('dd/MM/yyyy to ISO', parseDate('02/11/2026'), '2026-11-02');
check('a pasted ISO date is understood', parseDate('2026-11-02'), '2026-11-02');
check('31/02 is not a date', parseDate('31/02/2026'), null);
check('ISO to dd/MM/yyyy', isoToDmy('2026-12-15'), '15/12/2026');
check('display is dd/MM/yyyy', fmtDate('2026-12-15'), '15/12/2026');

// ---------------------------------------------------------------- CSV
console.log(NL + 'CSV');
check('a cell that would be a spreadsheet formula stays text', escapeCsvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
check('...and one starting with @', escapeCsvCell('@SUM(A1)'), "'@SUM(A1)");
check('a negative number is left alone', escapeCsvCell(-5), '-5');
check('commas are quoted', escapeCsvCell('a,b'), '"a,b"');

// ---------------------------------------------------------------- partner campaign mail
console.log(NL + 'partner campaign mail');
const GP = `Dear bKash Telecom Partnerships team,

Grameenphone would like to run a joint cashback campaign with bKash for December.

Campaign:        GP x bKash Winter Data Cashback
Period:          1 December 2026 to 31 December 2026
Offer:           10% instant cashback when a GP customer buys any data pack of BDT 199 or above using bKash
Cap:             BDT 50 per customer per month, once per customer
Channels:        bKash app (Mobile Recharge > GP Data Packs) and *247#
Target:          250,000 unique customers; about 400,000 transactions
Estimated value: BDT 1.2 crore in recharge volume
Cost sharing:    50:50 between Grameenphone and bKash, capped at BDT 12,50,000 each
Communication:   GP will run SMS and push to its base; bKash to run in-app banner and push

Best regards,
Tahmid Rahman`;
const got = readCampaignMail('Campaign request: GP x bKash Winter Data Cashback (December 2026)', GP);
check('the campaign is named as labelled', got['Campaign name'], 'GP x bKash Winter Data Cashback');
check('the period becomes a start and an end date', [got['Start date'], got['End date']], ['2026-12-01', '2026-12-31']);
check('the offer, cap and channels are kept as written', [got['Offer']?.slice(0, 22), got['Cap per customer']?.slice(0, 6), got['Channels']?.slice(0, 9)], ['10% instant cashback w', 'BDT 50', 'bKash app']);
check('the target splits into customers and transactions', [got['Target customers'], got['Target transactions']], ['250000', '400000']);
check('1.2 crore is 12,000,000', got['Estimated volume'], '12000000');
check("bKash's cost is the cap on its share: 12,50,000", got['Total cost'], '1250000');
check('the communication plan is kept', got['Communication']?.startsWith('GP will run SMS'), true);
check('a name from the subject when none is labelled', readCampaignMail('Campaign request: Robi Eid Bonanza', 'Offer: free 1GB')['Campaign name'], 'Robi Eid Bonanza');
check('a period written 1-31 Dec 2026', readPeriod('1-31 Dec 2026'), { start: '2026-12-01', end: '2026-12-31' });
check('a period written dd/mm/yyyy – dd/mm/yyyy', readPeriod('01/01/2027 – 15/02/2027'), { start: '2027-01-01', end: '2027-02-15' });
check('a period whose start leaves out the year', readPeriod('15 January to 28 February 2027'), { start: '2027-01-15', end: '2027-02-28' });
check('15 lakh is 1,500,000', readAmount('Tk 15 lakh'), 1500000);
check('a date written December 5th, 2026', readDate('December 5th, 2026'), '2026-12-05');
check('a labelled bKash cost wins over nothing', readCampaignMail('x', 'bKash cost: BDT 8,00,000')['Total cost'], '800000');
check('mail with no labelled lines gives only a name', Object.keys(readCampaignMail('Hello', 'Please call me about a campaign.')), ['Campaign name']);
// A running campaign asking for more (db/017): money under its own label, not the campaign's budget.
const topup = readCampaignMail('Budget top-up: GP x bKash Winter Data Cashback', 'Additional budget: BDT 5 lakh' + NL + 'Extend to: 15 January 2027');
check('a top-up mail gives the additional budget, not the total cost', [topup['Additional budget'], topup['Total cost']], ['500000', undefined]);
check('...the new end date', topup['New end date'], '2027-01-15');
check('...and the campaign named in its subject', topup['Campaign name'], 'GP x bKash Winter Data Cashback');
check('a subject that only starts like a prefix keeps its name', readCampaignMail('Requesting partners', 'Offer: x')['Campaign name'], 'Requesting partners');

await vite.close();
if (failures.length) { console.log(`${NL}${failures.length} UNIT CHECK(S) FAILED`); process.exit(1); }
console.log(`${NL}ALL UNIT CHECKS PASSED (${passed})`);
