-- The parents' YouTube watch history, imported by an admin from Google Takeout,
-- and the channels an admin marked as AI content. Private: admins only.

create table public.watch_history (
  watched_at timestamptz not null,
  video_id text not null,
  title text not null,
  -- Null when Takeout has no channel, e.g. for removed or private videos.
  channel_id text,
  channel_name text,
  imported_at timestamptz not null default now(),
  -- Importing an overlapping export again adds only the new views.
  primary key (watched_at, video_id)
);

create table public.ai_channels (
  channel_id text primary key,
  created_at timestamptz not null default now()
);

alter table public.watch_history enable row level security;
alter table public.ai_channels enable row level security;

revoke all on public.watch_history, public.ai_channels from anon, authenticated;
grant select, insert, delete on public.watch_history, public.ai_channels to authenticated;

-- (select ...) evaluates is_admin() once per statement instead of once per row.
create policy "admins read watch history" on public.watch_history for select to authenticated using ((select public.is_admin()));
create policy "admins insert watch history" on public.watch_history for insert to authenticated with check ((select public.is_admin()));
create policy "admins delete watch history" on public.watch_history for delete to authenticated using ((select public.is_admin()));
create policy "admins read ai channels" on public.ai_channels for select to authenticated using ((select public.is_admin()));
create policy "admins insert ai channels" on public.ai_channels for insert to authenticated with check ((select public.is_admin()));
create policy "admins delete ai channels" on public.ai_channels for delete to authenticated using ((select public.is_admin()));
