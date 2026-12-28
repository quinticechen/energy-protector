-- "Don't recommend channel" has no API. A Chrome extension does it in a browser where the viewer is
-- signed in to YouTube. It holds a token that can only read this work and report on it.

alter table public.viewer_consents add column allow_hide boolean not null default false;
alter table public.cleanup_actions drop constraint cleanup_actions_kind_check;
-- 'hide': told YouTube not to recommend the channel. target_id is the channel.
alter table public.cleanup_actions add constraint cleanup_actions_kind_check check (kind in ('dislike', 'unsubscribe', 'hide'));

create table public.extension_tokens (
  -- One browser per viewer; connecting another replaces it.
  viewer_id uuid primary key references public.viewers (id) on delete cascade,
  -- SHA-256 of the token; the token itself is not stored.
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  -- When a run last ended, and how: 'ok' or why it could not work.
  reported_at timestamptz,
  status text check (status in ('ok', 'signed_out', 'wrong_account', 'youtube_changed', 'failed'))
);
alter table public.extension_tokens enable row level security;
revoke all on public.extension_tokens from anon, authenticated;
grant select (viewer_id, created_at, reported_at, status) on public.extension_tokens to authenticated;
create policy "managers select" on public.extension_tokens for select to authenticated using (viewer_id in (select public.my_viewer_ids()));

-- ---------------------------------------------------------------- what is open

-- Confirmed 不推薦 channels that are not whitelisted. Runs with the caller's rights.
create function public.junk_channels(p_viewer_id uuid)
returns table (channel_id text)
language sql
stable
set search_path = ''
as $$
  select a.channel_id from public.ai_channels a
  where a.viewer_id = p_viewer_id and a.is_ai and not a.needs_review
    and not exists (select 1 from public.sources s where s.viewer_id = p_viewer_id and s.youtube_id = a.channel_id and s.enabled);
$$;
revoke execute on function public.junk_channels(uuid) from public, anon;
grant execute on function public.junk_channels(uuid) to authenticated, service_role;

-- As before, and 'hide'.
create or replace function public.open_cleanup(p_viewer_id uuid)
returns table (kind text, target_id text, channel_id text, watched_at timestamptz)
language sql
stable
set search_path = ''
as $$
  with junk as materialized (
    select j.channel_id from public.junk_channels(p_viewer_id) j
  ), work as (
    select 'hide' as kind, j.channel_id as target_id, j.channel_id, null::timestamptz as watched_at from junk j
    union all
    select 'unsubscribe', s.youtube_id, s.youtube_id, null
    from public.sources s join junk j on j.channel_id = s.youtube_id
    where s.viewer_id = p_viewer_id and s.kind = 'channel' and s.subscribed
    union all
    select 'dislike', h.video_id, min(h.channel_id), max(h.watched_at)
    from public.watch_history h join junk j on j.channel_id = h.channel_id
    where h.viewer_id = p_viewer_id
    group by h.video_id
  )
  select w.kind, w.target_id, w.channel_id, w.watched_at from work w
  where not exists (
    select 1 from public.cleanup_actions c where c.viewer_id = p_viewer_id and c.kind = w.kind and c.target_id = w.target_id
  );
$$;

-- As before; 'hide' is the extension's work and uses no API quota.
create or replace function public.next_cleanup(p_viewer_id uuid, p_daily_limit integer)
returns table (kind text, target_id text, channel_id text)
language sql
stable
set search_path = ''
as $$
  select o.kind, o.target_id, o.channel_id
  from public.viewer_consents c
  join public.viewers v on v.id = c.viewer_id and v.youtube_linked_at is not null
  cross join lateral public.open_cleanup(c.viewer_id) o
  where c.viewer_id = p_viewer_id and c.ended_at is null
    and case o.kind when 'dislike' then c.allow_dislike when 'unsubscribe' then c.allow_unsubscribe else false end
  order by o.kind desc, o.watched_at desc, o.target_id
  limit greatest(0, p_daily_limit - (
    select count(*) from public.cleanup_actions a
    where a.kind <> 'hide' and a.created_at >= date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'
  ));
$$;

drop function public.get_cleanup_status(uuid);
create function public.get_cleanup_status(p_viewer_id uuid)
returns table (
  allow_dislike boolean, allow_unsubscribe boolean, allow_hide boolean, agreed_at timestamptz,
  open_dislikes integer, open_unsubscribes integer, open_hides integer,
  disliked integer, unsubscribed integer, hidden integer,
  extension_connected_at timestamptz, extension_reported_at timestamptz, extension_status text
)
language sql
stable
set search_path = ''
as $$
  select coalesce(c.allow_dislike, false), coalesce(c.allow_unsubscribe, false), coalesce(c.allow_hide, false), c.agreed_at,
    o.dislikes, o.unsubscribes, o.hides, d.dislikes, d.unsubscribes, d.hides, e.created_at, e.reported_at, e.status
  from public.viewers v
  left join public.viewer_consents c on c.viewer_id = v.id and c.ended_at is null and v.youtube_linked_at is not null
  left join public.extension_tokens e on e.viewer_id = v.id
  cross join lateral (
    select (count(*) filter (where w.kind = 'dislike'))::integer as dislikes, (count(*) filter (where w.kind = 'unsubscribe'))::integer as unsubscribes,
      (count(*) filter (where w.kind = 'hide'))::integer as hides
    from public.open_cleanup(v.id) w
  ) o
  cross join lateral (
    select (count(*) filter (where a.kind = 'dislike'))::integer as dislikes, (count(*) filter (where a.kind = 'unsubscribe'))::integer as unsubscribes,
      (count(*) filter (where a.kind = 'hide'))::integer as hides
    from public.cleanup_actions a where a.viewer_id = v.id and a.result = 'done'
  ) d
  where v.id = p_viewer_id;
$$;
revoke execute on function public.get_cleanup_status(uuid) from public, anon;
grant execute on function public.get_cleanup_status(uuid) to authenticated;

-- ---------------------------------------------------------------- the extension's token

create function public.issue_extension_token(p_viewer_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Two random UUIDs: 244 random bits.
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not exists (
    select 1 from public.viewer_consents c join public.viewers v on v.id = c.viewer_id and v.youtube_linked_at is not null
    where c.viewer_id = p_viewer_id and c.ended_at is null and c.allow_hide
  ) then raise exception 'no_consent'; end if;
  insert into public.extension_tokens (viewer_id, token_hash) values (p_viewer_id, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'))
  on conflict (viewer_id) do update set token_hash = excluded.token_hash, created_at = now(), reported_at = null, status = null;
  return v_token;
end;
$$;
revoke execute on function public.issue_extension_token(uuid) from public, anon, authenticated;
grant execute on function public.issue_extension_token(uuid) to service_role;

-- For owners who set up the extension on the viewer's computer.
create function public.create_extension_token(p_viewer_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_viewer_id not in (select public.my_owned_viewer_ids()) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return public.issue_extension_token(p_viewer_id);
end;
$$;
revoke execute on function public.create_extension_token(uuid) from public, anon;
grant execute on function public.create_extension_token(uuid) to authenticated;

-- Whose token it is; null if it is wrong or replaced, or the consent has ended.
create function public.extension_viewer(p_token text)
returns uuid
language sql
stable
set search_path = ''
as $$
  select e.viewer_id from public.extension_tokens e
  join public.viewers v on v.id = e.viewer_id and v.youtube_linked_at is not null
  join public.viewer_consents c on c.viewer_id = e.viewer_id and c.ended_at is null and c.allow_hide
  where e.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;

-- Which account it must be, and each open channel with its three last watched videos, most watched first:
-- YouTube offers "don't recommend" on the videos it suggests next to one of them. Null for a bad token.
create function public.get_extension_work(p_token text)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with viewer as materialized (
    select v.id, v.name, v.youtube_channel_id from public.viewers v where v.id = public.extension_viewer(p_token)
  ), open as materialized (
    select o.channel_id from viewer v cross join lateral public.open_cleanup(v.id) o where o.kind = 'hide'
  ), videos as (
    select h.channel_id, h.video_id, count(*) as views, row_number() over (partition by h.channel_id order by max(h.watched_at) desc, h.video_id) as position
    from public.watch_history h
    where h.viewer_id = (select id from viewer) and h.channel_id in (select channel_id from open)
    group by h.channel_id, h.video_id
  ), channels as (
    select o.channel_id, coalesce(sum(x.views), 0) as views,
      coalesce(jsonb_agg(x.video_id order by x.position) filter (where x.position <= 3), '[]') as video_ids
    from open o left join videos x on x.channel_id = o.channel_id
    group by o.channel_id
  )
  select jsonb_build_object('viewerName', v.name, 'accountId', v.youtube_channel_id, 'channels', (
    select coalesce(jsonb_agg(jsonb_build_object('channelId', c.channel_id, 'videoIds', c.video_ids) order by c.views desc, c.channel_id), '[]') from channels c
  ))
  from viewer v;
$$;

-- False for a bad token. Only channels that are open can be recorded.
create function public.record_extension_hide(p_token text, p_channel_id text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_viewer uuid := public.extension_viewer(p_token);
begin
  if v_viewer is null then return false; end if;
  insert into public.cleanup_actions (viewer_id, kind, target_id, channel_id, result)
  select v_viewer, 'hide', j.channel_id, j.channel_id, 'done' from public.junk_channels(v_viewer) j where j.channel_id = p_channel_id
  on conflict do nothing;
  return true;
end;
$$;

create function public.report_extension_run(p_token text, p_status text)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  update public.extension_tokens set reported_at = now(), status = p_status where viewer_id = public.extension_viewer(p_token);
  return found;
end;
$$;
revoke execute on function public.extension_viewer(text), public.get_extension_work(text), public.record_extension_hide(text, text), public.report_extension_run(text, text) from public, anon, authenticated;
grant execute on function public.extension_viewer(text), public.get_extension_work(text), public.record_extension_hide(text, text), public.report_extension_run(text, text) to service_role;

-- ---------------------------------------------------------------- consent

-- As before, and disconnects the extension.
create or replace function public.stop_cleanup(p_viewer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_viewer_id not in (select public.my_owned_viewer_ids()) then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.viewer_consents set ended_at = now() where viewer_id = p_viewer_id and ended_at is null;
  delete from public.extension_tokens where viewer_id = p_viewer_id;
end;
$$;

create or replace function public.unlink_youtube(p_viewer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_viewer_id not in (select public.my_owned_viewer_ids()) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from vault.secrets where name = 'youtube:' || p_viewer_id;
  update public.viewers set youtube_linked_at = null where id = p_viewer_id;
  update public.viewer_consents set ended_at = now() where viewer_id = p_viewer_id and ended_at is null;
  delete from public.extension_tokens where viewer_id = p_viewer_id;
end;
$$;

-- As before, with the third permission.
create or replace function public.link_youtube(p_viewer_id uuid, p_token text, p_client text, p_channel_id text, p_channel_title text, p_consent jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_viewer public.viewers;
  v_name text := 'youtube:' || p_viewer_id;
  v_secret uuid;
begin
  select * into v_viewer from public.viewers where id = p_viewer_id for update;
  if not found then raise exception 'unknown_viewer'; end if;
  if exists (select 1 from public.viewers where youtube_channel_id = p_channel_id and youtube_linked_at is not null and id <> p_viewer_id) then
    raise exception 'channel_in_use';
  end if;
  if v_viewer.youtube_channel_id <> p_channel_id then
    if v_viewer.youtube_linked_at is not null then raise exception 'different_channel'; end if;
    -- These belong to the previous channel; the next run starts again on the new one.
    delete from public.managed_playlists where viewer_id = p_viewer_id;
    delete from public.cleanup_actions where viewer_id = p_viewer_id;
  end if;

  update public.viewers
  set youtube_channel_id = p_channel_id, youtube_channel_title = p_channel_title, youtube_client = p_client, youtube_linked_at = now()
  where id = p_viewer_id;
  if p_consent is not null then
    update public.viewer_consents set ended_at = now() where viewer_id = p_viewer_id and ended_at is null;
    insert into public.viewer_consents (viewer_id, version, allow_dislike, allow_unsubscribe, allow_hide, given_through, requested_by)
    values (p_viewer_id, p_consent ->> 'version', (p_consent ->> 'dislike')::boolean, (p_consent ->> 'unsubscribe')::boolean,
      coalesce((p_consent ->> 'hide')::boolean, false), p_consent ->> 'givenThrough', p_consent ->> 'requestedBy');
  end if;
  delete from public.youtube_invites where viewer_id = p_viewer_id;
  select id into v_secret from vault.secrets where name = v_name;
  if v_secret is null then perform vault.create_secret(p_token, v_name);
  else perform vault.update_secret(v_secret, p_token);
  end if;
end;
$$;
