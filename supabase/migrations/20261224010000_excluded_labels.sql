-- Labels for channels that must not be recommended, e.g. kinds of AI content.
-- They only describe what the parents watch. They live apart from topics, which the daily
-- job turns into playlists, so an excluded label can never become a playlist.

create table public.excluded_labels (
  -- 'ai' or 'x-…', so a slug can never be mistaken for a topic's.
  slug text primary key check (slug = 'ai' or slug like 'x-%'),
  name text not null unique,
  description text not null default '',
  sort int not null default 0
);

insert into public.excluded_labels (slug, name, sort) values ('ai', 'AI 內容', 0);

alter table public.excluded_labels enable row level security;
revoke all on public.excluded_labels from anon, authenticated;
grant select, insert, update, delete on public.excluded_labels to authenticated;
create policy "admins read excluded labels" on public.excluded_labels for select to authenticated using ((select public.is_admin()));
create policy "admins insert excluded labels" on public.excluded_labels for insert to authenticated with check ((select public.is_admin()));
create policy "admins update excluded labels" on public.excluded_labels for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
-- 'ai' is the default of ai_channels.label_slug, so it stays.
create policy "admins delete excluded labels" on public.excluded_labels for delete to authenticated
  using ((select public.is_admin()) and slug <> 'ai');

-- Which excluded label the channel has; it has no meaning when is_ai is false.
alter table public.ai_channels
  add column label_slug text not null default 'ai' references public.excluded_labels (slug);

-- An admin's decision on one channel: a topic, an excluded label, or (neither) no label.
drop function public.set_channel_label(text, text, text, boolean);
create function public.set_channel_label(p_channel_id text, p_title text, p_topic_slug text, p_excluded_slug text)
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
    insert into public.sources (kind, youtube_id, title, topic_slug, enabled, origin, subscribed)
    values ('channel', p_channel_id, p_title, p_topic_slug, false, 'manual', false)
    on conflict (youtube_id) do update set topic_slug = excluded.topic_slug, needs_review = false;
  else
    -- An enabled channel must keep its topic.
    update public.sources set topic_slug = null, needs_review = false
    where youtube_id = p_channel_id and kind = 'channel' and not enabled;
  end if;

  insert into public.ai_channels (channel_id, is_ai, label_slug)
  values (p_channel_id, p_excluded_slug is not null, coalesce(p_excluded_slug, 'ai'))
  on conflict (channel_id) do update
    set is_ai = excluded.is_ai, label_slug = excluded.label_slug, needs_review = false;
end;
$$;

revoke execute on function public.set_channel_label(text, text, text, text) from public, anon;
grant execute on function public.set_channel_label(text, text, text, text) to authenticated;
