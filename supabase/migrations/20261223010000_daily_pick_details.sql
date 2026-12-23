-- Lets admins see which 今日精選 picks were watched, with each pick's topic.

grant select on public.daily_picks to authenticated;
create policy "admins read daily picks" on public.daily_picks for select to authenticated using ((select public.is_admin()));

-- The view looks videos up by ID alone; the primary key starts with source_id.
create index videos_youtube_id_idx on public.videos (youtube_id);

-- security_invoker: the reader's own row level security applies, so only admins get rows.
create view public.daily_pick_details with (security_invoker = on) as
select p.picked_on, p.video_id, s.topic_slug
from public.daily_picks p
left join lateral (
  select src.topic_slug
  from public.videos v
  join public.sources src on src.id = v.source_id
  where v.youtube_id = p.video_id and src.kind = 'channel'
  order by src.created_at, src.id
  limit 1
) s on true;

revoke all on public.daily_pick_details from anon, authenticated;
grant select on public.daily_pick_details to authenticated;
