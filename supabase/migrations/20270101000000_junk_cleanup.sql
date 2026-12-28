-- Acting on YouTube against channels marked 不推薦: dislike the videos that were watched and
-- unsubscribe. Only with the consent the viewer gave on the page before linking their account.

create table public.viewer_consents (
  id bigint generated always as identity primary key,
  viewer_id uuid not null references public.viewers (id) on delete cascade,
  -- Which text was agreed to (CONSENT_VERSION in _shared/consent.ts).
  version text not null,
  allow_dislike boolean not null,
  allow_unsubscribe boolean not null,
  -- 'invite': through the link sent to the viewer; 'owner': on the device of a signed-in owner.
  given_through text not null check (given_through in ('invite', 'owner')),
  -- The owner who sent the link or was signed in.
  requested_by text not null,
  agreed_at timestamptz not null default now(),
  -- Replaced by a newer consent, stopped by an owner, or ended by unlinking.
  ended_at timestamptz
);
create unique index viewer_consents_active_idx on public.viewer_consents (viewer_id) where ended_at is null;

create table public.cleanup_actions (
  viewer_id uuid not null references public.viewers (id) on delete cascade,
  kind text not null check (kind in ('dislike', 'unsubscribe')),
  -- A video ID for 'dislike', a channel ID for 'unsubscribe'.
  target_id text not null,
  channel_id text not null,
  -- 'skipped': not possible any more, e.g. the video was removed.
  result text not null check (result in ('done', 'skipped')),
  created_at timestamptz not null default now(),
  -- Each thing is done once, so a viewer who subscribes again is left alone.
  primary key (viewer_id, kind, target_id)
);
create index cleanup_actions_created_idx on public.cleanup_actions (created_at);

alter table public.viewer_consents enable row level security;
alter table public.cleanup_actions enable row level security;
revoke all on public.viewer_consents, public.cleanup_actions from anon, authenticated;
grant select on public.viewer_consents, public.cleanup_actions to authenticated;
create policy "managers select" on public.viewer_consents for select to authenticated using (viewer_id in (select public.my_viewer_ids()));
create policy "managers select" on public.cleanup_actions for select to authenticated using (viewer_id in (select public.my_viewer_ids()));

-- What is left to do: confirmed 不推薦 channels that are not whitelisted, minus what was done.
-- Worked out each time, so removing a mark also removes its open work. Ignores consent.
-- Runs with the caller's rights.
create function public.open_cleanup(p_viewer_id uuid)
returns table (kind text, target_id text, channel_id text, watched_at timestamptz)
language sql
stable
set search_path = ''
as $$
  with junk as (
    select a.channel_id from public.ai_channels a
    where a.viewer_id = p_viewer_id and a.is_ai and not a.needs_review
      and not exists (select 1 from public.sources s where s.viewer_id = p_viewer_id and s.youtube_id = a.channel_id and s.enabled)
  ), work as (
    select 'unsubscribe' as kind, s.youtube_id as target_id, s.youtube_id as channel_id, null::timestamptz as watched_at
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
revoke execute on function public.open_cleanup(uuid) from public, anon;
grant execute on function public.open_cleanup(uuid) to authenticated, service_role;

-- The next things the job may do, limited to what the viewer allowed. Unsubscribing comes first,
-- then the most recently watched videos. p_daily_limit is shared by all viewers, like YouTube's
-- quota, and counts from midnight Pacific time, when that quota resets.
create function public.next_cleanup(p_viewer_id uuid, p_daily_limit integer)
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
    and case o.kind when 'dislike' then c.allow_dislike else c.allow_unsubscribe end
  order by o.kind desc, o.watched_at desc, o.target_id
  limit greatest(0, p_daily_limit - (
    select count(*) from public.cleanup_actions a
    where a.created_at >= date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'
  ));
$$;
revoke execute on function public.next_cleanup(uuid, integer) from public, anon, authenticated;
grant execute on function public.next_cleanup(uuid, integer) to service_role;

-- For the UI. No row for viewers the caller does not manage.
create function public.get_cleanup_status(p_viewer_id uuid)
returns table (
  allow_dislike boolean, allow_unsubscribe boolean, agreed_at timestamptz,
  open_dislikes integer, open_unsubscribes integer, disliked integer, unsubscribed integer
)
language sql
stable
set search_path = ''
as $$
  select coalesce(c.allow_dislike, false), coalesce(c.allow_unsubscribe, false), c.agreed_at,
    o.dislikes, o.unsubscribes, d.dislikes, d.unsubscribes
  from public.viewers v
  left join public.viewer_consents c on c.viewer_id = v.id and c.ended_at is null and v.youtube_linked_at is not null
  cross join lateral (
    select (count(*) filter (where w.kind = 'dislike'))::integer as dislikes, (count(*) filter (where w.kind = 'unsubscribe'))::integer as unsubscribes
    from public.open_cleanup(v.id) w
  ) o
  cross join lateral (
    select (count(*) filter (where a.kind = 'dislike'))::integer as dislikes, (count(*) filter (where a.kind = 'unsubscribe'))::integer as unsubscribes
    from public.cleanup_actions a where a.viewer_id = v.id and a.result = 'done'
  ) d
  where v.id = p_viewer_id;
$$;
revoke execute on function public.get_cleanup_status(uuid) from public, anon;
grant execute on function public.get_cleanup_status(uuid) to authenticated;

-- Owners can only take permission away; giving it needs the consent page again.
create function public.stop_cleanup(p_viewer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_viewer_id not in (select public.my_owned_viewer_ids()) then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.viewer_consents set ended_at = now() where viewer_id = p_viewer_id and ended_at is null;
end;
$$;
revoke execute on function public.stop_cleanup(uuid) from public, anon;
grant execute on function public.stop_cleanup(uuid) to authenticated;

-- As before, and stores the consent in the same transaction as the token. Without p_consent (the CLI)
-- an existing consent stays as it is. The old five arguments keep working.
drop function public.link_youtube(uuid, text, text, text, text);
create function public.link_youtube(p_viewer_id uuid, p_token text, p_client text, p_channel_id text, p_channel_title text, p_consent jsonb default null)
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
    insert into public.viewer_consents (viewer_id, version, allow_dislike, allow_unsubscribe, given_through, requested_by)
    values (p_viewer_id, p_consent ->> 'version', (p_consent ->> 'dislike')::boolean, (p_consent ->> 'unsubscribe')::boolean,
      p_consent ->> 'givenThrough', p_consent ->> 'requestedBy');
  end if;
  delete from public.youtube_invites where viewer_id = p_viewer_id;
  select id into v_secret from vault.secrets where name = v_name;
  if v_secret is null then perform vault.create_secret(p_token, v_name);
  else perform vault.update_secret(v_secret, p_token);
  end if;
end;
$$;
revoke execute on function public.link_youtube(uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.link_youtube(uuid, text, text, text, text, jsonb) to service_role;

-- As before, and ends the consent.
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
end;
$$;
