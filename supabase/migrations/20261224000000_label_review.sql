-- Labels: admins can add topics, and labels suggested by Claude wait for an admin's review.

-- What belongs in this topic, written for whoever labels channels.
alter table public.topics add column description text not null default '';
create unique index topics_name_key on public.topics (name);

create policy "admins insert topics" on public.topics for insert to authenticated
  with check ((select public.is_admin()));
-- The foreign key on sources.topic_slug refuses to delete a topic that is in use.
create policy "admins delete topics" on public.topics for delete to authenticated
  using ((select public.is_admin()));

-- true = the label was suggested and no admin has confirmed it yet.
alter table public.sources add column needs_review boolean not null default false;
alter table public.ai_channels
  add column needs_review boolean not null default false,
  -- false = an admin decided the channel is not AI content, so it is not suggested again.
  add column is_ai boolean not null default true;

grant update on public.ai_channels to authenticated;
create policy "admins update ai channels" on public.ai_channels for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- Labelling adds a channel switched off; only add-source and an admin's switch enable one.
create policy "admins insert disabled sources" on public.sources for insert to authenticated
  with check ((select public.is_admin()) and not enabled);

-- An admin's decision on one channel: a topic, AI content, or (neither) no label.
-- Runs with the caller's rights, so the policies above still apply.
create function public.set_channel_label(p_channel_id text, p_title text, p_topic_slug text, p_is_ai boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_is_ai and p_topic_slug is not null then
    raise exception 'A channel is either AI content or has a topic, not both';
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

  insert into public.ai_channels (channel_id, is_ai) values (p_channel_id, p_is_ai)
  on conflict (channel_id) do update set is_ai = excluded.is_ai, needs_review = false;
end;
$$;

revoke execute on function public.set_channel_label(text, text, text, boolean) from public, anon;
grant execute on function public.set_channel_label(text, text, text, boolean) to authenticated;
