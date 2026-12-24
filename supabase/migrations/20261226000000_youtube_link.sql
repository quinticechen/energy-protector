-- Link a viewer's YouTube account from the website instead of the command line.

alter table public.viewers
  -- Which YouTube channel the playlists are written to. Kept after unlinking, to recognise it again.
  add column youtube_channel_id text,
  -- Which Google OAuth client issued the refresh token; only that client can use it.
  add column youtube_client text not null default 'desktop' check (youtube_client in ('desktop', 'web'));

-- Two viewers writing to one channel would overwrite each other's playlists.
create unique index viewers_linked_channel_idx on public.viewers (youtube_channel_id) where youtube_linked_at is not null;

drop function public.set_youtube_token(uuid, text, text);

-- Refuses a channel that another viewer uses, and a silent switch to another channel: that is
-- usually someone signing in with the wrong account.
create function public.link_youtube(p_viewer_id uuid, p_token text, p_client text, p_channel_id text, p_channel_title text)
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
    -- These playlists belong to the previous channel; the next run creates new ones.
    delete from public.managed_playlists where viewer_id = p_viewer_id;
  end if;

  update public.viewers
  set youtube_channel_id = p_channel_id, youtube_channel_title = p_channel_title, youtube_client = p_client, youtube_linked_at = now()
  where id = p_viewer_id;
  select id into v_secret from vault.secrets where name = v_name;
  if v_secret is null then perform vault.create_secret(p_token, v_name);
  else perform vault.update_secret(v_secret, p_token);
  end if;
end;
$$;
revoke execute on function public.link_youtube(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.link_youtube(uuid, text, text, text, text) to service_role;

-- Forgets the token. The playlists on YouTube and everything stored about the viewer stay.
create function public.unlink_youtube(p_viewer_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_viewer_id not in (select public.my_owned_viewer_ids()) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from vault.secrets where name = 'youtube:' || p_viewer_id;
  update public.viewers set youtube_linked_at = null where id = p_viewer_id;
end;
$$;
revoke execute on function public.unlink_youtube(uuid) from public, anon;
grant execute on function public.unlink_youtube(uuid) to authenticated;
