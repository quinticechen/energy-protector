-- The monthly AI allowance lives in the database, so the usage page and the check share one number.
-- A paid plan raises it per viewer. Managers can read it; only name is updatable on viewers.
alter table public.viewers add column ai_monthly_limit integer not null default 200 check (ai_monthly_limit >= 0);

-- Months follow Taiwan time, like the rest of the app.
create function public.ai_month_start()
returns timestamptz
language sql
stable
set search_path = ''
as $$ select date_trunc('month', now() at time zone 'Asia/Taipei') at time zone 'Asia/Taipei' $$;

-- Accounts without a limit. What they use does not count against the viewer's allowance either.
-- It follows the person who presses the button, so adding such an account to a viewer frees nobody else.
create table public.ai_unlimited_accounts (
  email text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);
alter table public.ai_unlimited_accounts enable row level security;
revoke all on public.ai_unlimited_accounts from anon, authenticated;

-- What the viewer's non-exempt managers used this month.
create function public.ai_counted_usage(p_viewer_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(u.channels), 0)::integer
  from public.ai_usage u
  where u.viewer_id = p_viewer_id and u.created_at >= public.ai_month_start()
    and not exists (select 1 from public.ai_unlimited_accounts a where a.email = lower(u.email))
$$;

-- The allowance as the signed-in manager sees it; no row for anyone else.
create function public.get_ai_allowance(p_viewer_id uuid)
returns table (unlimited boolean, monthly_limit integer, used integer, month_start timestamptz, resets_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (select 1 from public.ai_unlimited_accounts a where a.email = lower((select auth.jwt()) ->> 'email')),
    v.ai_monthly_limit,
    public.ai_counted_usage(v.id),
    public.ai_month_start(),
    ((public.ai_month_start() at time zone 'Asia/Taipei') + interval '1 month') at time zone 'Asia/Taipei'
  from public.viewers v
  where v.id = p_viewer_id and v.id in (select public.my_viewer_ids());
$$;
revoke execute on function public.ai_month_start(), public.ai_counted_usage(uuid), public.get_ai_allowance(uuid) from public, anon, authenticated;
grant execute on function public.get_ai_allowance(uuid) to authenticated;

drop function public.reserve_ai_usage(uuid, text, text, text, integer, integer);
-- Books the credits before the model is called, so parallel requests cannot pass the limit together.
-- Returns null when this month's allowance is used up.
create function public.reserve_ai_usage(p_viewer_id uuid, p_email text, p_step text, p_model text, p_channels integer)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer;
  v_id bigint;
begin
  select ai_monthly_limit into strict v_limit from public.viewers where id = p_viewer_id for update;
  if not exists (select 1 from public.ai_unlimited_accounts where email = lower(p_email))
    and public.ai_counted_usage(p_viewer_id) + p_channels > v_limit
  then
    return null;
  end if;
  insert into public.ai_usage (viewer_id, email, step, model, channels)
  values (p_viewer_id, p_email, p_step, p_model, p_channels)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.reserve_ai_usage(uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.reserve_ai_usage(uuid, text, text, text, integer) to service_role;
comment on column public.ai_usage.channels is 'Credits: 1 per labelled channel, a fixed number per proposal; 0 when the request failed.';
