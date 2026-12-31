create table if not exists public.atlas_admin_state (
  id text primary key check (id = 'singleton'),
  revision bigint not null default 0,
  state jsonb not null default jsonb_build_object(
    'users', '[]'::jsonb,
    'audit', '[]'::jsonb,
    'carriers', '{}'::jsonb,
    'shipmentLocations', '{}'::jsonb,
    'shipmentOverrides', '{}'::jsonb,
    'attachments', '[]'::jsonb,
    'conversations', '[]'::jsonb
  ),
  updated_at timestamptz not null default now()
);

insert into public.atlas_admin_state (id)
values ('singleton')
on conflict (id) do nothing;

alter table public.atlas_admin_state enable row level security;

create table if not exists public.customer_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  shipments jsonb not null default '[]'::jsonb,
  preferences jsonb not null default '{"language":"fr","browserNotifications":false,"autoRefreshMinutes":0}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.customer_accounts enable row level security;

create policy "Customers can read their own account"
  on public.customer_accounts for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Customers can create their own account"
  on public.customer_accounts for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Customers can update their own account"
  on public.customer_accounts for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Customers can delete their own account"
  on public.customer_accounts for delete to authenticated
  using ((select auth.uid()) = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'atlas-private',
  'atlas-private',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = excluded.allowed_mime_types;
