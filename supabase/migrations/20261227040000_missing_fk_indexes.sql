-- The Supabase performance advisor flags these 13 foreign keys as uncovered by an index: cheap to
-- miss today while the tables are small, but each becomes a sequential scan on every join, delete,
-- or cascade check as the tables grow -- exactly the kind of thing that degrades under load.
create index if not exists admin_permissions_granted_by_idx on public.admin_permissions (granted_by);
create index if not exists agency_balance_entries_created_by_idx on public.agency_balance_entries (created_by);
create index if not exists agency_balance_entries_recipient_idx on public.agency_balance_entries (recipient_id);
create index if not exists agency_requests_agency_idx on public.agency_requests (agency_id);
create index if not exists agency_requests_reviewed_by_idx on public.agency_requests (reviewed_by);
create index if not exists dm_thread_prefs_other_idx on public.dm_thread_prefs (other_id);
create index if not exists gifts_gift_catalog_idx on public.gifts (gift_id);
create index if not exists gifts_room_idx on public.gifts (room_id);
create index if not exists profile_views_viewer_idx on public.profile_views (viewer_id);
create index if not exists reseller_stock_entries_created_by_idx on public.reseller_stock_entries (created_by);
create index if not exists reseller_stock_entries_recipient_idx on public.reseller_stock_entries (recipient_id);
create index if not exists seat_invites_invited_by_idx on public.seat_invites (invited_by);
create index if not exists seat_invites_user_idx on public.seat_invites (user_id);
