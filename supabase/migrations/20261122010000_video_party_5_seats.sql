-- Video (multi-guest) party: 5 guest seats instead of 6 (owner, 22 Nov 2026), so the host's big tile
-- and all seats fill a neat 3 × 3 grid and every empty (+) seat is always on screen. People already on
-- a 6th seat keep it until they leave; nobody new can take it.
create or replace function private.party_capacity(p_mode text)
returns smallint language sql immutable set search_path = ''
as $$ select case p_mode when 'voice' then 8 when 'video' then 5 when 'live' then 1 else 0 end::smallint $$;
