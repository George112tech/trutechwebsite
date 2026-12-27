-- Project briefs and agreements.
--
-- Briefs: clients fill in the "Start a project" form (a Tally form, shown on
-- the website's /start/ page). Tally sends every finished form to the briefs
-- edge function, which saves it here. Only the admin can read briefs.
--
-- Agreements: from a brief (or from scratch) the admin prepares an agreement:
-- the scope, price, 70% deposit, revisions, dates and clauses. The client gets
-- a private link (/agreement/#<token>), reads it and signs it online, through
-- the briefs edge function. Once signed, an agreement can't be changed, and
-- only the server can record a signature.
--
-- Safe to run more than once.

begin;

-- ---------- briefs ----------

create table if not exists public.site_briefs (
  id uuid primary key default gen_random_uuid(),
  -- Tally's submission id: the same form sent twice is saved once.
  submission_id text unique,
  form_id text not null default '',
  service text not null default '' check (length(service) <= 120),
  client_name text not null default '' check (length(client_name) <= 160),
  business text not null default '' check (length(business) <= 160),
  phone text not null default '' check (length(phone) <= 40),
  email text not null default '' check (length(email) <= 254),
  location text not null default '' check (length(location) <= 160),
  budget text not null default '' check (length(budget) <= 120),
  deadline date,
  -- Every question and answer, in order: [{ "q": "…", "a": "…" }]
  answers jsonb not null default '[]'::jsonb check (jsonb_typeof(answers) = 'array'),
  -- Uploaded reference files: [{ "name": "…", "url": "https://…", "size": 123, "type": "image/png" }]
  files jsonb not null default '[]'::jsonb check (jsonb_typeof(files) = 'array'),
  status text not null default 'new' check (status in ('new', 'read', 'archived')),
  notes text not null default '' check (length(notes) <= 4000),
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists site_briefs_submitted_idx on public.site_briefs (submitted_at desc);
drop trigger if exists site_briefs_touch on public.site_briefs;
create trigger site_briefs_touch before update on public.site_briefs
  for each row execute function private.site_touch();

alter table public.site_briefs enable row level security;
drop policy if exists "admin reads briefs" on public.site_briefs;
create policy "admin reads briefs" on public.site_briefs
  for select to authenticated using ((select private.is_site_admin()));
drop policy if exists "admin updates briefs" on public.site_briefs;
create policy "admin updates briefs" on public.site_briefs
  for update to authenticated using ((select private.is_site_admin())) with check ((select private.is_site_admin()));
drop policy if exists "admin deletes briefs" on public.site_briefs;
create policy "admin deletes briefs" on public.site_briefs
  for delete to authenticated using ((select private.is_site_admin()));
revoke all on public.site_briefs from anon, authenticated;
grant select, update, delete on public.site_briefs to authenticated;
grant select, insert, update, delete on public.site_briefs to service_role;

-- ---------- agreements ----------

create sequence if not exists public.site_agreement_number_seq;
grant usage on sequence public.site_agreement_number_seq to authenticated, service_role;

create table if not exists public.site_agreements (
  id uuid primary key default gen_random_uuid(),
  token text not null unique default private.site_token(),
  number text not null unique
    default 'TB-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.site_agreement_number_seq')::text, 4, '0'),
  brief_id uuid references public.site_briefs (id) on delete set null,
  status text not null default 'draft' check (status in ('draft', 'sent', 'signed', 'declined', 'cancelled')),
  service text not null default '' check (length(service) <= 120),
  title text not null check (length(title) between 1 and 160),
  client_name text not null check (length(client_name) between 1 and 160),
  client_business text not null default '' check (length(client_business) <= 160),
  client_phone text not null default '' check (length(client_phone) <= 40),
  client_email text not null default '' check (length(client_email) <= 254),
  client_location text not null default '' check (length(client_location) <= 160),
  scope text not null default '' check (length(scope) <= 8000),
  exclusions text not null default '' check (length(exclusions) <= 4000),
  total numeric(12, 2) not null default 0 check (total between 0 and 10000000),
  deposit_percent smallint not null default 70 check (deposit_percent between 0 and 100),
  revisions smallint not null default 2 check (revisions between 0 and 20),
  extra_revision_fee numeric(12, 2) check (extra_revision_fee is null or extra_revision_fee between 0 and 1000000),
  start_date date,
  due_date date,
  -- The clauses after the scope, in order: [{ "title": "…", "body": "…" }].
  -- Bodies may use {total}, {deposit}, {balance}, {depositPercent},
  -- {balancePercent}, {revisions}, {extraRound}, {start}, {due}, {client} and {brand}.
  clauses jsonb not null default '[]'::jsonb check (jsonb_typeof(clauses) = 'array'),
  -- Who signs for Trutech Business (typed name), set when the agreement is sent.
  owner_name text not null default '' check (length(owner_name) <= 160),
  sent_at timestamptz,
  viewed_at timestamptz,
  expires_at timestamptz,
  -- Filled in by the server only, when the client signs or declines.
  signed_name text,
  signature text check (signature is null or (signature like 'data:image/png;base64,%' and length(signature) <= 400000)),
  signed_at timestamptz,
  signed_ip text,
  signed_agent text,
  signed_hash text,
  declined_at timestamptz,
  decline_reason text check (decline_reason is null or length(decline_reason) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists site_agreements_brief_idx on public.site_agreements (brief_id);
drop trigger if exists site_agreements_touch on public.site_agreements;
create trigger site_agreements_touch before update on public.site_agreements
  for each row execute function private.site_touch();

-- Only the server records a signature or a refusal, and a signed agreement
-- can't be changed or deleted (it can still be marked cancelled).
create or replace function private.site_agreement_guard()
returns trigger
language plpgsql set search_path = '' as $$
declare
  v_server boolean := current_user in ('service_role', 'postgres', 'supabase_admin');
begin
  if tg_op = 'DELETE' then
    if old.signed_at is not null and not v_server then
      raise exception 'A signed agreement is kept as a record: mark it cancelled instead';
    end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if not v_server and (new.signed_at is not null or new.signature is not null or new.signed_name is not null
        or new.declined_at is not null or new.status in ('signed', 'declined')) then
      raise exception 'Only the client can sign or decline an agreement';
    end if;
    return new;
  end if;

  if not v_server and (
    new.signed_at is distinct from old.signed_at or new.signature is distinct from old.signature
    or new.signed_name is distinct from old.signed_name or new.signed_ip is distinct from old.signed_ip
    or new.signed_agent is distinct from old.signed_agent or new.signed_hash is distinct from old.signed_hash
    or new.declined_at is distinct from old.declined_at or new.decline_reason is distinct from old.decline_reason
    or (new.status is distinct from old.status and new.status in ('signed', 'declined'))
  ) then
    raise exception 'Only the client can sign or decline an agreement';
  end if;

  if old.signed_at is not null then
    if (to_jsonb(new) - array['status', 'updated_at', 'viewed_at']) is distinct from (to_jsonb(old) - array['status', 'updated_at', 'viewed_at'])
       or new.status not in ('signed', 'cancelled') then
      raise exception 'This agreement is signed and can''t be changed';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists site_agreements_guard on public.site_agreements;
create trigger site_agreements_guard before insert or update or delete on public.site_agreements
  for each row execute function private.site_agreement_guard();

alter table public.site_agreements enable row level security;
drop policy if exists "admin manages agreements" on public.site_agreements;
create policy "admin manages agreements" on public.site_agreements
  for all to authenticated using ((select private.is_site_admin())) with check ((select private.is_site_admin()));
revoke all on public.site_agreements from anon, authenticated;
grant select, insert, update, delete on public.site_agreements to authenticated;
grant select, insert, update, delete on public.site_agreements to service_role;

-- ---------- the Tally signing secret ----------
-- Saved from the admin (Settings → Project briefs), like the payment keys.

create or replace function private.site_secret_name(p_name text)
returns boolean
language sql immutable set search_path = '' as $$
  select p_name in ('paystack_secret_key', 'seevplus_secret_key', 'seevplus_webhook_secret', 'tally_signing_secret');
$$;

create or replace function public.site_payment_keys()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_out jsonb := '{}'::jsonb;
  v_name text;
  v_row private.site_secrets%rowtype;
begin
  if not private.is_site_admin() then
    raise exception 'Admin access only';
  end if;
  foreach v_name in array array['paystack_secret_key', 'seevplus_secret_key', 'seevplus_webhook_secret', 'tally_signing_secret'] loop
    select * into v_row from private.site_secrets where key = v_name;
    if found then
      v_out := v_out || jsonb_build_object(v_name, jsonb_build_object(
        'set', true,
        'last4', right(v_row.value, 4),
        'mode', case when v_row.value ~* '(^|_)live_' then 'live' when v_row.value ~* '(^|_)test_' then 'test' else 'unknown' end,
        'updated_at', v_row.updated_at));
    else
      v_out := v_out || jsonb_build_object(v_name, jsonb_build_object('set', false));
    end if;
  end loop;
  return v_out;
end;
$$;
revoke all on function public.site_payment_keys() from public, anon;
grant execute on function public.site_payment_keys() to authenticated;

commit;
