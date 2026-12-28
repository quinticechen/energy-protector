-- Consent and the clean-up of 不推薦 channels. Every line of the result must be ok.
\set ON_ERROR_STOP 1
begin;
create temp table results (step text, ok boolean);
grant all on results to authenticated, service_role;
create function pg_temp.sign_in(p_email text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('email', p_email, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.stop_error(p_viewer uuid) returns text language plpgsql as $$
begin perform public.stop_cleanup(p_viewer); return null; exception when others then return sqlerrm; end $$;
create function pg_temp.work(p_viewer uuid, p_limit integer) returns text language sql as $$
  select coalesce(string_agg(kind || ' ' || target_id, ', ' order by n), '') from public.next_cleanup(p_viewer, p_limit) with ordinality t(kind, target_id, channel_id, n);
$$;
select id as parents from public.viewers \gset

set local role authenticated;
select pg_temp.sign_in('boss@example.com');
select public.create_viewer('Me') as me \gset
insert into public.viewer_managers (viewer_id, email) values (:'me', 'sis@example.com');
insert into public.ai_channels (viewer_id, channel_id, is_ai, needs_review) values
  (:'me', 'junk', true, false), (:'me', 'suggested', true, true), (:'me', 'fine', false, false), (:'me', 'trusted', true, false);
insert into public.watch_history (viewer_id, watched_at, video_id, title, channel_id) values
  (:'me', '2026-01-01', 'old', 'x', 'junk'), (:'me', '2026-01-03', 'new', 'x', 'junk'), (:'me', '2026-01-02', 'new', 'x', 'junk'),
  (:'me', '2026-01-01', 's', 'x', 'suggested'), (:'me', '2026-01-01', 'f', 'x', 'fine'), (:'me', '2026-01-01', 't', 'x', 'trusted'), (:'me', '2026-01-01', 'u', 'x', null);
reset role;
insert into public.sources (viewer_id, kind, youtube_id, title, topic_slug, enabled, origin, subscribed) values
  (:'me', 'channel', 'junk', 'x', null, false, 'subscription', true), (:'me', 'channel', 'suggested', 'x', null, false, 'subscription', true),
  (:'me', 'channel', 'trusted', 'x', 'music', true, 'subscription', true);

select public.link_youtube(:'me', 'token', 'web', 'UCme', 'My channel');
insert into results select 'no consent, no work', pg_temp.work(:'me', 40) = '';
select public.link_youtube(:'me', 'token', 'web', 'UCme', 'My channel', '{"version":"v1","dislike":true,"unsubscribe":false,"givenThrough":"invite","requestedBy":"boss@example.com"}');
insert into results select 'only what was allowed; confirmed, not whitelisted; newest first', pg_temp.work(:'me', 40) = 'dislike new, dislike old';
select public.link_youtube(:'me', 'token', 'web', 'UCme', 'My channel', '{"version":"v1","dislike":true,"unsubscribe":true,"givenThrough":"owner","requestedBy":"boss@example.com"}');
insert into results select 'new consent replaces the old', pg_temp.work(:'me', 40) = 'unsubscribe junk, dislike new, dislike old'
  and (select count(*) from public.viewer_consents where viewer_id = :'me') = 2;
select public.link_youtube(:'me', 'token', 'desktop', 'UCme', 'My channel');
insert into results select 'linking again from the CLI keeps the consent', pg_temp.work(:'me', 40) <> '';

insert into public.cleanup_actions (viewer_id, kind, target_id, channel_id, result) values (:'me', 'unsubscribe', 'junk', 'junk', 'done');
insert into results select 'done once, even if subscribed again', pg_temp.work(:'me', 40) = 'dislike new, dislike old';
insert into results select 'the daily limit counts what was done today', pg_temp.work(:'me', 2) = 'dislike new' and pg_temp.work(:'me', 1) = '' and pg_temp.work(:'me', 0) = '';
insert into public.cleanup_actions (viewer_id, kind, target_id, channel_id, result) values (:'parents', 'dislike', 'z', 'z', 'skipped');
insert into results select 'the limit is shared by all viewers', pg_temp.work(:'me', 2) = '';
update public.cleanup_actions set created_at = now() - interval '2 days';
insert into results select 'and starts again the next day', pg_temp.work(:'me', 1) = 'dislike new';

set local role authenticated;
insert into results select 'status', (select allow_dislike and allow_unsubscribe and agreed_at is not null and open_dislikes = 2 and open_unsubscribes = 0 and disliked = 0 and unsubscribed = 1
  from public.get_cleanup_status(:'me'));
insert into results select 'managers cannot forge consent or work', not has_table_privilege('authenticated', 'public.viewer_consents', 'insert')
  and not has_table_privilege('authenticated', 'public.viewer_consents', 'update') and not has_table_privilege('authenticated', 'public.cleanup_actions', 'insert')
  and not has_table_privilege('authenticated', 'public.cleanup_actions', 'delete') and not has_function_privilege('authenticated', 'public.next_cleanup(uuid,integer)', 'execute')
  and not has_function_privilege('authenticated', 'public.link_youtube(uuid,text,text,text,text,jsonb)', 'execute') and not has_function_privilege('anon', 'public.get_cleanup_status(uuid)', 'execute');
update public.ai_channels set is_ai = false where viewer_id = :'me' and channel_id = 'junk';
insert into results select 'removing the mark removes the work', (select open_dislikes = 0 from public.get_cleanup_status(:'me'));
update public.ai_channels set is_ai = true where viewer_id = :'me' and channel_id = 'junk';
select pg_temp.sign_in('sis@example.com');
insert into results select 'manager sees the status but cannot stop', exists (select 1 from public.get_cleanup_status(:'me')) and pg_temp.stop_error(:'me') = 'not_allowed';
insert into results select 'and nothing of another viewer', not exists (select 1 from public.get_cleanup_status(:'parents')) and not exists (select 1 from public.open_cleanup(:'parents'))
  and not exists (select 1 from public.cleanup_actions where viewer_id = :'parents');
select pg_temp.sign_in('stranger@example.com');
insert into results select 'strangers see nothing', not exists (select 1 from public.viewer_consents) and not exists (select 1 from public.cleanup_actions) and not exists (select 1 from public.get_cleanup_status(:'me'));
select pg_temp.sign_in('boss@example.com');
select public.stop_cleanup(:'me');
insert into results select 'owner stops it', (select agreed_at is null and not allow_dislike from public.get_cleanup_status(:'me'));
reset role;
insert into results select 'and no work is left', pg_temp.work(:'me', 40) = '';

select public.link_youtube(:'me', 'token', 'web', 'UCme', 'My channel', '{"version":"v1","dislike":true,"unsubscribe":true,"givenThrough":"owner","requestedBy":"boss@example.com"}');
set local role authenticated;
select public.unlink_youtube(:'me');
reset role;
select public.link_youtube(:'me', 'token', 'desktop', 'UCme', 'My channel');
insert into results select 'unlinking ends the consent', pg_temp.work(:'me', 40) = '' and exists (select 1 from public.cleanup_actions where viewer_id = :'me');
set local role authenticated;
select public.unlink_youtube(:'me');
reset role;
select public.link_youtube(:'me', 'token', 'web', 'UCother', 'Other');
insert into results select 'another account starts from zero', not exists (select 1 from public.cleanup_actions where viewer_id = :'me');
set local role authenticated;
select public.delete_viewer(:'me');
reset role;
set constraints all immediate;
insert into results select 'deleting the viewer deletes the consent', not exists (select 1 from public.viewer_consents where viewer_id = :'me');

\pset format unaligned
\pset tuples_only on
select case when ok then 'ok   ' else 'FAIL ' end || step from results order by ok nulls first;
rollback;
