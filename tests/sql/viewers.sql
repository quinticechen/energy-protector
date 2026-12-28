-- Access rules and label functions with two viewers. Every line of the result must be ok.
\set ON_ERROR_STOP 1
begin;
create temp table results (step text, ok boolean);
grant all on results to authenticated, service_role;
create function pg_temp.sign_in(p_email text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('email', p_email, 'role', 'authenticated')::text, true);
$$;
-- Runs a statement that must fail with this message or error code.
create function pg_temp.refused(p_step text, p_sql text, p_error text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into results values (p_step, false);
exception when others then
  insert into results values (p_step || case when sqlerrm like '%' || p_error || '%' or sqlstate = p_error then '' else ' got: ' || sqlerrm end,
    sqlerrm like '%' || p_error || '%' or sqlstate = p_error);
end;
$$;

select id as parents from public.viewers \gset
insert into results select 'admins became owners', exists (select 1 from public.viewer_managers where email = 'boss@example.com' and role = 'owner');
insert into results select 'old rows belong to the first viewer', (select count(*) from public.sources where viewer_id = :'parents') = 3;

set local role authenticated;
select pg_temp.sign_in('BOSS@example.com');
update public.topics set description = 'd' where slug = 'travel';
select public.create_viewer(' Me ', :'parents') as me \gset
insert into results select 'owner sees both viewers', (select count(*) from public.viewers) = 2;
insert into results select 'labels copied, channels not', (select description from public.topics where viewer_id = :'me' and slug = 'travel') = 'd'
  and not exists (select 1 from public.sources where viewer_id = :'me');
insert into public.viewer_managers (viewer_id, email) values (:'parents', 'sis@example.com');
select pg_temp.refused('emails are stored lower case', format('insert into public.viewer_managers (viewer_id, email) values (%L, %L)', :'parents', 'Sis2@example.com'), '23514');

-- The same channel, label and view for both viewers.
select public.set_channel_label(:'me', 'UC1', 'one', 'music', null);
select public.set_channel_label(:'me', 'UC3', 'three', null, 'ai');
insert into public.watch_history (viewer_id, watched_at, video_id, title) select :'me', watched_at, video_id, title from public.watch_history;
insert into results select 'same channel, different labels',
  (select string_agg(topic_slug, ',' order by topic_slug) from public.sources where youtube_id = 'UC1') = 'music,travel';
select pg_temp.refused('no labels of another viewer', format('insert into public.sources (viewer_id, kind, youtube_id, title, topic_slug, enabled) values (%L, ''channel'', ''UC9'', ''x'', ''nope'', false)', :'me'), '23503');
select pg_temp.refused('rows cannot move', format('update public.sources set viewer_id = %L where youtube_id = ''UC2''', :'me'), 'cannot move');
select pg_temp.refused('last owner stays', format('delete from public.viewer_managers where viewer_id = %L and role = ''owner''', :'parents'), 'last_owner');
select pg_temp.refused('last owner keeps the role', format('update public.viewer_managers set role = ''manager'' where viewer_id = %L and role = ''owner''', :'parents'), 'last_owner');
select pg_temp.refused('tokens are not readable', format('select public.get_youtube_token(%L)', :'me'), '42501');

-- A manager of the parents only.
select pg_temp.sign_in('sis@example.com');
insert into results select 'manager sees one viewer', (select array_agg(id) from public.viewers) = array[:'parents'::uuid];
insert into results select 'and only its watched channels', public.get_watched_channels(:'me') = '[]'::jsonb
  and not exists (select 1 from public.get_history_overview(:'me')) and exists (select 1 from public.get_history_overview(:'parents'));
insert into results select 'manager sees only that data', (select count(*) from public.watch_history) = 1
  and not exists (select 1 from public.sources where viewer_id <> :'parents') and (select count(*) from public.videos) = 1
  and not exists (select 1 from public.topics where viewer_id <> :'parents') and not exists (select 1 from public.ai_channels where viewer_id <> :'parents')
  and not exists (select 1 from public.excluded_labels where viewer_id <> :'parents') and (select count(*) from public.filter_settings) = 1
  and (select count(*) from public.daily_pick_details) = 1 and not exists (select 1 from public.label_history where viewer_id <> :'parents')
  and not exists (select 1 from public.label_definition_history where viewer_id <> :'parents');
update public.sources set title = 'edited' where youtube_id = 'UC2';
insert into results select 'manager edits', (select title from public.sources where youtube_id = 'UC2') = 'edited';
select pg_temp.refused('manager cannot write elsewhere', format('select public.set_channel_label(%L, ''UC8'', ''x'', ''music'', null)', :'me'), '42501');
select pg_temp.refused('manager cannot add history elsewhere', format('insert into public.watch_history (viewer_id, watched_at, video_id, title) values (%L, now(), ''z'', ''z'')', :'me'), '42501');
select pg_temp.refused('manager cannot invite', format('insert into public.viewer_managers (viewer_id, email) values (%L, ''x@example.com'')', :'parents'), '42501');
select pg_temp.refused('manager cannot join another viewer', format('insert into public.viewer_managers (viewer_id, email, role) values (%L, ''sis@example.com'', ''owner'')', :'me'), '42501');
select pg_temp.refused('manager cannot create viewers', 'select public.create_viewer(''x'')', '42501');
select pg_temp.refused('manager cannot delete the viewer', format('select public.delete_viewer(%L)', :'parents'), '42501');
update public.viewer_managers set role = 'owner' where email = 'sis@example.com';
update public.viewers set name = 'hacked';
insert into results select 'manager cannot promote or rename', (select role from public.viewer_managers where email = 'sis@example.com') = 'manager'
  and not exists (select 1 from public.viewers where name = 'hacked');
delete from public.viewer_managers where email = 'sis@example.com';
insert into results select 'manager can leave', not exists (select 1 from public.viewers);

select pg_temp.sign_in('stranger@example.com');
insert into results select 'strangers see nothing', not exists (select 1 from public.viewers) and not exists (select 1 from public.viewer_managers)
  and not exists (select 1 from public.sources) and not exists (select 1 from public.watch_history) and not exists (select 1 from public.videos);

reset role;
insert into public.watch_history (viewer_id, watched_at, video_id, title, channel_id, channel_name)
select :'me', timestamptz '2026-01-01' + n * interval '1 day', 'v' || n, 'title ' || n / 2, 'UCmany', case when n = 10 then 'New name' else 'Old name' end from generate_series(1, 10) n;
insert into public.watch_history (viewer_id, watched_at, video_id, title, channel_id) values (:'me', now(), 'w', 'w', 'UConce');
insert into results select 'watched channels: views, newest name and distinct newest titles',
  jsonb_array_length(c) = 2 and c -> 0 ->> 'channelId' = 'UCmany' and (c -> 0 ->> 'count')::int = 10 and c -> 0 ->> 'name' = 'New name' and c -> 1 ->> 'name' = 'UConce'
  and c -> 0 -> 'samples' = '[{"videoId": "v10", "title": "title 5"}, {"videoId": "v9", "title": "title 4"}, {"videoId": "v7", "title": "title 3"}, {"videoId": "v5", "title": "title 2"}]'
  from (select public.get_watched_channels(:'me') c) x;
delete from public.watch_history where channel_id in ('UCmany', 'UConce');

-- Service role: suggestions and tokens stay with their viewer.
set local role service_role;
select set_config('request.jwt.claims', '', true);
insert into results select 'suggestion saved for one viewer', (select array_agg(x) from public.suggest_channel_labels(:'me',
  '[{"channel_id":"UC2","title":"two","label":"news","confidence":"low","reason":"r","expected_label":null,"expected_state":"none"}]', 'm', 'b') x) = array['UC2'];
insert into results select 'the other viewer is unchanged', (select topic_slug from public.sources where viewer_id = :'parents' and youtube_id = 'UC2') = 'health';
select public.link_youtube(:'me', 'token-1', 'web', 'UCme', 'My channel');
select public.link_youtube(:'me', 'token-2', 'web', 'UCme', 'My channel');
create function pg_temp.link_error(p_viewer uuid, p_channel text) returns text language plpgsql as $$
begin perform public.link_youtube(p_viewer, 'x', 'web', p_channel, 'x'); return null; exception when others then return sqlerrm; end $$;
insert into results select 'channel of another viewer refused', pg_temp.link_error(:'parents', 'UCme') = 'channel_in_use';
insert into results select 'wrong account refused', pg_temp.link_error(:'me', 'UCother') = 'different_channel' and public.get_youtube_token(:'me') = 'token-2';
insert into results select 'token replaced', public.get_youtube_token(:'me') = 'token-2' and public.get_youtube_token(:'parents') is null;
reset role;
set constraints all immediate;
set constraints all deferred;
insert into results select 'history per viewer', (select count(distinct viewer_id) from public.label_history where channel_id = 'UC1') = 2;

set local role authenticated;
select pg_temp.sign_in('nobody@example.com');
create function pg_temp.unlink_error(p_viewer uuid) returns text language plpgsql as $$
begin perform public.forget_youtube(p_viewer); return null; exception when others then return sqlerrm; end $$;
insert into results select 'only youtube-link may unlink', pg_temp.unlink_error(:'me') like 'permission denied%';
select pg_temp.sign_in('boss@example.com');
reset role;
select public.forget_youtube(:'me');
insert into results select 'unlink forgets the token', public.get_youtube_token(:'me') is null and (select youtube_linked_at is null from public.viewers where id = :'me');
select public.link_youtube(:'me', 'token-3', 'web', 'UCme', 'My channel');
insert into public.managed_playlists (viewer_id, key, youtube_playlist_id, title) values (:'me', 'daily', 'PLold', 'x');
select public.link_youtube(:'me', 'token-3b', 'web', 'UCme', 'My channel');
insert into results select 'same channel keeps its playlists', exists (select 1 from public.managed_playlists where viewer_id = :'me' and youtube_playlist_id = 'PLold');
select public.forget_youtube(:'me');
select public.link_youtube(:'me', 'token-4', 'web', 'UCother', 'Other');
insert into results select 'new channel starts new playlists', not exists (select 1 from public.managed_playlists where viewer_id = :'me');

-- Invitation links.
create function pg_temp.invite_error(p_viewer uuid) returns text language plpgsql as $$
begin perform public.create_youtube_invite(p_viewer); return null; exception when others then return sqlerrm; end $$;
set local role authenticated;
select pg_temp.sign_in('nobody@example.com');
insert into results select 'stranger cannot invite', pg_temp.invite_error(:'me') = 'not_allowed';
select pg_temp.sign_in('boss@example.com');
select public.create_youtube_invite(:'me') as old_invite \gset
select public.create_youtube_invite(:'me') as invite \gset
insert into results select 'invites are not readable', not has_table_privilege('authenticated', 'public.youtube_invites', 'select')
  and not has_function_privilege('authenticated', 'public.get_youtube_invite(text)', 'execute')
  and not has_function_privilege('anon', 'public.create_youtube_invite(uuid)', 'execute');
reset role;
insert into results select 'invite names viewer and sender', (select viewer_id = :'me' and invited_by = 'boss@example.com' from public.get_youtube_invite(:'invite'));
insert into results select 'new invite replaces the old', not exists (select 1 from public.get_youtube_invite(:'old_invite'));
update public.youtube_invites set expires_at = now() - interval '1 second';
insert into results select 'expired invite refused', not exists (select 1 from public.get_youtube_invite(:'invite'));
update public.youtube_invites set expires_at = now() + interval '1 day';
select public.link_youtube(:'me', 'token-5', 'web', 'UCother', 'Other');
insert into results select 'invite works once', not exists (select 1 from public.get_youtube_invite(:'invite'));
set local role authenticated;
select public.create_viewer('Defaults') as defaults \gset
insert into results select 'built-in labels', (select count(*) from public.topics where viewer_id = :'defaults') = 10
  and (select count(*) from public.filter_settings where viewer_id = :'defaults') = 1;
select public.delete_viewer(:'me');
reset role;
update public.viewers set ai_monthly_limit = 40 where id = :'parents';
insert into public.ai_usage (viewer_id, email, step, model, channels, created_at) values (:'parents', 'boss@example.com', 'label', 'm', 30, public.ai_month_start() - interval '1 second');
insert into results select 'AI allowance is booked', public.reserve_ai_usage(:'parents', 'boss@example.com', 'label', 'm', 25) is not null;
insert into results select 'AI allowance is limited', public.reserve_ai_usage(:'parents', 'boss@example.com', 'label', 'm', 25) is null
  and public.reserve_ai_usage(:'defaults', 'boss@example.com', 'label', 'm', 25) is not null;
insert into public.ai_unlimited_accounts values ('free@example.com');
insert into results select 'unlimited account passes the limit', public.reserve_ai_usage(:'parents', 'Free@example.com', 'label', 'm', 500) is not null;
insert into results select 'it does not free other managers', public.reserve_ai_usage(:'parents', 'boss@example.com', 'label', 'm', 16) is null;
insert into results select 'nor use up their allowance', public.reserve_ai_usage(:'parents', 'boss@example.com', 'label', 'm', 15) is not null;
insert into results select 'last month and unlimited use do not count', public.ai_counted_usage(:'parents') = 40;
insert into results select 'managers cannot exempt themselves', not has_table_privilege('authenticated', 'public.ai_unlimited_accounts', 'insert')
  and not has_table_privilege('authenticated', 'public.ai_unlimited_accounts', 'select');
insert into results select 'managers cannot book usage', not has_function_privilege('authenticated', 'public.reserve_ai_usage(uuid,text,text,text,integer)', 'execute')
  and not has_table_privilege('authenticated', 'public.ai_usage', 'insert');
insert into results select 'managers cannot raise the limit', not has_column_privilege('authenticated', 'public.viewers', 'ai_monthly_limit', 'update');
set local role authenticated;
insert into results select 'managers see the allowance', (select not unlimited and monthly_limit = 200 and used = 25 and resets_at > now() from public.get_ai_allowance(:'defaults'));
set local "request.jwt.claims" to '{"email":"stranger@example.com"}';
insert into results select 'strangers see no allowance', not exists (select 1 from public.get_ai_allowance(:'defaults'));
reset role;
insert into results select 'previews are for functions only', not has_table_privilege('authenticated', 'public.channel_previews', 'select')
  and has_table_privilege('service_role', 'public.channel_previews', 'insert');
set constraints all immediate;
insert into results select 'viewer deleted with token', not exists (select 1 from public.sources where viewer_id = :'me')
  and not exists (select 1 from public.label_history where viewer_id = :'me') and not exists (select 1 from vault.secrets where name = 'youtube:' || :'me')
  and (select count(*) from public.sources where viewer_id = :'parents') = 3;

\pset format unaligned
\pset tuples_only on
select case when ok then 'ok   ' else 'FAIL ' end || step from results order by ok nulls first;
rollback;
