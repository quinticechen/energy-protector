-- Why a label was suggested, how sure the suggestion was, and why an admin changed it.

create table public.label_suggestions (
  id bigint generated always as identity primary key,
  channel_id text not null,
  created_at timestamptz not null default now(),
  -- A topic or excluded label slug.
  label text not null,
  confidence text not null check (confidence in ('high', 'medium', 'low')),
  reason text not null,
  -- What made the suggestion and in which run, to compare versions.
  model text not null,
  batch text not null
);
create index label_suggestions_channel_idx on public.label_suggestions (channel_id, id desc);

create table public.label_change_reasons (
  id bigint generated always as identity primary key,
  channel_id text not null,
  created_at timestamptz not null default now(),
  from_label text,
  to_label text,
  reason text not null check (reason in ('ai_made', 'not_ai', 'low_value', 'useful', 'wrong_topic', 'mixed'))
);

alter table public.label_suggestions enable row level security;
alter table public.label_change_reasons enable row level security;
revoke all on public.label_suggestions, public.label_change_reasons from anon, authenticated;
grant select on public.label_suggestions to authenticated;
grant select, insert on public.label_change_reasons to authenticated;
create policy "admins read label suggestions" on public.label_suggestions for select to authenticated using ((select public.is_admin()));
create policy "admins read label change reasons" on public.label_change_reasons for select to authenticated using ((select public.is_admin()));
create policy "admins insert label change reasons" on public.label_change_reasons for insert to authenticated with check ((select public.is_admin()));

create view public.latest_label_suggestions with (security_invoker = true) as
select distinct on (channel_id) channel_id, label, confidence, reason, model, batch, created_at
from public.label_suggestions order by channel_id, id desc;
revoke all on public.latest_label_suggestions from anon, authenticated;
grant select on public.latest_label_suggestions to authenticated;

-- Stores suggestions and returns the channels saved. Each item carries the label and state it
-- was based on; a channel an admin changed in the meantime, or whitelisted, is left alone.
create function public.suggest_channel_labels(p_items jsonb, p_model text, p_batch text)
returns setof text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_item record;
  v_now record;
begin
  for v_item in
    select * from jsonb_to_recordset(p_items) as x(
      channel_id text, title text, label text, confidence text, reason text, expected_label text, expected_state text
    )
  loop
    select * into v_now from public.channel_label_state(v_item.channel_id);
    if v_now.whitelisted or (v_now.label, v_now.state) is distinct from (v_item.expected_label, v_item.expected_state) then
      continue;
    end if;

    if exists (select 1 from public.excluded_labels e where e.slug = v_item.label) then
      update public.sources set topic_slug = null, needs_review = false
      where youtube_id = v_item.channel_id and kind = 'channel';
      insert into public.ai_channels (channel_id, is_ai, label_slug, needs_review)
      values (v_item.channel_id, true, v_item.label, true)
      on conflict (channel_id) do update set is_ai = true, label_slug = excluded.label_slug, needs_review = true;
    else
      insert into public.sources (kind, youtube_id, title, topic_slug, enabled, origin, subscribed, needs_review)
      values ('channel', v_item.channel_id, v_item.title, v_item.label, false, 'manual', false, true)
      on conflict (youtube_id) do update set topic_slug = excluded.topic_slug, needs_review = true;
      update public.ai_channels set is_ai = false, label_slug = 'ai', needs_review = false
      where channel_id = v_item.channel_id;
    end if;

    insert into public.label_suggestions (channel_id, label, confidence, reason, model, batch)
    values (v_item.channel_id, v_item.label, v_item.confidence, v_item.reason, p_model, p_batch);
    return next v_item.channel_id;
  end loop;
end;
$$;
revoke execute on function public.suggest_channel_labels(jsonb, text, text) from public, anon, authenticated;
grant execute on function public.suggest_channel_labels(jsonb, text, text) to service_role;
grant execute on function public.channel_label_state(text) to service_role;
