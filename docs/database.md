# Database

What each table in the Supabase project **Handpicked** stores, who writes it and who can
read it. The migrations in `supabase/migrations/` are the source of truth for columns.

This repository is public: never add row contents, viewing figures, emails or keys here.

## Overview

| Table | One row is | Written by |
| --- | --- | --- |
| `admins` | An email allowed into the admin UI | `ep add-admin` |
| `topics` | A channel topic and its filter overrides | Migrations; 標籤; 篩選規則 → 主題規則 |
| `filter_settings` | The global filter rules (always one row) | 篩選規則 |
| `sources` | A whitelisted channel or drama series | Subscription sync, 來源, 標籤, `add-source`, `ep suggest-labels` |
| `videos` | A video fetched from a source | `daily-sync` |
| `managed_playlists` | A YouTube playlist the job created | `daily-sync` |
| `daily_picks` | A video put in 今日精選 on a date | `daily-sync` |
| `sync_runs` | One run of the job | `daily-sync` |
| `watch_history` | A video the parents opened | 觀看分析 (Takeout import) |
| `excluded_labels` | A kind of content that must not be recommended | Migrations; 標籤 |
| `label_history` | A change of one channel's label or whitelist switch | Triggers |
| `label_definition_history` | A change of a label's name or description | Triggers |
| `label_suggestions` | A suggested label with its reason and confidence | CLI (`ep suggest-labels`) |
| `label_change_reasons` | Why the admin changed a suggestion | Admin UI |
| `ai_channels` | A decision or suggestion: is this channel excluded, and as what? | 觀看分析, 標籤, `ep suggest-labels` |

```
topics ──< sources ──< videos          daily-sync ──► managed_playlists, daily_picks, sync_runs
              ▲            ▲
              ┆ channel_id ┆ video_id   (matched in the browser, no foreign key)
              └┄┄ watch_history ┄┄┘ ┄┄ channel_id ┄┄ ai_channels
```

## Settings

### `admins`
- `email` (key). Row level security calls `is_admin()`, which checks the signed-in email here.
- No access from the UI: only the service role can read or change it.

### `topics`
- `slug` (key), `name` (Chinese, also the YouTube playlist name), `sort` (display and write order).
- Overrides: `min_duration_seconds` (null = global), `allow_live_recordings`,
  `allowed_keywords`, `extra_blocked_keywords`. See "Topic rules" in [mvp-design.md](mvp-design.md).
- `description`: which channels belong here; whoever suggests labels reads it.
- Renaming a topic (標籤) renames its YouTube playlist on the next `daily-sync` run.
- Admins add topics in 標籤 (slug `t-…`) and can delete one that no channel uses.
- Ten built-in topics: 料理, 健康, 旅遊, 歷史, 知識科普, 新聞時事, 命理, 商業財經, 娛樂, 音樂.

### `filter_settings`
- `min_duration_seconds`, `exclude_live`, `blocked_keywords`, `updated_at` (set by a trigger).
- `id` is always 1.

## Whitelist and videos

### `sources`
- `kind`: `channel` or `playlist` (a drama series). `youtube_id` is unique.
- `topic_slug`: required for an enabled channel, always null for a series.
- `enabled`: only enabled sources are fetched and count as whitelist in 觀看分析.
- `needs_review`: the topic was suggested and no admin has confirmed it. The daily job ignores it.
- `origin`: `subscription` (imported) or `manual`. `subscribed`: whether the parents' account
  subscribes now. Unsubscribing disables a `subscription` source, never a `manual` one.
- Deleting a source also deletes its `videos`.

### `videos`
- Key: `source_id` + `youtube_id`, so the same video can appear under two sources.
- `title`, `thumbnail_url`, `published_at`, `duration_seconds`, `live_status`, `was_live`,
  `series_position` (series only).
- Holds **every fetched video, including those the filters drop**. Whether a video is kept is
  worked out each time and not stored.
- Each run reads the newest 50 uploads per channel (500 for a series) and updates those rows.
  Older rows stay and are no longer refreshed.

## Daily job

### `managed_playlists`
- `key` (`daily`, `topic:<slug>` or `series:<source id>`), `youtube_playlist_id`, `title`.
- The job only edits playlists listed here. The videos inside are read from YouTube, not stored.

### `daily_picks`
- `picked_on` (Taiwan date) + `video_id`. Ten a day; stops a video repeating within 14 days.
- Covers 今日精選 only, not the topic playlists.
- The view `daily_pick_details` adds each pick's current topic (null if its source was deleted).
  It follows the reader's own access rules, so only admins get rows.

### `sync_runs`
- `trigger` (`cron` or `manual`), `status` (`running`, `success`, `partial`, `failed`),
  `started_at`, `finished_at`, `quota_used`, `error`.
- `summary` (JSON): videos fetched, changes per playlist, subscription changes, notices, errors.

## Viewing data (private)

### `watch_history`
- Key: `watched_at` + `video_id`, so importing an overlapping export adds only new views.
- `title`, `channel_id` and `channel_name` (null for removed or private videos), `imported_at`.
- Includes YouTube Music. Excludes ads and community posts. **There is no watch duration.**
- Whitelist / excluded / other is worked out in the browser from the current `sources` and
  `ai_channels`, so changing the whitelist also changes past figures.
- Kept until an admin clears it in 觀看分析.

### `excluded_labels`
- `slug` (key: `ai` or `x-…`), `name`, `description`, `sort`. Kinds of excluded content, for insight only.
- Apart from `topics` on purpose: the daily job never reads it, so it cannot become a playlist.
- `ai` (AI 內容) is the default and cannot be deleted; others can when no channel uses them.

### `ai_channels`
- Channels excluded from recommendation. The name is from when AI content was the only kind.
- `channel_id` (key), `is_ai` (= excluded), `label_slug`, `needs_review`, `created_at`. It only affects the figures in 觀看分析.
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

Row level security is on for every table. Signed-out visitors can read nothing. Edge Functions
and the CLI use the service role, which bypasses these rules.

| Table | Signed-in admin can |
| --- | --- |
| `topics` | read, insert, update, delete (unused only) |
| `filter_settings` | read, update |
| `sources` | read, update, delete, insert disabled (enabled ones go through `add-source`) |
| `videos`, `managed_playlists`, `daily_picks`, `sync_runs` | read |
| `watch_history` | read, insert, delete |
| `ai_channels`, `excluded_labels` | read, insert, update, delete (labels: unused only) |
| `label_history`, `label_definition_history`, `label_suggestions` | read |
| `label_change_reasons` | read, insert |
| `admins` | nothing |

`set_channel_label()` saves an admin's label for one channel in `sources` and `ai_channels`
together. It runs with the caller's rights, so the rules above apply.

## Outside the public schema

- `auth.users`: Google sign-ins. Signing in is not enough; the email must be in `admins`.
- `cron.job`: `energy-protector-daily-sync`, 21:00 UTC (05:00 in Taiwan).
- `vault.secrets`: the `daily-sync` URL and cron secret used by that job.
- The YouTube refresh token and other keys are Edge Function secrets, not in the database.

## Known gaps

- `videos` rows that leave the 50-video window are never refreshed or deleted. YouTube's API
  policy asks for stored data to be refreshed or deleted within 30 days: fix before opening
  the app to other families.
- Every table assumes one family. A multi-family version needs a family ID on all of them
  except `topics`' defaults, and matching access rules.
