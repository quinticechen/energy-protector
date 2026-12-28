-- YouTube data: refreshed or deleted within 30 days, and gone after unlinking. Every line of the result must be ok.
\set ON_ERROR_STOP 1
begin;
create temp table results (step text, ok boolean);
grant all on results to authenticated, service_role;
create function pg_temp.sign_in(p_email text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('email', p_email, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.error_of(p_sql text) returns text language plpgsql as $$
begin execute p_sql; return null; exception when others then return sqlerrm; end $$;
select id as parents from public.viewers \gset

set local role authenticated;
select pg_temp.sign_in('boss@example.com');
select public.create_viewer('Me') as me \gset
select public.create_viewer('Other') as other \gset
insert into results select 'managers cannot call ' || name, pg_temp.error_of('select public.' || call) like 'permission denied%' from (values
  ('refresh', 'refresh_sources(gen_random_uuid(), ''[]'')'), ('access', 'record_youtube_access(gen_random_uuid(), true)'),
  ('forget', 'forget_youtube(gen_random_uuid())'), ('purge', 'purge_expired_youtube_data()')) c (name, call);
insert into public.ai_channels (viewer_id, channel_id, is_ai, needs_review) values (:'me', 'UCjunk', true, false);
insert into public.watch_history (viewer_id, watched_at, video_id, title, channel_id) values (:'me', '2026-01-01', 'w', 'x', 'UCjunk');
reset role;
select public.link_youtube(:'me', 'token', 'web', 'UCme', 'My channel', '{"version":"v1","dislike":true,"unsubscribe":true,"hide":true,"givenThrough":"owner","requestedBy":"boss@example.com"}');
select public.link_youtube(:'other', 'token', 'web', 'UCother', 'Other channel');
insert into public.sources (viewer_id, kind, youtube_id, title, topic_slug, enabled, origin, subscribed, refreshed_at) values
  (:'me', 'channel', 'UCplain', 'Plain', null, false, 'subscription', true, now()), (:'me', 'channel', 'UCjunk', 'Junk', null, false, 'subscription', true, now()),
  (:'me', 'channel', 'UCgood', 'Good', 'music', true, 'subscription', true, now() - interval '30 days'), (:'me', 'channel', 'UCown', 'Own', null, false, 'manual', false, now()),
  (:'other', 'channel', 'UCplain', 'Plain', null, false, 'subscription', true, now());
update public.sources set thumbnail_url = 'picture' where viewer_id = :'me';
select id as good from public.sources where viewer_id = :'me' and youtube_id = 'UCgood' \gset
select id as others from public.sources where viewer_id = :'other' \gset

-- Refreshing.
select public.refresh_sources(:'me', jsonb_build_array(
  jsonb_build_object('id', :'good', 'title', 'Better', 'thumbnail_url', null), jsonb_build_object('id', :'others', 'title', 'Stolen', 'thumbnail_url', null)));
insert into results select 'refresh saves name, picture and time', title = 'Better' and thumbnail_url is null and refreshed_at = now() from public.sources where id = :'good';
insert into results select 'only for that viewer', title = 'Plain' from public.sources where id = :'others';

-- Expiry.
insert into public.videos (source_id, youtube_id, title, published_at, fetched_at) values
  (:'good', 'old', 'x', now(), now() - interval '30 days'), (:'good', 'new', 'x', now(), now() - interval '28 days'), (:'others', 'o', 'x', now(), now());
insert into public.daily_picks (viewer_id, picked_on, video_id) values (:'me', '2026-01-01', 'old'), (:'me', '2026-01-02', 'new'), (:'me', '2026-01-03', 'unknown');
insert into public.channel_previews (channel_id, videos, fetched_at) values ('a', '[]', now() - interval '30 days'), ('b', '[]', now());
insert into public.sync_runs (viewer_id, trigger, started_at) values (:'me', 'cron', now() - interval '30 days'), (:'me', 'cron', now());
update public.sources set refreshed_at = now() - interval '30 days', thumbnail_url = 'picture' where id = :'good';
select public.purge_expired_youtube_data();
insert into results select 'old videos go, newer ones stay', (select string_agg(youtube_id, ',') from public.videos where source_id = :'good') = 'new';
insert into results select 'a pick keeps its topic without the video', (select string_agg(video_id || ':' || coalesce(topic_slug, '-'), ',' order by picked_on) from public.daily_pick_details where viewer_id = :'me') = 'old:music,new:music,unknown:-';
insert into results select 'old previews go', (select string_agg(channel_id, ',') from public.channel_previews) = 'b';
insert into results select 'old runs go', (select count(*) from public.sync_runs where viewer_id = :'me') = 1;
insert into results select 'a name that was not refreshed goes, the label stays', title = 'UCgood' and thumbnail_url is null and topic_slug = 'music' and enabled from public.sources where id = :'good';
insert into results select 'fresh names stay', (select title from public.sources where viewer_id = :'me' and youtube_id = 'UCown') = 'Own';

-- A withdrawn permission.
select public.record_youtube_access(:'me', false, 'Renamed');
insert into results select 'own channel name is refreshed', youtube_channel_title = 'Renamed' and youtube_denied_at is null from public.viewers where id = :'me';
update public.viewers set youtube_linked_at = now() - interval '60 days', youtube_denied_at = now() - interval '24 days' where id = :'me';
select public.record_youtube_access(:'me', true);
insert into results select 'the first refusal counts', youtube_denied_at = now() - interval '24 days' and youtube_channel_title = 'Renamed' from public.viewers where id = :'me';
select public.purge_expired_youtube_data();
insert into results select 'not forgotten too early', youtube_linked_at is not null from public.viewers where id = :'me';
update public.viewers set youtube_denied_at = now() - interval '26 days', youtube_linked_at = now() where id = :'me';
select public.purge_expired_youtube_data();
insert into results select 'linking again cancels an old refusal', youtube_linked_at is not null from public.viewers where id = :'me';
select public.record_youtube_access(:'me', true);
insert into results select 'a refusal after that counts anew', youtube_denied_at = now() from public.viewers where id = :'me';

insert into public.managed_playlists (viewer_id, key, youtube_playlist_id, title) values (:'me', 'daily', 'PL', 'x'), (:'other', 'daily', 'PLother', 'x');
insert into public.cleanup_actions (viewer_id, kind, target_id, channel_id, result) values (:'me', 'dislike', 'w', 'UCjunk', 'done');
select public.issue_extension_token(:'me');
update public.viewers set youtube_denied_at = now() - interval '26 days', youtube_linked_at = now() - interval '60 days' where id = :'me';
select public.purge_expired_youtube_data();
insert into results select 'forgotten after a lasting refusal', youtube_linked_at is null and youtube_channel_id is null and youtube_channel_title is null and youtube_denied_at is null
  and public.get_youtube_token(:'me') is null from public.viewers where id = :'me';
insert into results select 'nothing from the account is left', not exists (select 1 from public.managed_playlists where viewer_id = :'me')
  and not exists (select 1 from public.daily_picks where viewer_id = :'me') and not exists (select 1 from public.cleanup_actions where viewer_id = :'me')
  and not exists (select 1 from public.sync_runs where viewer_id = :'me') and not exists (select 1 from public.extension_tokens where viewer_id = :'me')
  and not exists (select 1 from public.videos where source_id = :'good');
insert into results select 'unlabelled subscriptions go, decisions stay', string_agg(youtube_id || ':' || origin || ':' || subscribed, ',' order by youtube_id) = 'UCgood:manual:false,UCjunk:manual:false,UCown:manual:false'
  from public.sources where viewer_id = :'me';
insert into results select 'whitelist and marks stay', (select enabled and topic_slug = 'music' from public.sources where id = :'good')
  and exists (select 1 from public.ai_channels where viewer_id = :'me') and exists (select 1 from public.watch_history where viewer_id = :'me');
insert into results select 'the consent is kept as ended', ended_at is not null from public.viewer_consents where viewer_id = :'me';
insert into results select 'the other viewer is untouched', public.get_youtube_token(:'other') = 'token' and exists (select 1 from public.managed_playlists where viewer_id = :'other')
  and exists (select 1 from public.videos where source_id = :'others') and exists (select 1 from public.sources where id = :'others' and subscribed);

\pset format unaligned
\pset tuples_only on
select case when ok then 'ok   ' else 'FAIL ' end || step from results order by ok nulls first;
rollback;
