-- Owner: every user's @username should be their Zynalive ID (profiles.user_number), not a
-- freely-chosen handle. username used to be optional and independently client-editable
-- (20260924040000_access.sql granted update(username) to authenticated) — a user could set it to
-- anything matching ^[a-z0-9_.]{3,24}$, or leave it null. It is never used as a login identifier
-- (sign-in is by user_number, internal_id_sign_in_lookup) or a stable key anywhere server-side —
-- purely a display/search handle — so locking it to the ID is safe to do by mirroring the exact
-- pattern user_number itself already uses (profiles_user_number trigger, 20260924070000).

-- Backfill: every existing, non-deleted profile's username becomes its own 8-digit ID
-- (user_number is already globally unique, so this can never collide with an existing or another
-- backfilled username). A deleted account's username stays null, same as its other scrubbed PII.
update public.profiles set username = user_number::text
  where deleted_at is null and username is distinct from user_number::text;

-- From now on, username is always exactly the ID, however the row is written. Mirrors
-- private.profiles_user_number()'s own "client values are ignored" pattern. Skipped while the
-- account is deleted: internal_delete_account() deliberately nulls username (along with
-- display_name, bio, email, avatar_url) to scrub the handle on an already-deleted profile, and
-- this must not fight that — user_number itself is kept on a deleted row (so it's never reused),
-- but username should not come back once cleared.
create or replace function private.profiles_username_is_id() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.deleted_at is null then
    new.username := new.user_number::text;
  end if;
  return new;
end $$;

create trigger profiles_username_is_id
  before insert or update on public.profiles
  for each row execute function private.profiles_username_is_id();

-- Same ordering guarantee as user_number: this trigger reads new.user_number, so it must run
-- after profiles_user_number has already set it on this row (both are BEFORE triggers on the same
-- events; Postgres fires same-timing triggers alphabetically by name, and
-- "profiles_username_is_id" sorts after "profiles_user_number").

-- No longer independently writable by clients — the trigger above would just overwrite it anyway,
-- but removing the grant makes the invariant explicit and stops a client update touching the row
-- for no reason. (avatar_url was locked down the same way in 20261019010000_bug_fixes.sql.)
revoke update (username) on public.profiles from authenticated;
