create table if not exists public.customer_tracking_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  period date not null,
  tracking_number text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, period, tracking_number)
);

alter table public.customer_tracking_usage enable row level security;

create or replace function public.get_customer_tracking_quota(
  p_user_id uuid,
  p_monthly_limit integer
)
returns table (
  allowed boolean,
  used integer,
  monthly_limit integer,
  remaining integer,
  period text
)
language sql
security definer
set search_path = ''
as $$
  with current_period as (
    select date_trunc('month', timezone('utc', now()))::date as period
  ),
  usage_count as (
    select count(*)::integer as used
    from public.customer_tracking_usage, current_period
    where user_id = p_user_id and customer_tracking_usage.period = current_period.period
  )
  select
    usage_count.used < greatest(p_monthly_limit, 0),
    usage_count.used,
    greatest(p_monthly_limit, 0),
    greatest(p_monthly_limit - usage_count.used, 0),
    to_char(current_period.period, 'YYYY-MM')
  from usage_count, current_period;
$$;

create or replace function public.reserve_customer_tracking_shipment(
  p_user_id uuid,
  p_tracking_number text,
  p_monthly_limit integer
)
returns table (
  allowed boolean,
  used integer,
  monthly_limit integer,
  remaining integer,
  period text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_period date := date_trunc('month', timezone('utc', now()))::date;
  usage_count integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || current_period::text, 0));

  if exists (
    select 1
    from public.customer_tracking_usage
    where user_id = p_user_id
      and period = current_period
      and tracking_number = p_tracking_number
  ) then
    select count(*)::integer into usage_count
    from public.customer_tracking_usage
    where user_id = p_user_id and period = current_period;
    return query select true, usage_count, greatest(p_monthly_limit, 0),
      greatest(p_monthly_limit - usage_count, 0), to_char(current_period, 'YYYY-MM');
    return;
  end if;

  select count(*)::integer into usage_count
  from public.customer_tracking_usage
  where user_id = p_user_id and period = current_period;

  if usage_count >= greatest(p_monthly_limit, 0) then
    return query select false, usage_count, greatest(p_monthly_limit, 0),
      0, to_char(current_period, 'YYYY-MM');
    return;
  end if;

  insert into public.customer_tracking_usage (user_id, period, tracking_number)
  values (p_user_id, current_period, p_tracking_number);

  usage_count := usage_count + 1;
  return query select true, usage_count, greatest(p_monthly_limit, 0),
    greatest(p_monthly_limit - usage_count, 0), to_char(current_period, 'YYYY-MM');
end;
$$;

revoke all on public.customer_tracking_usage from anon, authenticated;
revoke all on function public.get_customer_tracking_quota(uuid, integer) from public, anon, authenticated;
revoke all on function public.reserve_customer_tracking_shipment(uuid, text, integer) from public, anon, authenticated;
grant select, insert on public.customer_tracking_usage to service_role;
grant execute on function public.get_customer_tracking_quota(uuid, integer) to service_role;
grant execute on function public.reserve_customer_tracking_shipment(uuid, text, integer) to service_role;
