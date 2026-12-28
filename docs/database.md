# Database

What each table in the Supabase project **Handpicked** stores, who writes it and who can
read it. The migrations in `supabase/migrations/` are the source of truth for columns.

This repository is public: never add row contents, viewing figures, emails or keys here.

## Overview

| Table | One row is | Written by |
| --- | --- | --- |
| `viewers` | Someone whose YouTube is curated (a tenant) | 觀看者 (`create_viewer()`, `link_youtube()`, `forget_youtube()`) |
| `viewer_managers` | A Google account that manages a viewer, and its role | 觀看者 |
| `admins` | An email allowed to create viewers | `ep add-admin` |
| `topics` | A channel topic and its filter overrides | Migrations; 標籤; 篩選規則 → 主題規則 |
| `filter_settings` | A viewer's global filter rules (one row each) | 篩選規則 |
| `sources` | A whitelisted channel or drama series | Subscription sync, 來源, 標籤, `add-source`, `ep suggest-labels` |
| `videos` | A video fetched from a source | `daily-sync` |
| `managed_playlists` | A YouTube playlist the job created | `daily-sync` |
| `daily_picks` | A video put in 今日精選 on a date | `daily-sync` |
| `sync_runs` | One run of the job | `daily-sync` |
| `watch_history` | A video the viewer opened | 觀看分析 (Takeout import) |
| `excluded_labels` | A kind of content that must not be recommended | Migrations; 標籤 |
| `label_history` | A change of one channel's label or whitelist switch | Triggers |
| `label_definition_history` | A change of a label's name or description | Triggers |
| `label_suggestions` | A suggested label with its reason and confidence | CLI (`ep suggest-labels`) |
| `label_change_reasons` | Why the admin changed a suggestion | Admin UI |
| `viewer_consents` | What a viewer allowed on the page before linking YouTube | `link_youtube()`, `stop_cleanup()`, `forget_youtube()` |
| `cleanup_actions` | A video disliked or a channel unsubscribed for the viewer | `daily-sync`, `junk-cleanup` |
| `extension_tokens` | The Chrome extension connected for a viewer | `issue_extension_token()`, `extension` |
| `ai_channels` | A decision or suggestion: is this channel excluded, and as what? | 觀看分析, 標籤, `ep suggest-labels` |

```
topics ──< sources ──< videos          daily-sync ──► managed_playlists, daily_picks, sync_runs
              ▲            ▲
              ┆ channel_id ┆ video_id   (matched in the browser, no foreign key)
              └┄┄ watch_history ┄┄┘ ┄┄ channel_id ┄┄ ai_channels
```

## Viewers and managers

```
managers (emails) >──< viewers ──< every other table, through viewer_id
```

- Many-to-many: one person can manage several viewers (their parents, themselves), and a viewer
  can have several managers.
- **Every table below except `videos` and `admins` has `viewer_id`**, and it is part of the primary
  or unique key. `videos` belongs to a viewer through its source. Foreign keys to labels include the
  viewer, so a channel cannot use another viewer's label. A row cannot move to another viewer.

### `viewers`
- `id`, `name`, `created_at`, `youtube_linked_at` (null = not linked, so the daily job skips the viewer;
  watch history can still be analysed).
- `youtube_channel_id`, `youtube_channel_title`: where the playlists go. One channel can be linked to
  only one viewer. Cleared by unlinking, so linking again starts new playlists. The daily run refreshes the title.
- `youtube_denied_at`: when Google first refused the token since linking (see "YouTube data").
- `youtube_client`: the Google OAuth client that issued the token, `web` (website) or `desktop` (CLI).
- Created with `create_viewer()`, which copies another viewer's labels or adds the built-in ones.
  `delete_viewer()` (owners only) also deletes everything stored about the viewer.

### `youtube_invites`
- The open link an owner sent so that a viewer can authorize their own account without signing in here.
  One per viewer; valid for 7 days and used up by linking. Only the token's SHA-256 is stored
  (`create_youtube_invite()`, `get_youtube_invite()`). No direct access for anyone signed in.

### `viewer_consents`
- `version` (the text agreed to, `CONSENT_VERSION`), `allow_dislike`, `allow_unsubscribe`, `allow_hide`, `given_through` (`invite` or `owner`),
  `requested_by`, `agreed_at`, `ended_at`. At most one per viewer is active (`ended_at` null); older ones stay as a record.
- Ends when a new consent replaces it, an owner stops the clean-up, or the account is unlinked. Viewers linked before
  2026-12-28 or with the CLI have none: send them a new invitation link.

### `cleanup_actions`
- `kind` (`dislike`, `unsubscribe`, or `hide` = "don't recommend channel") + `target_id` (video or channel), `channel_id`, `result` (`done`, `skipped` = not possible any more), `created_at`.
- Open work is not stored: `open_cleanup()` compares confirmed 不推薦 channels with `watch_history` and subscriptions each time.
  Removing a mark therefore cancels what is still open. Nothing done is undone or repeated.
- `next_cleanup()` adds the consent and the daily limit. Deleted when YouTube is unlinked.

### `extension_tokens`
- One per viewer: `token_hash` (SHA-256; managers cannot read it), `connected_at`, and of the last run `reported_at`, `status`,
  `checked` and `hidden`. `pending_hash` is a token handed out but not used; its first use makes it the connection. The token can only
  read the open channels (`get_extension_work()`), record `hide` rows in `cleanup_actions` and end itself (`end_extension()`).
- Works only while the consent with `allow_hide` is active. Deleted when an owner stops the clean-up or unlinks YouTube.

### `ai_usage`
- One row per request of the in-app AI labelling: who, which step (`propose` labels or `label` channels), model,
  tokens and `channels`. The sum of `channels` per viewer and month (Taiwan time) is limited by `viewers.ai_monthly_limit`
  (default 200; raise it per viewer for a paid plan). `reserve_ai_usage()` books it before the model is called;
  `get_ai_allowance()` returns the limit, what is used and when it resets. `channels` holds credits: 1 per labelled
  channel, 20 per proposal (`PROPOSAL_CREDITS`).
- `ai_unlimited_accounts` lists sign-in emails without a limit; their use is not counted against the viewer.
  Only editable in the SQL editor. Managers can read it.

### `channel_previews`
- The 4 newest videos of channels nobody has watched, shown when reviewing labels. Public YouTube data shared by
  all viewers, deleted after 29 days and fetched again when needed. Written by `channel-previews` and `ai-labels`; no direct access.

### `viewer_managers`
- `viewer_id` + `email` (lower case), `role`: `manager` sees and edits the viewer's data; `owner` can also
  rename or delete the viewer and choose managers. A trigger keeps at least one owner.
- Managers are emails, not user IDs, so someone can be added before their first sign-in. No email is sent.

## Settings

### `admins`
- `email` (key). `is_admin()` checks the signed-in email here. It only allows creating viewers; seeing
  a viewer's data depends on `viewer_managers`.
- No access from the UI: only the service role can read or change it.

### `topics`
- `slug` (key per viewer), `name` (Chinese, also the YouTube playlist name), `sort` (display and write order).
- Overrides: `min_duration_seconds` (null = global), `allow_live_recordings`,
  `allowed_keywords`, `extra_blocked_keywords`. See "Topic rules" in [mvp-design.md](mvp-design.md).
- `description`: which channels belong here; whoever suggests labels reads it.
- Renaming a topic (標籤) renames its YouTube playlist on the next `daily-sync` run.
- Admins add topics in 標籤 (slug `t-…`) and can delete one that no channel uses.
- Ten built-in topics: 料理, 健康, 旅遊, 歷史, 知識科普, 新聞時事, 命理, 商業財經, 娛樂, 音樂.

### `filter_settings`
- `min_duration_seconds`, `exclude_live`, `blocked_keywords`, `updated_at` (set by a trigger).

## Whitelist and videos

### `sources`
- `kind`: `channel` or `playlist` (a drama series). `youtube_id` is unique per viewer.
- `topic_slug`: required for an enabled channel, always null for a series.
- `enabled`: only enabled sources are fetched and count as whitelist in 觀看分析.
- `needs_review`: the topic was suggested and no admin has confirmed it. The daily job ignores it.
- `origin`: `subscription` (imported) or `manual`. `subscribed`: whether the parents' account
  subscribes now. Unsubscribing disables a `subscription` source, never a `manual` one.
- `refreshed_at`: when `title` and `thumbnail_url` were last read from YouTube (see "YouTube data").
- Deleting a source also deletes its `videos`.

### `videos`
- Key: `source_id` + `youtube_id`, so the same video can appear under two sources.
- `title`, `thumbnail_url`, `published_at`, `duration_seconds`, `live_status`, `was_live`,
  `series_position` (series only).
- Holds **every fetched video, including those the filters drop**. Whether a video is kept is
  worked out each time and not stored.
- Each run reads the newest 50 uploads per channel (500 for a series) and updates those rows.
  Older rows are deleted 29 days after `fetched_at`.

## Daily job

### `managed_playlists`
- `key` (`daily`, `topic:<slug>` or `series:<source id>`), `youtube_playlist_id`, `title`.
- The job only edits playlists listed here. The videos inside are read from YouTube, not stored.

### `daily_picks`
- `picked_on` (Taiwan date) + `video_id`. Ten a day; stops a video repeating within 14 days.
- Covers 今日精選 only, not the topic playlists.
- The view `daily_pick_details` adds each pick's current topic. `topic_slug` keeps it once the video row has expired.
  It follows the reader's own access rules, so only admins get rows.

### `sync_runs`
- `trigger` (`cron` or `manual`), `status` (`running`, `success`, `partial`, `failed`),
  `started_at`, `finished_at`, `quota_used`, `error`.
- `summary` (JSON): videos fetched, changes per playlist, subscription changes, notices, errors.
- Deleted after 29 days, because summaries name channels.

### YouTube data
YouTube's API policy: refresh or delete stored data within 30 days, and delete it when the permission is withdrawn.
- `daily-sync` reads names and pictures of `sources` again after 7 days (`_shared/dataRetention.ts`).
- `purge_expired_youtube_data()` runs before the daily runs. After 29 days it deletes `videos`, `channel_previews` and `sync_runs`,
  and replaces the name of a source that could not be refreshed with its ID (the label stays).
- Unlinking (`youtube-link`, step `unlink`) revokes the token at Google, then calls `forget_youtube()`: token, channel, playlists,
  picks, runs, clean-up record, videos and unlabelled subscriptions go. Labelled channels stay as `manual`; so do labels,
  the imported watch history and the ended consent. If Google does not confirm, nothing is deleted. Deleting a linked viewer unlinks first.
- A permission withdrawn on Google's page shows as `invalid_grant`. 25 days after the first refusal `forget_youtube()` runs, unless
  the viewer was linked again.
- After linking the same account again, its clean-up starts from zero, so an old dislike or unsubscribe can be repeated.

## Viewing data (private)

### `watch_history`
- Key: `watched_at` + `video_id`, so importing an overlapping export adds only new views.
- `title`, `channel_id` and `channel_name` (null for removed or private videos), `imported_at`.
- Includes YouTube Music. Excludes ads and community posts. **There is no watch duration.**
- Whitelist / excluded / other is worked out in the browser from the current `sources` and
  `ai_channels`, so changing the whitelist also changes past figures.
- Kept until an admin clears it in 觀看分析.
- One history can have tens of thousands of rows, so pages do not read it whole: `get_watched_channels()` returns
  each channel with its views and four newest videos, `get_history_overview()` the totals, and 觀看分析 reads only
  the views of the chosen period.
- Channels named "… - Topic" are the artists of YouTube Music. Their label `music` is worked out in
  `labelChannels()` (state `automatic`) and not stored; a stored label or decision wins.

### `excluded_labels`
- `slug` (key: `ai` or `x-…`), `name`, `description`, `sort`. Kinds of excluded content, for insight only.
- Apart from `topics` on purpose: the daily job never reads it, so it cannot become a playlist.
- `ai` (AI 內容) is the default and cannot be deleted; others can when no channel uses them.

### `ai_channels`
- Channels excluded from recommendation. The name is from when AI content was the only kind.
- `channel_id` (key), `is_ai` (= excluded), `label_slug`, `needs_review`, `created_at`.
- Affects the figures in 觀看分析 and, once confirmed and with the viewer's consent, the clean-up (see `cleanup_actions`).
- `is_ai` false records "looked at, not excluded", so the channel is not suggested again.
- A suggestion (`needs_review`) counts as excluded in the figures until an admin rejects it.
- An enabled whitelist channel counts as whitelist even if it is marked.

### `label_history`
- `channel_id`, `changed_at`, `changed_by` (`admin`, `service` or `baseline`), `label`, `state`
  (`none`, `suggested`, `confirmed`), `whitelisted`. Append-only: nobody can edit it in the UI.
- Triggers on `sources` and `ai_channels` write it at the end of each transaction, so one
  decision is one row. Adding a channel in 觀看分析 goes through `add-source`, hence `service`.
- Recording began on 2026-12-24 (`baseline` rows). Negative ids are earlier suggestions, added later.
- The view `label_reviews` pairs each suggestion with the decision that settled it (`accepted`).

### `label_definition_history`
- `slug`, `excluded`, `name`, `description`, `deleted`, `changed_at`. Judge a decision by the
  wording in force at that time.

### `label_suggestions`
- `channel_id`, `label`, `confidence` (`high`, `medium`, `low`), `reason`, `model`, `batch`,
  `created_at`. `model` and `batch` let later runs be compared. The view
  `latest_label_suggestions` has the newest one per channel.
- Written by `suggest_channel_labels()`, together with the label itself. It skips whitelisted
  channels and any whose label changed since the export.

### `label_change_reasons`
- `channel_id`, `from_label`, `to_label`, `reason` (`ai_made`, `not_ai`, `low_value`, `useful`,
  `wrong_topic`, `mixed`), `created_at`. Optional: the UI asks after a suggestion is changed.

## Access

Row level security is on for every table. Signed-out visitors can read nothing, and a signed-in
person only reaches the rows of viewers they manage (`my_viewer_ids()`). Edge Functions and the CLI use
the service role, which bypasses these rules, so `createRestStore()` adds the viewer to every request.
`tests/sql/viewers.sql` checks the rules.

| Table | A manager can |
| --- | --- |
| `topics` | read, insert, update, delete (unused only) |
| `filter_settings` | read, update |
| `sources` | read, update, delete, insert disabled (enabled ones go through `add-source`) |
| `videos`, `managed_playlists`, `daily_picks`, `sync_runs` | read |
| `watch_history` | read, insert, delete |
| `ai_channels`, `excluded_labels` | read, insert, update, delete (labels: unused only) |
| `label_history`, `label_definition_history`, `label_suggestions` | read |
| `label_change_reasons` | read, insert |
| `viewers` | read; owners rename, and delete through `delete_viewer()` |
| `viewer_managers` | read, leave; owners add, change role, remove |
| `viewer_consents`, `cleanup_actions`, `extension_tokens` (not the hash) | read; owners end a consent through `stop_cleanup()` |
| `admins` | nothing |

`set_channel_label()` saves an admin's label for one channel in `sources` and `ai_channels`
together. It runs with the caller's rights, so the rules above apply.

## Outside the public schema

- `auth.users`: Google sign-ins. Signing in is not enough; the email must be in `viewer_managers` or `admins`.
- `cron.job`: `energy-protector-daily-sync`, 21:00 UTC (05:00 in Taiwan).
- `vault.secrets`: the `daily-sync` URL and cron secret used by that job.
- `vault.secrets` also holds one YouTube refresh token per viewer (`youtube:<viewer id>`), encrypted. Only the
  service role can read it, through `get_youtube_token()`. Other keys are Edge Function secrets.

## Known gaps

- `daily_picks` and `cleanup_actions` keep video and channel IDs longer than 30 days, until YouTube is unlinked. They record what this
  app did, but YouTube's policy has no explicit exception for IDs.
- All viewers share the 10,000 units a day of one Google Cloud project; a run gets an equal share of the
  budget. More than a few viewers need a higher quota from Google.
- The Google app is unverified: linking shows a warning, and Google caps it at 100 accounts.
- Dates use Taiwan time for every viewer.
