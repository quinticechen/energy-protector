-- The monthly AI allowance lives in the database, so the usage page and the check share one number.
-- A paid plan raises it per viewer. Managers can read it; only name is updatable on viewers.
alter table public.viewers add column ai_monthly_limit integer not null default 3000 check (ai_monthly_limit >= 0);

-- Months follow Taiwan time, like the rest of the app.
create function public.ai_month_start()
returns timestamptz
language sql
stable
set search_path = ''
as $$ select date_trunc('month', now() at time zone 'Asia/Taipei') at time zone 'Asia/Taipei' $$;

-- Runs with the caller's rights: only managers of the viewer get a row.
create function public.get_ai_allowance(p_viewer_id uuid)
returns table (monthly_limit integer, used integer, month_start timestamptz, resets_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select
    v.ai_monthly_limit,
    (select coalesce(sum(u.channels), 0)::integer from public.ai_usage u where u.viewer_id = v.id and u.created_at >= public.ai_month_start()),
    public.ai_month_start(),
    ((public.ai_month_start() at time zone 'Asia/Taipei') + interval '1 month') at time zone 'Asia/Taipei'
  from public.viewers v
  where v.id = p_viewer_id;
$$;
revoke execute on function public.ai_month_start(), public.get_ai_allowance(uuid) from public, anon;
grant execute on function public.ai_month_start(), public.get_ai_allowance(uuid) to authenticated, service_role;

drop function public.reserve_ai_usage(uuid, text, text, text, integer, integer);
-- Books the channels before the model is called, so parallel requests cannot pass the limit together.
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
  select ai_monthly_limit into v_limit from public.viewers where id = p_viewer_id for update;
  if v_limit is null or (
    select coalesce(sum(channels), 0) + p_channels from public.ai_usage
    where viewer_id = p_viewer_id and created_at >= public.ai_month_start()
  ) > v_limit then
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
