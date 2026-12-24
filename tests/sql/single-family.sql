-- One family's data from before viewers existed.
insert into public.admins values ('Boss@Example.com');
insert into public.sources(kind,youtube_id,title,topic_slug,enabled,origin) values ('channel','UC1','one','travel',true,'subscription'),('channel','UC2','two','health',false,'manual'),('playlist','PL1','show',null,true,'manual');
insert into public.videos(source_id,youtube_id,title,published_at) select id,'v1','v',now() from public.sources where youtube_id='UC1';
insert into public.ai_channels(channel_id,is_ai,needs_review) values('UC3',true,true);
insert into public.watch_history values (now(),'v1','v','UC1','one');
insert into public.daily_picks values (current_date,'v1');
insert into public.managed_playlists values ('daily','PLx','今日精選');
insert into public.sync_runs(trigger) values('cron');
