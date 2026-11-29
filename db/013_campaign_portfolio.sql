-- =====================================================================
-- Campaigns as a portfolio, partners' campaigns among them.
--
-- "Merchant Strategy & Development/Pricing/Campaign & Promotion/Business
-- Planning/Telecom team raises request in portal" and "campaign status
-- ..., KPI section, reporting section, requester, reviewer to be
-- reflected in dashboard" (SOW v1.1, Commercial Campaigns). The campaign
-- forms ask which team raises it, so the dashboard can be read by team.
--
-- A partner's campaign is a campaign too: the MNO NFA, once approved,
-- becomes one (app.campaign_from_nfa reads the partner's fields), and
-- the UAT result mailed back onto its ticket is recorded on it
-- (app.campaign_uat, from app.receive_mail) — SOW v1.1, Commercial,
-- chart 1.
--
-- Then the second set of demonstration campaigns, once, wherever the
-- first set is (app.seed_campaign_portfolio, db/008_commercial.sql).
-- Re-runnable.
-- =====================================================================

begin;

do $$
declare f record;
begin
  for f in select id from public.form_templates where name in ('Campaign Request', 'Campaign NFA') loop
    perform app.ensure_field(f.id, 'Raising team', 'select', 'Audience', false,
      '{"options":["Merchant Strategy & Development","Pricing","Campaign & Promotion","Business Planning","Telecom"]}'::jsonb);
  end loop;
end $$;

update public.form_templates set on_approval = 'campaign'
 where name = 'MNO Campaign NFA' and on_approval is null;

select app.seed_campaign_portfolio(t.id)
  from public.tenants t
 where t.kind in ('template', 'demo') and t.campaigns_seeded and not t.campaigns_portfolio_seeded;

commit;
