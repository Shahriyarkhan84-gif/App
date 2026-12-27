-- Maps our transaction_id back to the user/agency it belongs to: Didit's transaction webhooks
-- carry txn_id (our id) but never vendor_data, so the webhook handler needs this to know who to
-- flag on a DECLINED or IN_REVIEW result. Insert right when screenTransaction() is called.
create table public.didit_transactions (
  txn_id text primary key,
  kind text not null check (kind in ('coin_purchase', 'withdrawal', 'gift_send')),
  user_id text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.didit_transactions enable row level security;
revoke all on public.didit_transactions from anon, authenticated;
