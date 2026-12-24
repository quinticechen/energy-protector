-- Multi-tenancy. A viewer is someone whose YouTube is curated; a manager is a signed-in email.
-- Managers and viewers are many-to-many. Everything except `admins` now belongs to one viewer.

create table public.viewers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_at timestamptz not null default now(),
  -- Set when a YouTube account is linked; the token itself is in Vault.
  youtube_channel_title text,
  youtube_linked_at timestamptz
);

create table public.viewer_managers (
  viewer_id uuid not null references public.viewers (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email like '%_@_%'),
  -- Owners also rename or delete the viewer and choose its managers.
  role text not null default 'manager' check (role in ('owner', 'manager')),
  created_at timestamptz not null default now(),
  primary key (viewer_id, email)
);
create index viewer_managers_email_idx on public.viewer_managers (email);

-- ---------------------------------------------------------------- existing data

-- Everything so far belongs to the parents. A new installation has no admin yet, so there the
-- seeded settings are dropped and the first viewer is created in the UI.
do $$
declare
  v_id uuid := gen_random_uuid();
  v_table text;
  v_policy record;
begin
  if exists (select 1 from public.admins) then
    insert into public.viewers (id, name) values (v_id, '爸媽');
    insert into public.viewer_managers (viewer_id, email, role) select v_id, lower(btrim(email)), 'owner' from public.admins;
  else
    delete from public.topics;
    delete from public.excluded_labels;
    delete from public.filter_settings;
    delete from public.label_definition_history;
  end if;

  foreach v_table in array array[
    'topics', 'excluded_labels', 'filter_settings', 'sources', 'ai_channels', 'managed_playlists', 'daily_picks', 'sync_runs',
    'watch_history', 'label_history', 'label_definition_history', 'label_suggestions', 'label_change_reasons'
  ] loop
    -- A constant default fills existing rows without firing the history triggers.
    execute format('alter table public.%I add column viewer_id uuid not null default %L references public.viewers (id) on delete cascade', v_table, v_id);
    execute format('alter table public.%I alter column viewer_id drop default', v_table);
  end loop;

  -- The old rules gave every admin every row.
  for v_policy in select tablename, policyname from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', v_policy.policyname, v_policy.tablename);
  end loop;
end;
$$;

-- ---------------------------------------------------------------- keys

drop view public.daily_pick_details;
drop view public.label_reviews;
drop view public.latest_label_suggestions;

alter table public.sources drop constraint sources_topic_slug_fkey, drop constraint sources_youtube_id_key;
alter table public.ai_channels drop constraint ai_channels_label_slug_fkey, drop constraint ai_channels_pkey;

drop index public.topics_name_key;
alter table public.topics drop constraint topics_pkey, add primary key (viewer_id, slug), add unique (viewer_id, name);
alter table public.excluded_labels
  drop constraint excluded_labels_pkey, drop constraint excluded_labels_name_key,
  add primary key (viewer_id, slug), add unique (viewer_id, name);

-- The viewer is part of each key, so a channel can only use its own viewer's labels.
alter table public.sources
  add unique (viewer_id, youtube_id),
  add foreign key (viewer_id, topic_slug) references public.topics (viewer_id, slug) on update cascade;
alter table public.ai_channels
  add primary key (viewer_id, channel_id),
  add foreign key (viewer_id, label_slug) references public.excluded_labels (viewer_id, slug);

alter table public.filter_settings drop column id, add primary key (viewer_id);
alter table public.managed_playlists drop constraint managed_playlists_pkey, add primary key (viewer_id, key);
alter table public.daily_picks drop constraint daily_picks_pkey, add primary key (viewer_id, picked_on, video_id);
alter table public.watch_history drop constraint watch_history_pkey, add primary key (viewer_id, watched_at, video_id);

drop index public.sync_runs_started_at_idx, public.label_history_channel_idx, public.label_definition_history_slug_idx, public.label_suggestions_channel_idx;
create index sync_runs_viewer_idx on public.sync_runs (viewer_id, started_at desc);
create index label_history_channel_idx on public.label_history (viewer_id, channel_id, id desc);
create index label_definition_history_slug_idx on public.label_definition_history (viewer_id, slug, id desc);
create index label_suggestions_channel_idx on public.label_suggestions (viewer_id, channel_id, id desc);
create index label_change_reasons_viewer_idx on public.label_change_reasons (viewer_id);

-- ---------------------------------------------------------------- access

-- The viewers the signed-in user manages. Security definer, so the policies do not recurse.
create function public.my_viewer_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select viewer_id from public.viewer_managers where email = lower(auth.jwt() ->> 'email');
$$;

create function public.my_owned_viewer_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select viewer_id from public.viewer_managers where email = lower(auth.jwt() ->> 'email') and role = 'owner';
$$;
revoke execute on function public.my_viewer_ids(), public.my_owned_viewer_ids() from public, anon;
grant execute on function public.my_viewer_ids(), public.my_owned_viewer_ids() to authenticated;

comment on table public.admins is 'Emails that may create viewers. Access to a viewer comes from viewer_managers.';

do $$
declare
  v_rule text[];
  v_mine constant text := 'viewer_id in (select public.my_viewer_ids())';
begin
  foreach v_rule slice 1 in array array[
    ['topics', 'select'], ['topics', 'insert'], ['topics', 'update'], ['topics', 'delete'],
    ['excluded_labels', 'select'], ['excluded_labels', 'insert'], ['excluded_labels', 'update'],
    ['filter_settings', 'select'], ['filter_settings', 'update'],
    ['sources', 'select'], ['sources', 'update'], ['sources', 'delete'],
    ['ai_channels', 'select'], ['ai_channels', 'insert'], ['ai_channels', 'update'], ['ai_channels', 'delete'],
    ['watch_history', 'select'], ['watch_history', 'insert'], ['watch_history', 'delete'],
    ['managed_playlists', 'select'], ['daily_picks', 'select'], ['sync_runs', 'select'],
    ['label_history', 'select'], ['label_definition_history', 'select'], ['label_suggestions', 'select'],
    ['label_change_reasons', 'select'], ['label_change_reasons', 'insert']
  ] loop
    execute format('create policy %I on public.%I for %s to authenticated %s', 'managers ' || v_rule[2], v_rule[1], v_rule[2],
      case v_rule[2]
        when 'insert' then format('with check (%s)', v_mine)
        when 'update' then format('using (%s) with check (%s)', v_mine, v_mine)
        else format('using (%s)', v_mine)
      end);
  end loop;
end;
$$;

-- 'ai' is the default of ai_channels.label_slug, so it stays.
create policy "managers delete" on public.excluded_labels for delete to authenticated
  using (viewer_id in (select public.my_viewer_ids()) and slug <> 'ai');
-- Labelling adds a channel switched off; only add-source and a manager's switch enable one.
create policy "managers insert disabled" on public.sources for insert to authenticated
  with check (viewer_id in (select public.my_viewer_ids()) and not enabled);
create policy "managers select" on public.videos for select to authenticated
  using (source_id in (select s.id from public.sources s where s.viewer_id in (select public.my_viewer_ids())));

-- A row never moves to another viewer.
create function public.keep_viewer()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.viewer_id is distinct from old.viewer_id then raise exception 'A row cannot move to another viewer'; end if;
  return new;
end;
$$;
create trigger topics_keep_viewer before update of viewer_id on public.topics for each row execute function public.keep_viewer();
create trigger excluded_labels_keep_viewer before update of viewer_id on public.excluded_labels for each row execute function public.keep_viewer();
create trigger filter_settings_keep_viewer before update of viewer_id on public.filter_settings for each row execute function public.keep_viewer();
create trigger sources_keep_viewer before update of viewer_id on public.sources for each row execute function public.keep_viewer();
create trigger ai_channels_keep_viewer before update of viewer_id on public.ai_channels for each row execute function public.keep_viewer();
create trigger viewer_managers_keep_viewer before update of viewer_id on public.viewer_managers for each row execute function public.keep_viewer();

alter table public.viewers enable row level security;
alter table public.viewer_managers enable row level security;
revoke all on public.viewers, public.viewer_managers from anon, authenticated;
grant select on public.viewers to authenticated;
grant update (name) on public.viewers to authenticated;
grant select, insert, delete on public.viewer_managers to authenticated;
grant update (role) on public.viewer_managers to authenticated;

create policy "managers select" on public.viewers for select to authenticated using (id in (select public.my_viewer_ids()));
create policy "owners update" on public.viewers for update to authenticated
  using (id in (select public.my_owned_viewer_ids())) with check (id in (select public.my_owned_viewer_ids()));
create policy "managers select" on public.viewer_managers for select to authenticated using (viewer_id in (select public.my_viewer_ids()));
create policy "owners insert" on public.viewer_managers for insert to authenticated with check (viewer_id in (select public.my_owned_viewer_ids()));
create policy "owners update" on public.viewer_managers for update to authenticated
  using (viewer_id in (select public.my_owned_viewer_ids())) with check (viewer_id in (select public.my_owned_viewer_ids()));
-- Anyone may remove themselves.
create policy "owners or self delete" on public.viewer_managers for delete to authenticated
  using (viewer_id in (select public.my_owned_viewer_ids()) or email = lower((select auth.jwt()) ->> 'email'));

-- Without an owner nobody could manage the viewer any more.
create function public.require_viewer_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- The lock makes two owners who leave at the same moment wait for each other.
  perform 1 from public.viewers where id = old.viewer_id for update;
  if found and not exists (select 1 from public.viewer_managers where viewer_id = old.viewer_id and role = 'owner') then
    raise exception 'last_owner' using hint = 'A viewer needs at least one owner.';
  end if;
  return null;
end;
$$;
create trigger viewer_managers_require_owner after update or delete on public.viewer_managers
  for each row execute function public.require_viewer_owner();

-- ---------------------------------------------------------------- creating and deleting a viewer

-- Copies the labels (not the channels) of a viewer the caller manages, or uses the built-in ones.
create function public.create_viewer(p_name text, p_copy_labels_from uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_copy_labels_from is not null and p_copy_labels_from not in (select public.my_viewer_ids()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  insert into public.viewers (name) values (btrim(p_name)) returning id into v_id;
  insert into public.viewer_managers (viewer_id, email, role) values (v_id, lower(auth.jwt() ->> 'email'), 'owner');
  insert into public.filter_settings (viewer_id) values (v_id);

  if p_copy_labels_from is null then
    insert into public.topics (viewer_id, slug, name, sort) values
      (v_id, 'cooking', '料理', 1), (v_id, 'health', '健康', 2), (v_id, 'travel', '旅遊', 3), (v_id, 'history', '歷史', 4),
      (v_id, 'knowledge', '知識科普', 5), (v_id, 'news', '新聞時事', 6), (v_id, 'fortune', '命理', 7),
      (v_id, 'business', '商業財經', 8), (v_id, 'entertainment', '娛樂', 9), (v_id, 'music', '音樂', 10);
    insert into public.excluded_labels (viewer_id, slug, name) values (v_id, 'ai', 'AI 內容');
  else
    insert into public.topics (viewer_id, slug, name, sort, description)
    select v_id, slug, name, sort, description from public.topics where viewer_id = p_copy_labels_from;
    insert into public.excluded_labels (viewer_id, slug, name, sort, description)
    select v_id, slug, name, sort, description from public.excluded_labels where viewer_id = p_copy_labels_from;
  end if;
  return v_id;
end;
$$;

-- Deletes a viewer with everything stored about them. YouTube itself is not touched.
create function public.delete_viewer(p_viewer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_viewer_id not in (select public.my_owned_viewer_ids()) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from vault.secrets where name = 'youtube:' || p_viewer_id;
  -- Before their labels, which they point to.
  delete from public.sources where viewer_id = p_viewer_id;
  delete from public.ai_channels where viewer_id = p_viewer_id;
  delete from public.viewers where id = p_viewer_id;
end;
$$;
revoke execute on function public.create_viewer(text, uuid), public.delete_viewer(uuid) from public, anon;
grant execute on function public.create_viewer(text, uuid), public.delete_viewer(uuid) to authenticated;

-- ---------------------------------------------------------------- YouTube authorization

-- Refresh tokens stay encrypted in Vault; only the Edge Functions and the CLI can use these.
create function public.set_youtube_token(p_viewer_id uuid, p_token text, p_channel_title text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := 'youtube:' || p_viewer_id;
  v_secret uuid;
begin
  update public.viewers set youtube_channel_title = p_channel_title, youtube_linked_at = now() where id = p_viewer_id;
  if not found then raise exception 'unknown viewer'; end if;
  select id into v_secret from vault.secrets where name = v_name;
  if v_secret is null then perform vault.create_secret(p_token, v_name);
  else perform vault.update_secret(v_secret, p_token);
  end if;
end;
$$;

create function public.get_youtube_token(p_viewer_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'youtube:' || p_viewer_id;
$$;
revoke execute on function public.set_youtube_token(uuid, text, text), public.get_youtube_token(uuid) from public, anon, authenticated;
grant execute on function public.set_youtube_token(uuid, text, text), public.get_youtube_token(uuid) to service_role;

-- ---------------------------------------------------------------- label functions, per viewer

drop trigger sources_label_history on public.sources;
drop trigger ai_channels_label_history on public.ai_channels;
drop function public.record_label_change();
drop function public.suggest_channel_labels(jsonb, text, text);
drop function public.set_channel_label(text, text, text, text);
drop function public.channel_label_state(text);

-- A channel's label as the UI shows it; same precedence as labelOf() in _shared/labels.ts.
create function public.channel_label_state(p_viewer_id uuid, p_channel_id text)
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
  left join public.sources s on s.viewer_id = p_viewer_id and s.youtube_id = c.channel_id and s.kind = 'channel'
  left join public.ai_channels a on a.viewer_id = p_viewer_id and a.channel_id = c.channel_id;
$$;
revoke execute on function public.channel_label_state(uuid, text) from public, anon, authenticated;
grant execute on function public.channel_label_state(uuid, text) to service_role;

create function public.record_label_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_viewer uuid := (v_row ->> 'viewer_id')::uuid;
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
  -- The whole viewer was deleted, history included.
  if not exists (select 1 from public.viewers where id = v_viewer) then return null; end if;

  select * into v_now from public.channel_label_state(v_viewer, v_channel);
  select h.label, h.state, h.whitelisted into v_last
  from public.label_history h where h.viewer_id = v_viewer and h.channel_id = v_channel order by h.id desc limit 1;

  if not found and v_now.state = 'none' then return null; end if;
  if found and (v_last.label, v_last.state, v_last.whitelisted) is not distinct from (v_now.label, v_now.state, v_now.whitelisted) then
    return null;
  end if;

  insert into public.label_history (viewer_id, channel_id, changed_by, label, state, whitelisted)
  values (v_viewer, v_channel, case when auth.jwt() ->> 'email' is null then 'service' else 'admin' end, v_now.label, v_now.state, v_now.whitelisted);
  return null;
end;
$$;
revoke execute on function public.record_label_change() from public, anon, authenticated;
create constraint trigger sources_label_history after insert or update or delete on public.sources
  deferrable initially deferred for each row execute function public.record_label_change();
create constraint trigger ai_channels_label_history after insert or update or delete on public.ai_channels
  deferrable initially deferred for each row execute function public.record_label_change();

create or replace function public.record_label_definition()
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
    if exists (select 1 from public.viewers where id = old.viewer_id) then
      insert into public.label_definition_history (viewer_id, slug, excluded, name, description, deleted)
      values (old.viewer_id, old.slug, tg_table_name = 'excluded_labels', old.name, old.description, true);
    end if;
  else
    insert into public.label_definition_history (viewer_id, slug, excluded, name, description)
    values (new.viewer_id, new.slug, tg_table_name = 'excluded_labels', new.name, new.description);
  end if;
  return null;
end;
$$;

-- A manager's decision on one channel: a topic, an excluded label, or (neither) no label.
create function public.set_channel_label(p_viewer_id uuid, p_channel_id text, p_title text, p_topic_slug text, p_excluded_slug text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_excluded_slug is not null and p_topic_slug is not null then
    raise exception 'A channel has either a topic or an excluded label, not both';
  end if;

  if p_topic_slug is not null then
    insert into public.sources (viewer_id, kind, youtube_id, title, topic_slug, enabled, origin, subscribed)
    values (p_viewer_id, 'channel', p_channel_id, p_title, p_topic_slug, false, 'manual', false)
    on conflict (viewer_id, youtube_id) do update set topic_slug = excluded.topic_slug, needs_review = false;
  else
    -- An enabled channel must keep its topic.
    update public.sources set topic_slug = null, needs_review = false
    where viewer_id = p_viewer_id and youtube_id = p_channel_id and kind = 'channel' and not enabled;
  end if;

  insert into public.ai_channels (viewer_id, channel_id, is_ai, label_slug)
  values (p_viewer_id, p_channel_id, p_excluded_slug is not null, coalesce(p_excluded_slug, 'ai'))
  on conflict (viewer_id, channel_id) do update
    set is_ai = excluded.is_ai, label_slug = excluded.label_slug, needs_review = false;
end;
$$;
revoke execute on function public.set_channel_label(uuid, text, text, text, text) from public, anon;
grant execute on function public.set_channel_label(uuid, text, text, text, text) to authenticated;

-- Stores suggestions and returns the channels saved. Each item carries the label and state it
-- was based on; a channel a manager changed in the meantime, or whitelisted, is left alone.
create function public.suggest_channel_labels(p_viewer_id uuid, p_items jsonb, p_model text, p_batch text)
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
    select * into v_now from public.channel_label_state(p_viewer_id, v_item.channel_id);
    if v_now.whitelisted or (v_now.label, v_now.state) is distinct from (v_item.expected_label, v_item.expected_state) then
      continue;
    end if;

    if exists (select 1 from public.excluded_labels e where e.viewer_id = p_viewer_id and e.slug = v_item.label) then
      update public.sources set topic_slug = null, needs_review = false
      where viewer_id = p_viewer_id and youtube_id = v_item.channel_id and kind = 'channel';
      insert into public.ai_channels (viewer_id, channel_id, is_ai, label_slug, needs_review)
      values (p_viewer_id, v_item.channel_id, true, v_item.label, true)
      on conflict (viewer_id, channel_id) do update set is_ai = true, label_slug = excluded.label_slug, needs_review = true;
    else
      insert into public.sources (viewer_id, kind, youtube_id, title, topic_slug, enabled, origin, subscribed, needs_review)
      values (p_viewer_id, 'channel', v_item.channel_id, v_item.title, v_item.label, false, 'manual', false, true)
      on conflict (viewer_id, youtube_id) do update set topic_slug = excluded.topic_slug, needs_review = true;
      update public.ai_channels set is_ai = false, label_slug = 'ai', needs_review = false
      where viewer_id = p_viewer_id and channel_id = v_item.channel_id;
    end if;

    insert into public.label_suggestions (viewer_id, channel_id, label, confidence, reason, model, batch)
    values (p_viewer_id, v_item.channel_id, v_item.label, v_item.confidence, v_item.reason, p_model, p_batch);
    return next v_item.channel_id;
  end loop;
end;
$$;
revoke execute on function public.suggest_channel_labels(uuid, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.suggest_channel_labels(uuid, jsonb, text, text) to service_role;

-- ---------------------------------------------------------------- views

-- security_invoker: the reader's own row level security applies.
create view public.daily_pick_details with (security_invoker = on) as
select p.viewer_id, p.picked_on, p.video_id, s.topic_slug
from public.daily_picks p
left join lateral (
  select src.topic_slug
  from public.videos v
  join public.sources src on src.id = v.source_id
  where v.youtube_id = p.video_id and src.viewer_id = p.viewer_id and src.kind = 'channel'
  order by src.created_at, src.id
  limit 1
) s on true;

-- Each suggestion a manager settled, and whether it was right.
create view public.label_reviews with (security_invoker = on) as
select viewer_id, channel_id, suggested_at, suggested_label, reviewed_at, final_label,
  suggested_label is not distinct from final_label as accepted
from (
  select viewer_id, channel_id, state, label as final_label, changed_at as reviewed_at,
    lag(state) over w as previous_state,
    lag(label) over w as suggested_label,
    lag(changed_at) over w as suggested_at
  from public.label_history
  window w as (partition by viewer_id, channel_id order by id)
) changes
where previous_state = 'suggested' and state <> 'suggested';

create view public.latest_label_suggestions with (security_invoker = on) as
select distinct on (viewer_id, channel_id) viewer_id, channel_id, label, confidence, reason, model, batch, created_at
from public.label_suggestions order by viewer_id, channel_id, id desc;

revoke all on public.daily_pick_details, public.label_reviews, public.latest_label_suggestions from anon, authenticated;
grant select on public.daily_pick_details, public.label_reviews, public.latest_label_suggestions to authenticated;
