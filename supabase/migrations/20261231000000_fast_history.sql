-- Viewing history grows to tens of thousands of rows, too many to read for every page.
-- Both functions run with the caller's rights, so managers only see their own viewers.

-- What is stored; no row while the history is empty.
create function public.get_history_overview(p_viewer_id uuid)
returns table (views integer, newest timestamptz, imported_at timestamptz)
language sql
stable
set search_path = ''
as $$
  select count(*)::integer, max(h.watched_at), max(h.imported_at)
  from public.watch_history h
  where h.viewer_id = p_viewer_id
  having count(*) > 0;
$$;

-- Every watched channel with its views and newest videos, most watched first.
-- One JSON value, because the API returns at most 1,000 rows.
create function public.get_watched_channels(p_viewer_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with titles as (
    -- The newest view of each distinct title.
    select h.channel_id, h.title, max(h.watched_at) as watched_at, count(*) as views,
      (array_agg(h.video_id order by h.watched_at desc, h.video_id))[1] as video_id,
      (array_agg(h.channel_name order by h.watched_at desc, h.video_id))[1] as channel_name
    from public.watch_history h
    where h.viewer_id = p_viewer_id and h.channel_id is not null
    group by h.channel_id, h.title
  ), ranked as (
    select t.*, row_number() over (partition by t.channel_id order by t.watched_at desc, t.video_id) as position
    from titles t
  ), channels as (
    select r.channel_id, sum(r.views) as views,
      max(r.channel_name) filter (where r.position = 1) as name,
      jsonb_agg(jsonb_build_object('videoId', r.video_id, 'title', r.title) order by r.position) filter (where r.position <= 4) as samples
    from ranked r
    group by r.channel_id
  )
  select coalesce(
    jsonb_agg(jsonb_build_object('channelId', c.channel_id, 'name', coalesce(c.name, c.channel_id), 'count', c.views, 'samples', c.samples)
      order by c.views desc, c.channel_id),
    '[]'::jsonb)
  from channels c;
$$;

revoke execute on function public.get_history_overview(uuid), public.get_watched_channels(uuid) from public, anon;
grant execute on function public.get_history_overview(uuid), public.get_watched_channels(uuid) to authenticated, service_role;
