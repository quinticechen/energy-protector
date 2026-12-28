-- The Chrome extension's token. Every line of the result must be ok.
\set ON_ERROR_STOP 1
begin;
create temp table results (step text, ok boolean);
grant all on results to authenticated, service_role;
create function pg_temp.sign_in(p_email text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('email', p_email, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.token_error(p_viewer uuid) returns text language plpgsql as $$
begin perform public.create_extension_token(p_viewer); return null; exception when others then return sqlerrm; end $$;

set local role authenticated;
select pg_temp.sign_in('boss@example.com');
select public.create_viewer('Me') as me \gset
insert into public.viewer_managers (viewer_id, email) values (:'me', 'sis@example.com');
insert into public.ai_channels (viewer_id, channel_id, is_ai, needs_review) values
  (:'me', 'junk', true, false), (:'me', 'more', true, false), (:'me', 'unwatched', true, false), (:'me', 'suggested', true, true);
insert into public.watch_history (viewer_id, watched_at, video_id, title, channel_id) values
  (:'me', '2026-01-01', 'j1', 'x', 'junk'), (:'me', '2026-01-01', 'm1', 'x', 'more'), (:'me', '2026-01-04', 'm1', 'x', 'more'),
  (:'me', '2026-01-02', 'm2', 'x', 'more'), (:'me', '2026-01-03', 'm3', 'x', 'more'), (:'me', '2026-01-01', 'm4', 'x', 'more');
reset role;
update public.watch_history set channel_name = 'More' where channel_id = 'more';
insert into public.sources (viewer_id, kind, youtube_id, title, enabled) values (:'me', 'channel', 'unwatched', 'From sources', false);
select public.link_youtube(:'me', 'token', 'web', 'UCme', 'My channel', '{"version":"v1","dislike":true,"unsubscribe":true,"givenThrough":"owner","requestedBy":"boss@example.com"}');
set local role authenticated;
insert into results select 'a consent without it gives no token', pg_temp.token_error(:'me') = 'no_consent';
reset role;
select public.link_youtube(:'me', 'token', 'web', 'UCme', 'My channel', '{"version":"v1","dislike":false,"unsubscribe":false,"hide":true,"givenThrough":"owner","requestedBy":"boss@example.com"}');
insert into results select 'the API job does not do this work', not exists (select 1 from public.next_cleanup(:'me', 40));
set local role authenticated;
select pg_temp.sign_in('sis@example.com');
insert into results select 'only owners get a token', pg_temp.token_error(:'me') = 'not_allowed';
select pg_temp.sign_in('boss@example.com');
select public.create_extension_token(:'me') as old_token \gset
insert into results select 'a token nobody used is no connection', (select extension_connected_at is null from public.get_cleanup_status(:'me'));
reset role;
insert into results select 'the first use connects', public.get_extension_work(:'old_token') is not null;
set local role authenticated;
insert into results select 'and is shown', (select extension_connected_at is not null from public.get_cleanup_status(:'me'));
select public.create_extension_token(:'me') as token \gset
reset role;
insert into results select 'the old connection works until the new token is used', public.report_extension_run(:'old_token', 'ok', 3, 1) and public.get_extension_work(:'old_token') is not null;
set local role authenticated;
insert into results select 'what the run did is shown', (select extension_checked = 3 and extension_hidden = 1 from public.get_cleanup_status(:'me'));
insert into results select 'managers cannot read the hash or use the token functions', not has_column_privilege('authenticated', 'public.extension_tokens', 'token_hash', 'select')
  and not has_function_privilege('authenticated', 'public.issue_extension_token(uuid)', 'execute') and not has_function_privilege('authenticated', 'public.get_extension_work(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.record_extension_hide(text,text)', 'execute') and not has_function_privilege('anon', 'public.create_extension_token(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.extension_viewer(text)', 'execute') and not has_function_privilege('authenticated', 'public.report_extension_run(text,text,integer,integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.end_extension(text)', 'execute');

reset role;
set local role service_role;
insert into results select 'work: most watched first, three newest videos, the account to expect', public.get_extension_work(:'token') = jsonb_build_object('viewerId', :'me',
  'viewerName', 'Me', 'accountId', 'UCme', 'accountTitle', 'My channel', 'channels', '[{"channelId":"more","title":"More","videoIds":["m1","m3","m2"]},
  {"channelId":"junk","title":"junk","videoIds":["j1"]},{"channelId":"unwatched","title":"From sources","videoIds":[]}]'::jsonb);
insert into results select 'a replaced or wrong token gets nothing', public.get_extension_work(:'old_token') is null and public.get_extension_work('') is null
  and not public.record_extension_hide(:'old_token', 'junk') and not public.report_extension_run('x', 'ok');
insert into results select 'records an open channel, twice without error', public.record_extension_hide(:'token', 'more') and public.record_extension_hide(:'token', 'more');
insert into results select 'but no other channel', public.record_extension_hide(:'token', 'suggested') and (select count(*) from public.cleanup_actions where viewer_id = :'me') = 1;
insert into results select 'report', public.report_extension_run(:'token', 'wrong_account');
reset role;
insert into results select 'hiding uses no API quota', (select count(*) = 0 from public.next_cleanup(:'me', 1));
update public.viewer_consents set allow_dislike = true where viewer_id = :'me' and ended_at is null;
insert into results select 'so the API job keeps its whole limit', (select count(*) = 1 from public.next_cleanup(:'me', 1));
set local role authenticated;
insert into results select 'status', (select allow_hide and open_hides = 2 and hidden = 1 and extension_connected_at is not null and extension_reported_at is not null and extension_status = 'wrong_account'
  from public.get_cleanup_status(:'me'));
select pg_temp.sign_in('stranger@example.com');
insert into results select 'strangers see no extension', not exists (select 1 from public.extension_tokens);
select pg_temp.sign_in('boss@example.com');
select public.stop_cleanup(:'me');
reset role;
insert into results select 'stopping ends the token', public.get_extension_work(:'token') is null and not exists (select 1 from public.extension_tokens where viewer_id = :'me');
select public.link_youtube(:'me', 'token', 'web', 'UCme', 'My channel', '{"version":"v1","dislike":false,"unsubscribe":false,"hide":true,"givenThrough":"owner","requestedBy":"boss@example.com"}');
select public.issue_extension_token(:'me') as token \gset
select public.get_extension_work(:'token') is not null as used \gset
insert into results select 'connected again', :'used'::boolean;
select public.link_youtube(:'me', 'token', 'web', 'UCme', 'My channel', '{"version":"v1","dislike":true,"unsubscribe":true,"hide":false,"givenThrough":"owner","requestedBy":"boss@example.com"}');
insert into results select 'a new consent without it ends the token', public.get_extension_work(:'token') is null;
select public.end_extension('wrong');
insert into results select 'a wrong token disconnects nothing', exists (select 1 from public.extension_tokens where viewer_id = :'me');
select public.end_extension(:'token');
insert into results select 'the extension can disconnect itself', not exists (select 1 from public.extension_tokens where viewer_id = :'me');

\pset format unaligned
\pset tuples_only on
select case when ok then 'ok   ' else 'FAIL ' end || step from results order by ok nulls first;
rollback;
