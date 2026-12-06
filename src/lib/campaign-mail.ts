// =====================================================================
// Reading a partner's campaign email.
//
// "MNO partner shares campaign request via email ... This ticket will
// include all the campaign info's shared by the MNO POC" (SOW v1.1,
// Commercial, chart 1). Partners write their requests as labelled lines:
//
//   Campaign:        GP x bKash Winter Data Cashback
//   Period:          1 December 2026 to 31 December 2026
//   Offer:           10% instant cashback on data packs of BDT 199 or above
//   Cap:             BDT 50 per customer per month
//   Target:          250,000 unique customers; about 400,000 transactions
//   Estimated value: BDT 1.2 crore in recharge volume
//   Cost sharing:    50:50, capped at BDT 12,50,000 each
//
// The ticket used to keep only the whole text, so whoever wrote the NFA
// typed it all again. This reads those lines into the form's own fields
// — dates as dates, BDT amounts as numbers (lakh and crore understood),
// counts as counts — under the names the MNO forms ask for, so they
// carry from the ticket into the NFA. Anything it cannot read stays in
// the full text, which is always kept.
// =====================================================================

export type CampaignFields = Partial<Record<
  | "Campaign name" | "Start date" | "End date" | "Offer" | "Cap per customer" | "Channels"
  | "Target customers" | "Target transactions" | "Estimated volume" | "Cost sharing" | "Total cost" | "Communication"
  // A running campaign asking for more: money, time, or both.
  | "Additional budget" | "New end date",
  string>>;

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const pad = (n: number) => String(n).padStart(2, "0");
function iso(y: number, m: number, d: number): string | null {
  if (!y || !m || !d || m > 12 || d > 31) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCMonth() === m - 1 ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/** One date, written any of the usual ways: 1 December 2026, Dec 1, 2026, 01/12/2026, 2026-12-01. */
export function readDate(s: string, fallbackYear?: number): string | null {
  const t = s.trim().replace(/(\d)(st|nd|rd|th)\b/gi, "$1").replace(/,/g, " ").replace(/\s+/g, " ");
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);           // dd/mm/yyyy, as written here
  if (m) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  m = t.match(/^(\d{1,2}) ([A-Za-z]{3,9})(?: (\d{4}))?/);           // 1 December 2026
  if (m) {
    const mon = MONTHS[m[2].slice(0, 4).toLowerCase()] ?? MONTHS[m[2].slice(0, 3).toLowerCase()];
    if (mon) return iso(m[3] ? +m[3] : fallbackYear ?? 0, mon, +m[1]);
  }
  m = t.match(/^([A-Za-z]{3,9}) (\d{1,2})(?: (\d{4}))?/);           // December 1 2026
  if (m) {
    const mon = MONTHS[m[1].slice(0, 4).toLowerCase()] ?? MONTHS[m[1].slice(0, 3).toLowerCase()];
    if (mon) return iso(m[3] ? +m[3] : fallbackYear ?? 0, mon, +m[2]);
  }
  return null;
}

/** "1 December 2026 to 31 December 2026", "1-31 Dec 2026", "01/12/2026 – 31/12/2026". */
export function readPeriod(s: string): { start: string | null; end: string | null } {
  const t = s.replace(/[–—]/g, "-").trim();
  // 1-31 December 2026
  const same = t.match(/^(\d{1,2})\s*-\s*(\d{1,2}) ([A-Za-z]{3,9}),? (\d{4})/);
  if (same) {
    return { start: readDate(`${same[1]} ${same[3]} ${same[4]}`), end: readDate(`${same[2]} ${same[3]} ${same[4]}`) };
  }
  const parts = t.split(/\s+(?:to|until|till|through)\s+|\s+-\s+/i);
  if (parts.length >= 2) {
    const end = readDate(parts[1]);
    const year = end ? +end.slice(0, 4) : undefined;
    return { start: readDate(parts[0], year), end };
  }
  return { start: readDate(t), end: null };
}

/** A BDT amount: "BDT 12,50,000", "Tk 1.2 crore", "15 lakh", "৳ 50,000". The first one in the text. */
export function readAmount(s: string): number | null {
  const m = s.replace(/৳/g, " BDT ").match(/(\d[\d,]*(?:\.\d+)?)\s*(crore|cr|lakh|lac|lakhs|k|thousand|million|mn|m)?\b/i);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  const unit = (m[2] ?? "").toLowerCase();
  const mult = unit.startsWith("cr") ? 1e7 : unit.startsWith("la") ? 1e5 : unit === "k" || unit === "thousand" ? 1e3
    : unit === "million" || unit === "mn" || unit === "m" ? 1e6 : 1;
  return Math.round(n * mult);
}

/** A count before a word: "250,000 unique customers", "2.5 lakh transactions". */
function countOf(s: string, word: RegExp): number | null {
  const m = s.match(new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*(crore|lakh|lac|k|million|m)?\\s*(?:unique\\s+|new\\s+|active\\s+)?${word.source}`, "i"));
  return m ? readAmount(`${m[1]} ${m[2] ?? ""}`) : null;
}

const norm = (label: string) => label.toLowerCase().replace(/[^a-z]/g, "");

/** Which field a label means. */
function fieldFor(label: string): keyof CampaignFields | "period" | "target" | null {
  const l = norm(label);
  // Before "budget" and "end date" below: more for a campaign that is running.
  if (/^(additionalbudget|extrabudget|morebudget|topup|topupamount|budgettopup|budgetincrease|increase|additionalamount|additionalcost)$/.test(l)) return "Additional budget";
  if (/^(newenddate|newend|extendto|extendtill|extenduntil|extendeduntil|extendedto|extension|extensionto|extendedenddate|revisedenddate)$/.test(l)) return "New end date";
  if (/^(campaign|campaignname|name|campaigntitle|title)$/.test(l)) return "Campaign name";
  if (/^(period|campaignperiod|duration|dates|validity|campaignduration|timeline)$/.test(l)) return "period";
  if (/^(start|startdate|golive|golivedate|launch|launchdate|from)$/.test(l)) return "Start date";
  if (/^(end|enddate|until|to|closing|closingdate)$/.test(l)) return "End date";
  if (/^(offer|mechanics|mechanic|benefit|proposal|offerdetails)$/.test(l)) return "Offer";
  if (/^(cap|capping|limit|cappercustomer|customercap|maxbenefit)$/.test(l)) return "Cap per customer";
  if (/^(channels|channel|platform|platforms)$/.test(l)) return "Channels";
  if (/^(target|targets|kpi|kpis|expectedreach)$/.test(l)) return "target";
  if (/^(targetcustomers|customers|beneficiaries|beneficiarycount|reach)$/.test(l)) return "Target customers";
  if (/^(targettransactions|transactions|transactioncount)$/.test(l)) return "Target transactions";
  if (/^(estimatedvalue|estimatedvolume|volume|value|transactionvolume|expectedvolume)$/.test(l)) return "Estimated volume";
  if (/^(costsharing|costshare|sharing|fundingsplit|split)$/.test(l)) return "Cost sharing";
  if (/^(bkashcost|bkashshare|cost|budget|totalcost|bkashbudget|bkashcontribution)$/.test(l)) return "Total cost";
  if (/^(communication|communications|comms|marketing|promotion)$/.test(l)) return "Communication";
  return null;
}

/** The labelled lines of a mail, a wrapped value joined to its line. */
function labelled(text: string): [string, string][] {
  const out: [string, string][] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const m = raw.match(/^\s*[-•*]?\s*([A-Za-z][A-Za-z '’/&()-]{1,40}?)\s*[:：]\s*(\S.*)$/);
    if (m && !/^(https?|mailto)$/i.test(m[1].trim())) { out.push([m[1].trim(), m[2].trim()]); continue; }
    // An indented line with no label of its own continues the one above.
    if (out.length && /^\s{2,}\S/.test(raw) && !/^\s*(regards|best|thanks)/i.test(raw)) out[out.length - 1][1] += " " + raw.trim();
    else if (!raw.trim()) continue;
  }
  return out;
}

/** What a partner's mail says about its campaign, under the MNO forms' field names. */
export function readCampaignMail(subject: string, text: string): CampaignFields {
  const f: CampaignFields = {};
  const set = (k: keyof CampaignFields, v: string | number | null | undefined) => {
    if (v === null || v === undefined || v === "" || f[k] !== undefined) return;
    f[k] = String(v);
  };
  for (const [label, value] of labelled(text)) {
    const k = fieldFor(label);
    if (!k) continue;
    if (k === "period") { const p = readPeriod(value); set("Start date", p.start); set("End date", p.end); }
    else if (k === "Start date" || k === "End date" || k === "New end date") set(k, readDate(value));
    else if (k === "Additional budget") set(k, readAmount(value));
    else if (k === "target") {
      set("Target customers", countOf(value, /(customers?|users?|subscribers?|beneficiar(?:y|ies))/));
      set("Target transactions", countOf(value, /(transactions?|txns?)/));
    }
    else if (k === "Target customers" || k === "Target transactions") set(k, readAmount(value));
    else if (k === "Estimated volume" || k === "Total cost") set(k, readAmount(value));
    else if (k === "Cost sharing") {
      set("Cost sharing", value);
      // "50:50 ... capped at BDT 12,50,000 each": bKash's share, the most bKash pays.
      const capped = value.match(/(?:capped at|up to|maximum of|max(?:imum)?)\s*(?:BDT|Tk\.?|৳)?\s*([\d,.]+\s*(?:crore|lakh|lac|k|million)?)/i);
      if (capped) set("Total cost", readAmount(capped[1]));
    }
    else set(k, value.slice(0, 500));
  }
  // The campaign's name from the subject when the mail does not label it.
  if (!f["Campaign name"]) {
    const s = subject.replace(/^\s*((re|fw|fwd)\s*:\s*)*/i, "").replace(/^(campaign\s+request|new\s+campaign|request|(additional\s+|more\s+)?budget(\s+(top[- ]?up|increase|request|extension))?|top[- ]?up(\s+request)?|(campaign\s+)?extension(\s+request)?)(\s*[:\-–]\s*(for\s+)?|\s+for\s+)/i, "").trim();
    if (s) f["Campaign name"] = s.slice(0, 200);
  }
  return f;
}
