-- A link the owner sends to the viewer, who then authorizes their own YouTube account without
-- signing in to this app.

create table public.youtube_invites (
  -- One open invitation per viewer; a new one replaces it.
  viewer_id uuid primary key references public.viewers (id) on delete cascade,
  -- SHA-256 of the token in the link; the token itself is not stored.
  token_hash text not null unique,
  -- Shown to the viewer, so they know who is asking.
  invited_by text not null,
  expires_at timestamptz not null
);
alter table public.youtube_invites enable row level security;
revoke all on public.youtube_invites from anon, authenticated;

create function public.create_youtube_invite(p_viewer_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Two random UUIDs: 244 random bits.
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if p_viewer_id not in (select public.my_owned_viewer_ids()) then raise exception 'not_allowed' using errcode = '42501'; end if;
  insert into public.youtube_invites (viewer_id, token_hash, invited_by, expires_at)
  values (p_viewer_id, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), lower(auth.jwt() ->> 'email'), now() + interval '7 days')
  on conflict (viewer_id) do update
  set token_hash = excluded.token_hash, invited_by = excluded.invited_by, expires_at = excluded.expires_at;
  return v_token;
end;
$$;
revoke execute on function public.create_youtube_invite(uuid) from public, anon;
grant execute on function public.create_youtube_invite(uuid) to authenticated;

-- No row when the link is wrong, expired, used, or its sender no longer owns the viewer.
create function public.get_youtube_invite(p_token text)
returns table (viewer_id uuid, viewer_name text, invited_by text)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.name, i.invited_by
  from public.youtube_invites i
  join public.viewers v on v.id = i.viewer_id
  join public.viewer_managers m on m.viewer_id = i.viewer_id and m.email = i.invited_by and m.role = 'owner'
  where i.token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex') and i.expires_at > now();
$$;
revoke execute on function public.get_youtube_invite(text) from public, anon, authenticated;
grant execute on function public.get_youtube_invite(text) to service_role;

-- As before, and linking also uses up the open invitation.
create or replace function public.link_youtube(p_viewer_id uuid, p_token text, p_client text, p_channel_id text, p_channel_title text)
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
  delete from public.youtube_invites where viewer_id = p_viewer_id;
  select id into v_secret from vault.secrets where name = v_name;
  if v_secret is null then perform vault.create_secret(p_token, v_name);
  else perform vault.update_secret(v_secret, p_token);
  end if;
end;
$$;
