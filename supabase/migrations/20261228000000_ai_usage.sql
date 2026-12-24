-- What the in-app AI labelling used, per viewer. Limits the cost now; a paid plan can raise the limit later.
create table public.ai_usage (
  id bigint generated always as identity primary key,
  viewer_id uuid not null references public.viewers (id) on delete cascade,
  created_at timestamptz not null default now(),
  -- Who pressed the button.
  email text not null,
  step text not null check (step in ('propose', 'label')),
  model text not null,
  -- Channels sent to the model; 0 when the request failed.
  channels integer not null check (channels >= 0),
  input_tokens integer not null default 0,
  output_tokens integer not null default 0
);
create index ai_usage_viewer_idx on public.ai_usage (viewer_id, created_at);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
grant select on public.ai_usage to authenticated;
create policy "managers read" on public.ai_usage for select to authenticated
  using (viewer_id in (select public.my_viewer_ids()));

-- Books the channels before the model is called, so parallel requests cannot pass the limit together.
-- Returns null when this month's allowance is used up.
create function public.reserve_ai_usage(p_viewer_id uuid, p_email text, p_step text, p_model text, p_channels integer, p_monthly_limit integer)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
begin
  perform 1 from public.viewers where id = p_viewer_id for update;
  if (
    select coalesce(sum(channels), 0) + p_channels from public.ai_usage
    where viewer_id = p_viewer_id and created_at >= date_trunc('month', now())
  ) > p_monthly_limit then
    return null;
  end if;
  insert into public.ai_usage (viewer_id, email, step, model, channels)
  values (p_viewer_id, p_email, p_step, p_model, p_channels)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.reserve_ai_usage(uuid, text, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.reserve_ai_usage(uuid, text, text, text, integer, integer) to service_role;
