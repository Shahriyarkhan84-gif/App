-- Launch pages (0.13.36):
--  * export_my_data(): "Download my data" (right of access / portability). The caller's own rows
--    only, never other people's private data. 3 exports a day.
--  * refund_requests_admin(): refund requests with the payment and buyer, for Admin → Refunds.
--    Approving still goes through review_refund().
--  * answer_support_ticket(): Admin → Support replies to or closes a ticket and notifies the user.

create or replace function public.export_my_data()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare uid text := public.requesting_user_id(); v jsonb;
begin
  if uid is null then raise exception 'not_authenticated'; end if;
  if not public.internal_rate_limit('export:' || uid, 3, 86400) then raise exception 'rate_limited'; end if;
  v := jsonb_build_object(
    'exported_at', now(),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = uid),
    'birth_date', (select b.birth_date from private.birthdates b where b.user_id = uid),
    'photos', (select coalesce(jsonb_agg(jsonb_build_object('url', f.url, 'created_at', f.created_at)), '[]') from public.profile_photos f where f.user_id = uid),
    'wallet', (select to_jsonb(w) from public.wallets w where w.user_id = uid),
    'coin_transactions', (select coalesce(jsonb_agg(to_jsonb(t) order by t.created_at desc), '[]') from (select * from public.coin_transactions where user_id = uid order by created_at desc limit 10000) t),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'provider', x.provider, 'coins', x.coins, 'amount_minor', x.amount_minor,
                   'currency', x.currency, 'status', x.status, 'paid_at', x.paid_at, 'created_at', x.created_at) order by x.created_at desc), '[]')
                 from public.payments x where x.user_id = uid),
    'refund_requests', (select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.refund_requests r where r.user_id = uid),
    'gifts_sent', (select coalesce(jsonb_agg(jsonb_build_object('gift_id', g.gift_id, 'quantity', g.quantity, 'coins', g.coins_total, 'host_id', g.host_id, 'created_at', g.created_at)), '[]')
                   from (select * from public.gifts where sender_id = uid order by created_at desc limit 10000) g),
    'gifts_received', (select coalesce(jsonb_agg(jsonb_build_object('gift_id', g.gift_id, 'quantity', g.quantity, 'coins', g.coins_total, 'sender_id', g.sender_id, 'created_at', g.created_at)), '[]')
                       from (select * from public.gifts where host_id = uid order by created_at desc limit 10000) g),
    'following', (select coalesce(jsonb_agg(f.followee_id), '[]') from public.follows f where f.follower_id = uid),
    'followers', (select coalesce(jsonb_agg(f.follower_id), '[]') from public.follows f where f.followee_id = uid),
    'direct_messages', (select coalesce(jsonb_agg(jsonb_build_object('from', d.sender_id, 'to', d.recipient_id, 'body', d.body, 'created_at', d.created_at) order by d.created_at), '[]')
                        from (select * from public.direct_messages where uid in (sender_id, recipient_id) order by created_at desc limit 10000) d),
    'room_chat', (select coalesce(jsonb_agg(jsonb_build_object('room_id', m.room_id, 'body', m.body, 'created_at', m.created_at)), '[]')
                  from (select * from public.messages where sender_id = uid order by created_at desc limit 10000) m),
    'notifications', (select coalesce(jsonb_agg(jsonb_build_object('type', n.type, 'title', n.title, 'body', n.body, 'created_at', n.created_at)), '[]')
                      from (select * from public.notifications where user_id = uid order by created_at desc limit 1000) n),
    'notification_settings', (select to_jsonb(s) from public.notification_settings s where s.user_id = uid),
    'support_tickets', (select coalesce(jsonb_agg(jsonb_build_object('subject', s.subject, 'body', s.body, 'reply', s.ai_reply, 'status', s.status, 'created_at', s.created_at)), '[]')
                        from public.support_tickets s where s.user_id = uid),
    'host', (select to_jsonb(h) from public.hosts h where h.user_id = uid),
    'host_applications', (select coalesce(jsonb_agg(jsonb_build_object('full_name', a.full_name, 'phone', a.phone, 'cnic_last4', a.cnic_last4,
                            'agency_code', a.agency_code, 'status', a.status, 'created_at', a.created_at)), '[]')
                          from public.host_applications a where a.user_id = uid),
    'earnings', (select to_jsonb(e) from public.creator_earnings e where e.host_id = uid),
    'withdrawals', (select coalesce(jsonb_agg(jsonb_build_object('coins', w.coins, 'amount_minor', w.amount_minor, 'currency', w.currency,
                      'status', w.status, 'payout_method', w.payout_method, 'created_at', w.created_at)), '[]')
                    from public.withdrawals w where w.host_id = uid),
    'agency_requests', (select coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'whatsapp', r.whatsapp, 'city', r.city, 'status', r.status, 'created_at', r.created_at)), '[]')
                        from public.agency_requests r where r.user_id = uid),
    'videos', (select coalesce(jsonb_agg(jsonb_build_object('title', m.title, 'description', m.description, 'status', m.status, 'created_at', m.created_at)), '[]')
               from public.media_assets m where m.owner_id = uid)
  );
  perform private.audit('data_exported', 'user', uid, '{}'::jsonb);
  return v;
end $$;

create or replace function public.refund_requests_admin(p_status text default 'requested')
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'reason', r.reason, 'status', r.status, 'created_at', r.created_at, 'user_id', r.user_id,
      'display_name', coalesce(p.display_name, p.username), 'user_number', p.user_number,
      'payment_id', x.id, 'provider', x.provider, 'coins', x.coins, 'amount_minor', x.amount_minor, 'currency', x.currency,
      'payment_status', x.status, 'paid_at', x.paid_at,
      'coins_now', (select w.coin_balance from public.wallets w where w.user_id = r.user_id),
      'past_refunds', (select count(*) from public.refund_requests o where o.user_id = r.user_id and o.status = 'approved')
    ) order by r.created_at)
    from (select * from public.refund_requests where status = coalesce(p_status, 'requested') order by created_at limit 200) r
    join public.payments x on x.id = r.payment_id
    join public.profiles p on p.id = r.user_id
  ), '[]'::jsonb);
end $$;

create or replace function public.answer_support_ticket(p_id uuid, p_reply text, p_close boolean default false)
returns public.support_tickets language plpgsql security definer set search_path = ''
as $$
declare v public.support_tickets; v_reply text := nullif(trim(coalesce(p_reply, '')), '');
begin
  if not public.is_platform_admin() then raise exception 'forbidden'; end if;
  if v_reply is null and not p_close then raise exception 'reply_required'; end if;
  if v_reply is not null and char_length(v_reply) > 4000 then raise exception 'reply_too_long'; end if;
  update public.support_tickets
    set ai_reply = coalesce(v_reply, ai_reply), status = case when p_close then 'closed' else 'answered' end, updated_at = now()
    where id = p_id returning * into v;
  if not found then raise exception 'not_found'; end if;
  if v_reply is not null then
    perform private.notify(v.user_id, 'support', 'Support replied', left(v_reply, 140), jsonb_build_object('ticket_id', v.id));
  end if;
  perform private.audit(case when p_close then 'support_closed' else 'support_answered' end, 'support_ticket', p_id::text, '{}'::jsonb);
  return v;
end $$;

revoke all on function public.export_my_data() from public, anon;
revoke all on function public.refund_requests_admin(text) from public, anon;
revoke all on function public.answer_support_ticket(uuid, text, boolean) from public, anon;
grant execute on function public.export_my_data() to authenticated;
grant execute on function public.refund_requests_admin(text) to authenticated;
grant execute on function public.answer_support_ticket(uuid, text, boolean) to authenticated;
