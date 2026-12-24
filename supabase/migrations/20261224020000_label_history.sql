-- An append-only record of every label change, to learn from the admin's corrections.
-- Triggers write it, so a change counts no matter which page or tool made it.

create table public.label_history (
  id bigint generated always as identity primary key,
  channel_id text not null,
  changed_at timestamptz not null default now(),
  -- 'admin': signed in to the UI. 'service': the CLI or an Edge Function (add-source included).
  -- 'baseline': the state when recording began.
  changed_by text not null check (changed_by in ('admin', 'service', 'baseline')),
  -- A topic or excluded label slug. Not a foreign key: history outlives a deleted label.
  label text,
  -- none: no label and nobody decided. A confirmed null label means "no label".
  state text not null check (state in ('none', 'suggested', 'confirmed')),
  whitelisted boolean not null
);
create index label_history_channel_idx on public.label_history (channel_id, id desc);

-- What each label meant over time: a decision can only be judged by the wording of its day.
create table public.label_definition_history (
  id bigint generated always as identity primary key,
  slug text not null,
  excluded boolean not null,
  changed_at timestamptz not null default now(),
  name text not null,
  description text not null,
  deleted boolean not null default false
);
create index label_definition_history_slug_idx on public.label_definition_history (slug, id desc);

alter table public.label_history enable row level security;
alter table public.label_definition_history enable row level security;
revoke all on public.label_history, public.label_definition_history from anon, authenticated;
grant select on public.label_history, public.label_definition_history to authenticated;
create policy "admins read label history" on public.label_history for select to authenticated using ((select public.is_admin()));
create policy "admins read label definition history" on public.label_definition_history for select to authenticated using ((select public.is_admin()));

-- A channel's label as the UI shows it; same precedence as labelOf() in _shared/labels.ts.
create function public.channel_label_state(p_channel_id text)
returns table (label text, state text, whitelisted boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select
    case when s.enabled then s.topic_slug when a.is_ai then a.label_slug else s.topic_slug end,
    case
      when s.enabled then 'confirmed'
      when a.is_ai then case when a.needs_review then 'suggested' else 'confirmed' end
      when s.topic_slug is not null then case when s.needs_review then 'suggested' else 'confirmed' end
      when a.channel_id is not null then 'confirmed'
      else 'none'
    end,
    coalesce(s.enabled, false)
  from (select p_channel_id as channel_id) c
  left join public.sources s on s.youtube_id = c.channel_id and s.kind = 'channel'
  left join public.ai_channels a on a.channel_id = c.channel_id;
$$;

create function public.record_label_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_channel text;
  v_now record;
  v_last record;
begin
  if tg_table_name = 'sources' then
    if v_row ->> 'kind' <> 'channel' then return null; end if;
    v_channel := v_row ->> 'youtube_id';
  else
    v_channel := v_row ->> 'channel_id';
  end if;

  select * into v_now from public.channel_label_state(v_channel);
  select h.label, h.state, h.whitelisted into v_last
  from public.label_history h where h.channel_id = v_channel order by h.id desc limit 1;

  if not found and v_now.state = 'none' then return null; end if;
  if found and (v_last.label, v_last.state, v_last.whitelisted) is not distinct from (v_now.label, v_now.state, v_now.whitelisted) then
    return null;
  end if;

  insert into public.label_history (channel_id, changed_by, label, state, whitelisted)
  values (v_channel, case when auth.jwt() ->> 'email' is null then 'service' else 'admin' end, v_now.label, v_now.state, v_now.whitelisted);
  return null;
end;
$$;

-- Deferred to the end of the transaction: one decision can touch both tables but is one change.
create constraint trigger sources_label_history after insert or update or delete on public.sources
  deferrable initially deferred for each row execute function public.record_label_change();
create constraint trigger ai_channels_label_history after insert or update or delete on public.ai_channels
  deferrable initially deferred for each row execute function public.record_label_change();

create function public.record_label_definition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (old.slug, old.name, old.description) is not distinct from (new.slug, new.name, new.description) then
    return null;
  end if;
  if tg_op = 'DELETE' then
    insert into public.label_definition_history (slug, excluded, name, description, deleted)
    values (old.slug, tg_table_name = 'excluded_labels', old.name, old.description, true);
  else
    insert into public.label_definition_history (slug, excluded, name, description)
    values (new.slug, tg_table_name = 'excluded_labels', new.name, new.description);
  end if;
  return null;
end;
$$;

create trigger topics_definition_history after insert or update or delete on public.topics
  for each row execute function public.record_label_definition();
create trigger excluded_labels_definition_history after insert or update or delete on public.excluded_labels
  for each row execute function public.record_label_definition();

revoke execute on function public.channel_label_state(text), public.record_label_change(), public.record_label_definition()
  from public, anon, authenticated;

-- Each suggestion an admin settled, and whether it was right.
create view public.label_reviews with (security_invoker = true) as
select channel_id, suggested_at, suggested_label, reviewed_at, final_label,
  suggested_label is not distinct from final_label as accepted
from (
  select channel_id, state, label as final_label, changed_at as reviewed_at,
    lag(state) over w as previous_state,
    lag(label) over w as suggested_label,
    lag(changed_at) over w as suggested_at
  from public.label_history
  window w as (partition by channel_id order by id)
) changes
where previous_state = 'suggested' and state <> 'suggested';
revoke all on public.label_reviews from anon, authenticated;
grant select on public.label_reviews to authenticated;

-- Where recording starts.
insert into public.label_history (channel_id, changed_by, label, state, whitelisted)
select c.channel_id, 'baseline', l.label, l.state, l.whitelisted
from (
  select youtube_id as channel_id from public.sources where kind = 'channel'
  union
  select channel_id from public.ai_channels
) c
cross join lateral public.channel_label_state(c.channel_id) l
where l.state <> 'none';

insert into public.label_definition_history (slug, excluded, name, description)
select slug, false, name, description from public.topics
union all
select slug, true, name, description from public.excluded_labels;
