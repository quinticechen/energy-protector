-- The site shows truthfully whether an extension is connected, and what its last run did.

alter table public.extension_tokens
  -- A token handed out but not used yet. Until the extension uses it, an earlier connection keeps working.
  add column pending_hash text unique,
  alter column token_hash drop not null,
  add constraint extension_tokens_has_token check (token_hash is not null or pending_hash is not null),
  -- Null until the extension used its token; managers cannot read the hash itself.
  add column connected_at timestamptz,
  -- Of the last run: channels looked for, and channels hidden.
  add column checked integer check (checked >= 0),
  add column hidden integer check (hidden >= 0);
update public.extension_tokens set connected_at = created_at;
grant select (connected_at, checked, hidden) on public.extension_tokens to authenticated;

create or replace function public.issue_extension_token(p_viewer_id uuid)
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
  insert into public.extension_tokens (viewer_id, pending_hash) values (p_viewer_id, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'))
  on conflict (viewer_id) do update set pending_hash = excluded.pending_hash;
  return v_token;
end;
$$;

create or replace function public.extension_viewer(p_token text)
returns uuid
language sql
stable
set search_path = ''
as $$
  select e.viewer_id from public.extension_tokens e
  join public.viewers v on v.id = e.viewer_id and v.youtube_linked_at is not null
  join public.viewer_consents c on c.viewer_id = e.viewer_id and c.ended_at is null and c.allow_hide
  where encode(sha256(convert_to(p_token, 'UTF8')), 'hex') in (e.token_hash, e.pending_hash);
$$;

-- As before, with names to show. The first use of a new token makes it the connection and ends the earlier one.
drop function public.get_extension_work(text);
create function public.get_extension_work(p_token text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_viewer uuid := public.extension_viewer(p_token);
begin
  if v_viewer is null then return null; end if;
  update public.extension_tokens
  set token_hash = pending_hash, pending_hash = null, connected_at = now(), reported_at = null, status = null, checked = null, hidden = null
  where viewer_id = v_viewer and pending_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');

  return (
    with open as materialized (
      select o.channel_id from public.open_cleanup(v_viewer) o where o.kind = 'hide'
    ), videos as (
      select h.channel_id, h.video_id, max(h.channel_name) as name, count(*) as views,
        row_number() over (partition by h.channel_id order by max(h.watched_at) desc, h.video_id) as position
      from public.watch_history h
      where h.viewer_id = v_viewer and h.channel_id in (select channel_id from open)
      group by h.channel_id, h.video_id
    ), channels as (
      select o.channel_id, coalesce(sum(x.views), 0) as views,
        coalesce(max(s.title), max(x.name) filter (where x.position = 1), o.channel_id) as title,
        coalesce(jsonb_agg(x.video_id order by x.position) filter (where x.position <= 3), '[]') as video_ids
      from open o
      left join videos x on x.channel_id = o.channel_id
      left join public.sources s on s.viewer_id = v_viewer and s.youtube_id = o.channel_id and s.title <> s.youtube_id
      group by o.channel_id
    )
    select jsonb_build_object('viewerId', v.id, 'viewerName', v.name, 'accountId', v.youtube_channel_id, 'accountTitle', v.youtube_channel_title, 'channels', (
      select coalesce(jsonb_agg(jsonb_build_object('channelId', c.channel_id, 'title', c.title, 'videoIds', c.video_ids) order by c.views desc, c.channel_id), '[]') from channels c
    ))
    from public.viewers v where v.id = v_viewer
  );
end;
$$;

drop function public.report_extension_run(text, text);
create function public.report_extension_run(p_token text, p_status text, p_checked integer default null, p_hidden integer default null)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  update public.extension_tokens set reported_at = now(), status = p_status, checked = p_checked, hidden = p_hidden
  where viewer_id = public.extension_viewer(p_token);
  return found;
end;
$$;

-- Disconnected in the extension itself.
create function public.end_extension(p_token text)
returns void
language sql
set search_path = ''
as $$
  delete from public.extension_tokens where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
$$;
revoke execute on function public.get_extension_work(text), public.report_extension_run(text, text, integer, integer), public.end_extension(text) from public, anon, authenticated;
grant execute on function public.get_extension_work(text), public.report_extension_run(text, text, integer, integer), public.end_extension(text) to service_role;

-- As before; a token that was never used is no connection. Adds what the last run did.
drop function public.get_cleanup_status(uuid);
create function public.get_cleanup_status(p_viewer_id uuid)
returns table (
  allow_dislike boolean, allow_unsubscribe boolean, allow_hide boolean, agreed_at timestamptz,
  open_dislikes integer, open_unsubscribes integer, open_hides integer,
  disliked integer, unsubscribed integer, hidden integer,
  extension_connected_at timestamptz, extension_reported_at timestamptz, extension_status text, extension_checked integer, extension_hidden integer
)
language sql
stable
set search_path = ''
as $$
  select coalesce(c.allow_dislike, false), coalesce(c.allow_unsubscribe, false), coalesce(c.allow_hide, false), c.agreed_at,
    o.dislikes, o.unsubscribes, o.hides, d.dislikes, d.unsubscribes, d.hides, e.connected_at, e.reported_at, e.status, e.checked, e.hidden
  from public.viewers v
  left join public.viewer_consents c on c.viewer_id = v.id and c.ended_at is null and v.youtube_linked_at is not null
  left join public.extension_tokens e on e.viewer_id = v.id and e.connected_at is not null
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
