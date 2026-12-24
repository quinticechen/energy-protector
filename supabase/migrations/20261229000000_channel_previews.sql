-- Newest uploads of channels nobody has watched yet, so their labels can be reviewed with a preview.
-- Public YouTube data shared by all viewers; a cache that keeps the API quota low.
create table public.channel_previews (
  channel_id text primary key,
  -- [{ "videoId", "title" }], newest first; empty when the channel has no uploads.
  videos jsonb not null check (jsonb_typeof(videos) = 'array'),
  fetched_at timestamptz not null default now()
);
-- Only the Edge Functions use it.
alter table public.channel_previews enable row level security;
revoke all on public.channel_previews from anon, authenticated;
