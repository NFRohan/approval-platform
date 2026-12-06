// "All screens": the old mock's index of pages, kept for whoever reviews
// the design. Each entry is a link into the live mock; the ones that
// need a record point at the demo's staged requests.
import { Pool } from 'pg';

type Entry = { label: string; path: string };

async function ids(tenant: string) {
  const pool = new Pool();
  const one = async (sql: string, p: unknown[] = [tenant]) => (await pool.query(sql, p)).rows[0]?.id as string | undefined;
  const byValue = (v: string, who?: string) => one(
    `select s.id from public.form_submissions s join public.submission_values v on v.submission_id = s.id
      where s.tenant_id = $1 and v.value = $2 ${who ? 'and s.submitted_by = $3' : ''} limit 1`, who ? [tenant, v, who] : [tenant, v]);
  return {
    capexWaiting: await byValue('Branch office UPS replacement'),
    capexOverdue: await byValue('Call centre headset refresh'),
    campaignReq: await byValue('Pohela Falgun Send Money Offer'),
    exitOpen: await byValue('2026-12-10', 'EMP-2847'),
    exitDone: await byValue('2026-11-20', 'EMP-3120'),
    gift: await byValue('Grameenphone Ltd.'),
    notice: await one(`select id from public.notices where tenant_id = $1 order by created_at desc limit 1`),
    campaign: await one(`select id from public.campaigns where tenant_id = $1 and name = 'Boishakhi Cashback 2026'`),
    report: await one(`select id from public.report_templates where tenant_id = $1 order by name limit 1`),
    capexForm: await one(`select id from public.form_templates where tenant_id = $1 and name = 'Capital Expenditure Request'`),
    leaveForm: await one(`select id from public.form_templates where tenant_id = $1 and name = 'Leave Application'`),
  };
}

export async function installScreens(tenant: string, navigate: (path: string) => void) {
  const i = await ids(tenant).catch(() => ({} as Record<string, string | undefined>));
  const groups: [string, (Entry | null)[]][] = [
    ['Approvals', [
      { label: 'Dashboard', path: '/' },
      { label: 'Pending approvals', path: '/approvals' },
      { label: 'Approval history', path: '/approvals/history' },
      { label: 'Delegation', path: '/approvals/delegate' },
    ]],
    ['Requests', [
      { label: 'Available forms', path: '/forms' },
      i.leaveForm ? { label: 'Fill a form (Leave Application)', path: `/forms/${i.leaveForm}` } : null,
      i.capexForm ? { label: 'Fill a form (Capital Expenditure)', path: `/forms/${i.capexForm}` } : null,
      { label: 'My submissions', path: '/submissions' },
      i.capexWaiting ? { label: 'Request: CapEx waiting on a line manager', path: `/status/${i.capexWaiting}` } : null,
      i.capexOverdue ? { label: 'Request: CapEx overdue, escalated', path: `/status/${i.capexOverdue}` } : null,
      i.campaignReq ? { label: 'Request: campaign', path: `/status/${i.campaignReq}` } : null,
      i.exitOpen ? { label: 'Request: exit clearance in progress', path: `/status/${i.exitOpen}` } : null,
      i.exitDone ? { label: 'Request: exit clearance completed', path: `/status/${i.exitDone}` } : null,
      i.exitDone ? { label: 'Clearance certificate', path: `/certificate/${i.exitDone}` } : null,
      i.gift ? { label: 'Request: gift declaration', path: `/status/${i.gift}` } : null,
    ]],
    ['Form builder', [
      { label: 'New form', path: '/builder' },
      i.capexForm ? { label: 'Fields (Capital Expenditure)', path: `/builder?templateId=${i.capexForm}` } : null,
      i.capexForm ? { label: 'Approvers (Capital Expenditure)', path: `/builder/approvers?templateId=${i.capexForm}` } : null,
      i.capexForm ? { label: 'Notifications (Capital Expenditure)', path: `/builder/notifications?templateId=${i.capexForm}` } : null,
      i.capexForm ? { label: 'Review (Capital Expenditure)', path: `/builder/review?templateId=${i.capexForm}` } : null,
    ]],
    ['Operations', [
      { label: 'Movement orders', path: '/movement-orders' },
      { label: 'Notice board', path: '/notices' },
      { label: 'New notice', path: '/notices/new' },
      i.notice ? { label: 'A notice', path: `/notices/${i.notice}` } : null,
      { label: 'Activity log', path: '/activity' },
    ]],
    ['Insights', [
      { label: 'ABC portal', path: '/abc' },
      { label: 'Analytics', path: '/analytics' },
      { label: 'Reports', path: '/reports' },
      { label: 'New report', path: '/reports/new' },
      i.report ? { label: 'A report', path: `/reports/${i.report}` } : null,
      { label: 'Campaigns', path: '/campaigns' },
      i.campaign ? { label: 'A campaign', path: `/campaigns/${i.campaign}` } : null,
      { label: 'Trackers', path: '/trackers' },
      { label: 'Documents', path: '/documents' },
    ]],
    ['Administration', [
      { label: 'Users', path: '/admin/users' },
      { label: 'Roles', path: '/admin/roles' },
      { label: 'People & directory', path: '/admin/people' },
      { label: 'Working calendar', path: '/admin/calendar' },
      { label: 'Clearance checklists', path: '/admin/checklists' },
      { label: 'Email', path: '/admin/email' },
      { label: 'Integrations', path: '/admin/integrations' },
      { label: 'Audit centre', path: '/admin/audit' },
      { label: 'Developers (API)', path: '/developers' },
      { label: 'Account', path: '/account' },
    ]],
  ];

  const style = document.createElement('style');
  style.textContent = `
#mock-bar{position:fixed;left:12px;bottom:12px;z-index:2147483000;font:12.5px/1.4 Inter,system-ui,sans-serif}
#mock-bar>button{background:#1B2230;color:#fff;border:0;border-radius:9px;height:32px;padding:0 12px;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.2)}
#mock-list{display:none;position:absolute;left:0;bottom:40px;width:340px;max-height:72vh;overflow:auto;background:#fff;color:#1B2230;border:1px solid #E3E8EF;border-radius:12px;box-shadow:0 10px 30px rgba(30,45,70,.18);padding:8px}
#mock-list.open{display:block}
#mock-list h4{margin:10px 8px 4px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.06em;color:#8A94A3}
#mock-list a{display:block;padding:6px 8px;border-radius:7px;color:inherit;text-decoration:none}
#mock-list a:hover{background:#F3F6FA}
#mock-list p{margin:4px 8px 8px;color:#5D6878;font-size:12px}
@media print{#mock-bar{display:none}}`;
  document.head.appendChild(style);

  const bar = document.createElement('div');
  bar.id = 'mock-bar';
  const list = document.createElement('div');
  list.id = 'mock-list';
  const note = document.createElement('p');
  note.textContent = 'A working mock: everything runs in this page, signed in as the administrator. Changes last until you reload.';
  list.appendChild(note);
  for (const [title, entries] of groups) {
    const h = document.createElement('h4');
    h.textContent = title;
    list.appendChild(h);
    for (const e of entries) {
      if (!e) continue;
      const a = document.createElement('a');
      a.href = '#' + e.path;
      a.textContent = e.label;
      a.addEventListener('click', (ev) => { ev.preventDefault(); list.classList.remove('open'); navigate(e.path); });
      list.appendChild(a);
    }
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = 'All screens';
  btn.addEventListener('click', () => list.classList.toggle('open'));
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') list.classList.remove('open'); });
  bar.append(list, btn);
  document.body.appendChild(bar);
}
