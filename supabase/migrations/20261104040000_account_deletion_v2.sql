-- Account deletion, v2 (compliance review 4 Nov 2026): tables added since the first version also
-- held personal data that deletion missed. Same rules: personal data and the social graph are
-- erased; money records (payments, coin/earning ledgers, withdrawals, gifts) are kept, linked to an
-- anonymised "Deleted user", because tax and anti-fraud law require them. Retention: docs/legal/08.
create or replace function public.internal_delete_account(p_user text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v public.profiles;
begin
  select * into v from public.profiles where id = p_user for update;
  if not found then return jsonb_build_object('deleted', false, 'reason', 'not_found'); end if;
  if v.deleted_at is not null then return jsonb_build_object('deleted', true, 'already', true); end if;

  -- Money owed to the host must be settled (or rejected) first.
  if exists (select 1 from public.withdrawals where host_id = p_user and status in ('requested', 'approved')) then
    raise exception 'withdrawal_pending';
  end if;

  -- Stop broadcasting and hosting.
  update public.streams set ended_at = now() where host_id = p_user and ended_at is null;
  update public.rooms set status = 'offline', viewer_count = 0, updated_at = now() where host_id = p_user and status = 'live';
  update public.hosts set status = 'suspended' where user_id = p_user;
  delete from public.room_seats where user_id = p_user;
  delete from public.seat_requests where user_id = p_user;

  -- Personal data and social graph.
  delete from public.follows where follower_id = p_user or followee_id = p_user;
  delete from public.user_blocks where blocker_id = p_user or blocked_id = p_user;
  delete from public.direct_messages where sender_id = p_user or recipient_id = p_user;
  delete from public.dm_thread_prefs where user_id = p_user or other_id = p_user;
  delete from public.notifications where user_id = p_user;
  delete from public.notification_settings where user_id = p_user;
  delete from public.push_tokens where user_id = p_user;
  delete from public.user_recommendations where user_id = p_user;
  delete from public.room_admins where user_id = p_user;
  delete from public.host_applications where user_id = p_user;
  delete from public.fan_club_members where user_id = p_user or host_id = p_user;
  delete from public.profile_views where user_id = p_user or viewer_id = p_user;
  delete from public.profile_photos where user_id = p_user;
  delete from public.pinned_profiles where user_id = p_user;
  delete from public.media_views where user_id = p_user;
  delete from private.birthdates where user_id = p_user;
  update public.messages set body = '[deleted]', status = 'hidden' where sender_id = p_user;
  update public.support_tickets set subject = '[deleted]', body = '[deleted]', ai_reply = null where user_id = p_user;
  update public.media_assets set status = 'removed', title = '[deleted]', description = null, updated_at = now()
    where owner_id = p_user and status <> 'removed';

  -- Agency and reseller contact details. Approved agency requests keep only the agency link.
  delete from public.agency_requests where user_id = p_user and status <> 'approved';
  update public.agency_requests set whatsapp = '0000000000', city = '[deleted]', reason = null
    where user_id = p_user and status = 'approved';
  update public.resellers set active = false, note = null where user_id = p_user;

  update public.profiles
    set username = null, display_name = 'Deleted user', avatar_url = null, bio = null, email = null,
        country = null, verified_at = null, interests = '{}', status = 'banned', status_until = null, deleted_at = now()
    where id = p_user;

  perform private.audit('account_deleted', 'user', p_user, '{}', 'system');
  return jsonb_build_object('deleted', true);
end $$;

revoke execute on function public.internal_delete_account(text) from public, anon, authenticated;
grant execute on function public.internal_delete_account(text) to service_role;
