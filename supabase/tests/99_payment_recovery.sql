-- Payment recovery (20261212010000): a Stripe-confirmed payment closed as failed is credited once;
-- a wrong amount is held for review (never credited) and staff are told; card refunds are approved
-- only after Stripe refunds (refund-send), coins reversed once; clients can't call the internal steps.
create schema tests;
grant usage on schema tests to anon, authenticated, service_role;
create function tests.ok(p_cond boolean, p_msg text) returns void language plpgsql as $$
begin
  if p_cond is distinct from true then raise exception 'TEST FAILED: %', p_msg; end if;
end $$;
create function tests.fails(p_sql text, p_like text, p_msg text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'TEST FAILED (no error): %', p_msg;
exception when others then
  if sqlerrm like 'TEST FAILED%' then raise; end if;
  if sqlerrm not like p_like then raise exception 'TEST FAILED (wrong error "%"): %', sqlerrm, p_msg; end if;
end $$;
create function tests.bal(p_user text) returns bigint language sql security definer
as $$ select coalesce((select coin_balance from public.wallets where user_id = p_user), 0) $$;
create function tests.pay(p_ref text) returns public.payments language sql security definer
as $$ select * from public.payments where provider_ref = p_ref $$;
grant execute on all functions in schema tests to anon, authenticated, service_role;

insert into public.profiles (id, username, display_name, country, signup_country) values
  ('pr_buyer', 'pr_buyer', 'Buyer', 'PK', 'PK'), ('pr_admin', 'pr_admin', 'Admin', 'PK', 'PK');
update public.profiles set role = 'OWNER_ADMIN' where id = 'pr_admin';
create temp table pr_pack as
  select id, coins, price_minor, currency from public.coin_packages where region = 'PK' and active order by price_minor limit 1;
grant select on pr_pack to service_role, authenticated;

-- 1. Closed as failed, then Stripe confirms it paid: credited exactly once.
set role service_role;
select public.internal_attach_payment_ref((public.internal_create_payment('pr_buyer', (select id from pr_pack))).id, 'cs_pr_late');
reset role;
update public.payments set status = 'failed' where provider_ref = 'cs_pr_late';
set role service_role;
select tests.ok((public.internal_credit_payment('cs_pr_late', 'pi_pr_late', (select price_minor from pr_pack), (select currency from pr_pack)) ->> 'credited')::boolean,
  'late Stripe confirmation credits a failed payment');
select tests.ok(not (public.internal_credit_payment('cs_pr_late', 'pi_pr_late', (select price_minor from pr_pack), (select currency from pr_pack)) ->> 'credited')::boolean,
  'late confirmation replay ignored');
select tests.ok(tests.bal('pr_buyer') = (select coins from pr_pack), 'late confirmation credited exactly once');
select tests.ok((tests.pay('cs_pr_late')).status = 'paid', 'recovered payment is paid');

-- 2. Wrong amount: held for review, staff told, never credited (not even by a later "right" amount).
select public.internal_attach_payment_ref((public.internal_create_payment('pr_buyer', (select id from pr_pack))).id, 'cs_pr_bad');
select tests.ok(not (public.internal_credit_payment('cs_pr_bad', 'pi_pr_bad', 1, (select currency from pr_pack)) ->> 'credited')::boolean, 'mismatch not credited');
select tests.ok((tests.pay('cs_pr_bad')).status = 'needs_review', 'mismatch held for review');
select tests.ok(not (public.internal_credit_payment('cs_pr_bad', 'pi_pr_bad', (select price_minor from pr_pack), (select currency from pr_pack)) ->> 'credited')::boolean,
  'held payment never credited automatically');
select tests.ok(tests.bal('pr_buyer') = (select coins from pr_pack), 'balance unchanged by the held payment');
reset role;
select tests.ok(exists (select 1 from public.notifications where user_id = 'pr_admin' and type = 'payment_needs_review'), 'owner told about the mismatch');

-- 3. Card refund: review_refund can't approve it alone; refund-send's steps approve it once.
insert into public.refund_requests (payment_id, user_id, reason, status)
  values ((tests.pay('cs_pr_late')).id, 'pr_buyer', 'Bought by mistake', 'requested');
create temp table pr_req as select id from public.refund_requests where user_id = 'pr_buyer';
grant select on pr_req to service_role, authenticated;
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"pr_admin"}', false);
select tests.fails($$select public.review_refund((select id from pr_req), true)$$, '%refund_through_stripe%', 'card refund must go through Stripe');
select tests.fails($$select public.internal_refund_target((select id from pr_req))$$, '%permission denied%', 'clients cannot read refund targets');
select tests.fails($$select public.internal_complete_refund_request((select id from pr_req), 'pr_admin')$$, '%permission denied%', 'clients cannot complete refunds');
select set_config('request.jwt.claims', '{"sub":"pr_buyer"}', false);
select tests.fails($$select public.review_refund((select id from pr_req), false)$$, '%forbidden%', 'buyers cannot review refunds');
reset role;
set role service_role;
select tests.ok((public.internal_refund_target((select id from pr_req)) ->> 'payment_intent') = 'pi_pr_late', 'refund target is the Stripe payment');
select tests.ok((public.internal_complete_refund_request((select id from pr_req), 'pr_admin')).status = 'approved', 'request approved after the Stripe refund');
select tests.ok((tests.pay('cs_pr_late')).status = 'refunded' and tests.bal('pr_buyer') = 0, 'coins taken back');
select tests.fails($$select public.internal_complete_refund_request((select id from pr_req), 'pr_admin')$$, '%not_found%', 'a refund completes only once');
select tests.ok(not (public.internal_refund_payment('pi_pr_late') ->> 'reversed')::boolean and tests.bal('pr_buyer') = 0, 'the Stripe webhook afterwards changes nothing');
reset role;

drop table pr_pack; drop table pr_req;
drop schema tests cascade;
