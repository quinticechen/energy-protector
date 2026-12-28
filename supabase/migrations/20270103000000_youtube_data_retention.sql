-- YouTube's API policy: stored YouTube data is refreshed or deleted within 30 days, and goes when the permission is withdrawn.

-- ---------------------------------------------------------------- when data was last read

-- Rows from before this migration count as due, so the next runs refresh them long before they expire.
alter table public.sources add column refreshed_at timestamptz not null default now() - interval '8 days';
alter table public.sources alter column refreshed_at set default now();
create index sources_refreshed_idx on public.sources (viewer_id, refreshed_at);
create index videos_fetched_idx on public.videos (fetched_at);

-- When Google first refused the stored token: the viewer withdrew the permission, or it ran out.
alter table public.viewers add column youtube_denied_at timestamptz;

-- ---------------------------------------------------------------- picks keep their topic

-- The topic used to be looked up through `videos`, whose old rows now go.
alter table public.daily_picks
  add column topic_slug text,
  add constraint daily_picks_topic_fkey foreign key (viewer_id, topic_slug) references public.topics (viewer_id, slug)
    on update cascade on delete set null (topic_slug);

create or replace view public.daily_pick_details with (security_invoker = on) as
select p.viewer_id, p.picked_on, p.video_id, coalesce(s.topic_slug, p.topic_slug) as topic_slug
from public.daily_picks p
left join lateral (
  select src.topic_slug
  from public.videos v
  join public.sources src on src.id = v.source_id
  where v.youtube_id = p.video_id and src.viewer_id = p.viewer_id and src.kind = 'channel'
  order by src.created_at, src.id
  limit 1
) s on true;

-- ---------------------------------------------------------------- refresh

-- p_sources: [{ "id", "title", "thumbnail_url" }], just read from YouTube.
create function public.refresh_sources(p_viewer_id uuid, p_sources jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.sources s
  set title = r.title, thumbnail_url = r.thumbnail_url, refreshed_at = now()
  from jsonb_to_recordset(p_sources) as r (id uuid, title text, thumbnail_url text)
  where s.id = r.id and s.viewer_id = p_viewer_id;
$$;

-- Whether Google accepted the stored token. Keeps the time of the first refusal since linking.
-- p_channel_title: the name of the viewer's own channel, if it was just read.
create function public.record_youtube_access(p_viewer_id uuid, p_denied boolean, p_channel_title text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.viewers
  set youtube_denied_at = case when not p_denied then null when youtube_denied_at > youtube_linked_at then youtube_denied_at else now() end,
    youtube_channel_title = coalesce(p_channel_title, youtube_channel_title)
  where id = p_viewer_id and youtube_linked_at is not null;
$$;

-- ---------------------------------------------------------------- forget

-- Deletes the token and everything read from or done on the viewer's YouTube account. Stays: what the managers
-- decided (labels, whitelist), the imported watch history, and the record of what the viewer agreed to.
-- The caller revokes the token at Google first (`youtube-link`).
create function public.forget_youtube(p_viewer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.viewers where id = p_viewer_id for update;
  delete from vault.secrets where name = 'youtube:' || p_viewer_id;
  update public.viewers
  set youtube_linked_at = null, youtube_channel_id = null, youtube_channel_title = null, youtube_denied_at = null
  where id = p_viewer_id;
  update public.viewer_consents set ended_at = now() where viewer_id = p_viewer_id and ended_at is null;
  delete from public.extension_tokens where viewer_id = p_viewer_id;
  delete from public.managed_playlists where viewer_id = p_viewer_id;
  delete from public.daily_picks where viewer_id = p_viewer_id;
  delete from public.cleanup_actions where viewer_id = p_viewer_id;
  delete from public.sync_runs where viewer_id = p_viewer_id;
  delete from public.videos v using public.sources s where s.id = v.source_id and s.viewer_id = p_viewer_id;
  -- Subscriptions nobody labelled go. Labelled ones stay as the managers' own choice, no longer known as subscriptions.
  delete from public.sources s
  where s.viewer_id = p_viewer_id and s.origin = 'subscription' and s.topic_slug is null and not s.enabled
    and not exists (select 1 from public.ai_channels a where a.viewer_id = s.viewer_id and a.channel_id = s.youtube_id);
  update public.sources set origin = 'manual', subscribed = false
  where viewer_id = p_viewer_id and (origin = 'subscription' or subscribed);
end;
$$;

-- Unlinking now goes through `youtube-link`, which can reach Google.
drop function public.unlink_youtube(uuid);

-- ---------------------------------------------------------------- expire

-- Called every day, so 29 days here means never older than 30.
create function public.purge_expired_youtube_data()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expired timestamptz := now() - interval '29 days';
  v_viewer uuid;
begin
  -- A withdrawn permission: 30 days to delete, counted from a refusal that a run may notice a day late.
  for v_viewer in
    select id from public.viewers
    where youtube_denied_at > youtube_linked_at and youtube_denied_at < now() - interval '25 days'
  loop
    perform public.forget_youtube(v_viewer);
  end loop;

  update public.daily_picks p
  set topic_slug = d.topic_slug
  from public.daily_pick_details d
  where d.viewer_id = p.viewer_id and d.picked_on = p.picked_on and d.video_id = p.video_id
    and p.topic_slug is distinct from d.topic_slug;
  delete from public.videos where fetched_at < v_expired;
  delete from public.channel_previews where fetched_at < v_expired;
  -- Their summaries name channels and playlists.
  delete from public.sync_runs where started_at < v_expired;
  -- Channels YouTube no longer returns, and those of unlinked viewers. The label stays; the name returns with the next refresh.
  update public.sources set title = youtube_id, thumbnail_url = null
  where refreshed_at < v_expired and (title <> youtube_id or thumbnail_url is not null);
end;
$$;

revoke execute on function public.refresh_sources(uuid, jsonb), public.record_youtube_access(uuid, boolean, text),
  public.forget_youtube(uuid), public.purge_expired_youtube_data() from public, anon, authenticated;
grant execute on function public.refresh_sources(uuid, jsonb), public.record_youtube_access(uuid, boolean, text),
  public.forget_youtube(uuid), public.purge_expired_youtube_data() to service_role;
