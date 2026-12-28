import type { CleanupAction, CleanupStore } from "./cleanup.ts";
import type { ConsentRecord } from "./consent.ts";
import type { RetentionStore } from "./dataRetention.ts";
import type { ExtensionRun, ExtensionWork } from "./extension.ts";
import type { SourcePatch, SubscriptionStore } from "./subscriptionSync.ts";
import type { SyncStore, SyncSummary } from "./syncJob.ts";
import type { FilterSettings, LiveStatus, ManagedPlaylist, Source, SourceKind, SourceOrigin, Topic, VideoRecord } from "./types.ts";
import type { FetchFn } from "./youtubeClient.ts";
import type { LinkedChannel } from "./youtubeLink.ts";

export interface SourceRow {
  id: string;
  kind: SourceKind;
  youtube_id: string;
  title: string;
  thumbnail_url: string | null;
  topic_slug: string | null;
  enabled: boolean;
  origin: SourceOrigin;
  subscribed: boolean;
  needs_review?: boolean;
}

interface VideoRow {
  source_id: string;
  youtube_id: string;
  title: string;
  thumbnail_url: string | null;
  published_at: string;
  duration_seconds: number | null;
  live_status: LiveStatus;
  was_live: boolean;
  series_position: number | null;
}

export interface TopicRow {
  slug: string;
  name: string;
  sort: number;
  description: string;
  min_duration_seconds: number | null;
  allow_live_recordings: boolean;
  allowed_keywords: string[];
  extra_blocked_keywords: string[];
}

export function topicFromRow(row: TopicRow): Topic {
  return {
    slug: row.slug,
    name: row.name,
    sort: row.sort,
    description: row.description,
    rules: {
      minDurationSeconds: row.min_duration_seconds,
      allowLiveRecordings: row.allow_live_recordings,
      allowedKeywords: row.allowed_keywords,
      extraBlockedKeywords: row.extra_blocked_keywords,
    },
  };
}

export function sourceFromRow(row: SourceRow): Source {
  return {
    id: row.id,
    kind: row.kind,
    youtubeId: row.youtube_id,
    title: row.title,
    thumbnailUrl: row.thumbnail_url,
    topicSlug: row.topic_slug,
    enabled: row.enabled,
    origin: row.origin,
    subscribed: row.subscribed,
    needsReview: row.needs_review ?? false,
  };
}

export function videoFromRow(row: VideoRow): VideoRecord {
  return {
    sourceId: row.source_id,
    youtubeId: row.youtube_id,
    title: row.title,
    thumbnailUrl: row.thumbnail_url,
    publishedAt: row.published_at,
    durationSeconds: row.duration_seconds,
    liveStatus: row.live_status,
    wasLive: row.was_live,
    seriesPosition: row.series_position,
  };
}

function videoToRow(video: VideoRecord): VideoRow & { fetched_at: string } {
  return {
    source_id: video.sourceId,
    youtube_id: video.youtubeId,
    title: video.title,
    thumbnail_url: video.thumbnailUrl,
    published_at: video.publishedAt,
    duration_seconds: video.durationSeconds,
    live_status: video.liveStatus,
    was_live: video.wasLive,
    series_position: video.seriesPosition,
    fetched_at: new Date().toISOString(),
  };
}

/** One viewer's data. */
export interface RestStore extends SyncStore, SubscriptionStore, CleanupStore, RetentionStore {
  startRun(trigger: "cron" | "manual"): Promise<number>;
  /** Marks runs stuck in 'running' (the function was killed) as failed. */
  failStaleRuns(olderThan: Date): Promise<void>;
  finishRun(id: number, result: { summary?: SyncSummary; error?: string }): Promise<void>;
}

export interface Viewer {
  id: string;
  name: string;
  linked: boolean;
  /** Their own YouTube channel. */
  channelId: string | null;
  channelTitle: string | null;
}

export type ManagerRole = "owner" | "manager";
/** Which Google OAuth client issued a refresh token: the CLI's or the website's. */
export type YouTubeClientKind = "desktop" | "web";

export interface YouTubeInvite {
  viewerId: string;
  viewerName: string;
  invitedBy: string;
}

/** What spans viewers: who they are, who manages them and their YouTube tokens. */
export interface ViewerDirectory {
  listViewers(): Promise<Viewer[]>;
  /** Null if this person does not manage the viewer. */
  managerRole(viewerId: string, email: string): Promise<ManagerRole | null>;
  getYouTubeLink(viewerId: string): Promise<{ refreshToken: string; client: YouTubeClientKind } | null>;
  /** The viewer an invitation link is for; null if it is wrong, expired or used. */
  getYouTubeInvite(token: string): Promise<YouTubeInvite | null>;
  linkYouTube(viewerId: string, client: YouTubeClientKind, channel: LinkedChannel, consent?: ConsentRecord): Promise<void>;
  /** Whether Google accepted the stored token; a lasting refusal ends in forgetYouTube(). `channelTitle`: their channel's name, if just read. */
  recordYouTubeAccess(viewerId: string, denied: boolean, channelTitle?: string): Promise<void>;
  /** Deletes the token and the data from the viewer's account. Revoke the token at Google first. */
  forgetYouTube(viewerId: string): Promise<void>;
  /** Deletes the YouTube data of all viewers that was not refreshed in time. */
  purgeExpiredYouTubeData(): Promise<void>;
  /** A new token for the viewer's Chrome extension; needs their consent. */
  issueExtensionToken(viewerId: string): Promise<string>;
  /** Null if the token is wrong or replaced, or the consent has ended. */
  getExtensionWork(token: string): Promise<ExtensionWork | null>;
  /** These two return false for such a token. */
  recordExtensionHide(token: string, channelId: string): Promise<boolean>;
  reportExtensionRun(token: string, run: ExtensionRun): Promise<boolean>;
  /** The connection was removed in the extension. */
  endExtension(token: string): Promise<void>;
}

interface RestOptions {
  url: string;
  serviceKey: string;
  fetchFn?: FetchFn;
}

type RestRequest = <T>(method: string, path: string, body?: unknown, prefer?: string) => Promise<T>;

/** Supabase PostgREST requests with the service role key (bypasses RLS). Server-side only. */
function createRequest(options: RestOptions): RestRequest {
  const fetchFn = options.fetchFn ?? fetch;
  const base = `${options.url.replace(/\/$/, "")}/rest/v1`;

  return async function request<T>(method: string, path: string, body?: unknown, prefer?: string): Promise<T> {
    const response = await fetchFn(`${base}/${path}`, {
      method,
      headers: {
        apikey: options.serviceKey,
        authorization: `Bearer ${options.serviceKey}`,
        "content-type": "application/json",
        ...(prefer ? { prefer } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Database ${method} ${path.split("?")[0]} failed (${response.status}): ${text}`);
    return (text ? JSON.parse(text) : undefined) as T;
  };
}

export function createViewerDirectory(options: RestOptions): ViewerDirectory {
  const request = createRequest(options);
  return {
    async listViewers() {
      const rows = await request<{ id: string; name: string; youtube_linked_at: string | null; youtube_channel_id: string | null; youtube_channel_title: string | null }[]>(
        "GET",
        "viewers?select=id,name,youtube_linked_at,youtube_channel_id,youtube_channel_title&order=created_at",
      );
      return rows.map((row) => ({ id: row.id, name: row.name, linked: row.youtube_linked_at !== null, channelId: row.youtube_channel_id, channelTitle: row.youtube_channel_title }));
    },

    async managerRole(viewerId, email) {
      const rows = await request<{ role: ManagerRole }[]>(
        "GET",
        `viewer_managers?viewer_id=eq.${encodeURIComponent(viewerId)}&email=eq.${encodeURIComponent(email.toLowerCase())}&select=role`,
      );
      return rows[0]?.role ?? null;
    },

    async getYouTubeLink(viewerId) {
      const [refreshToken, rows] = await Promise.all([
        request<string | null>("POST", "rpc/get_youtube_token", { p_viewer_id: viewerId }),
        request<{ youtube_client: YouTubeClientKind }[]>("GET", `viewers?id=eq.${encodeURIComponent(viewerId)}&select=youtube_client`),
      ]);
      return refreshToken && rows[0] ? { refreshToken, client: rows[0].youtube_client } : null;
    },

    async getYouTubeInvite(token) {
      const [row] = await request<{ viewer_id: string; viewer_name: string; invited_by: string }[]>("POST", "rpc/get_youtube_invite", { p_token: token });
      return row ? { viewerId: row.viewer_id, viewerName: row.viewer_name, invitedBy: row.invited_by } : null;
    },

    async linkYouTube(viewerId, client, channel, consent) {
      await request("POST", "rpc/link_youtube", {
        p_viewer_id: viewerId,
        p_token: channel.refreshToken,
        p_client: client,
        p_channel_id: channel.channelId,
        p_channel_title: channel.channelTitle,
        ...(consent ? { p_consent: consent } : {}),
      });
    },

    recordYouTubeAccess: (viewerId, denied, channelTitle) =>
      request("POST", "rpc/record_youtube_access", { p_viewer_id: viewerId, p_denied: denied, p_channel_title: channelTitle ?? null }),
    forgetYouTube: (viewerId) => request("POST", "rpc/forget_youtube", { p_viewer_id: viewerId }),
    purgeExpiredYouTubeData: () => request("POST", "rpc/purge_expired_youtube_data", {}),

    issueExtensionToken: (viewerId) => request("POST", "rpc/issue_extension_token", { p_viewer_id: viewerId }),
    getExtensionWork: (token) => request("POST", "rpc/get_extension_work", { p_token: token }),
    recordExtensionHide: (token, channelId) => request("POST", "rpc/record_extension_hide", { p_token: token, p_channel_id: channelId }),
    reportExtensionRun: (token, { status, checked, hidden }) =>
      request("POST", "rpc/report_extension_run", { p_token: token, p_status: status, p_checked: checked, p_hidden: hidden }),
    endExtension: (token) => request("POST", "rpc/end_extension", { p_token: token }),
  };
}

/** Every request is limited to one viewer: the service role would otherwise see them all. */
export function createRestStore(options: RestOptions & { viewerId: string }): RestStore {
  const request = createRequest(options);
  const viewer_id = options.viewerId;
  const mine = `viewer_id=eq.${encodeURIComponent(viewer_id)}`;

  const inList = (values: string[]) => `(${values.map((value) => `"${value.replace(/"/g, '\\"')}"`).join(",")})`;

  return {
    async getFilters(): Promise<FilterSettings> {
      const [row] = await request<{ min_duration_seconds: number; exclude_live: boolean; blocked_keywords: string[] }[]>(
        "GET",
        `filter_settings?${mine}&select=min_duration_seconds,exclude_live,blocked_keywords`,
      );
      if (!row) throw new Error("filter_settings row is missing for this viewer");
      return { minDurationSeconds: row.min_duration_seconds, excludeLive: row.exclude_live, blockedKeywords: row.blocked_keywords };
    },

    async getEnabledSources() {
      const rows = await request<SourceRow[]>("GET", `sources?${mine}&enabled=eq.true&select=*&order=created_at`);
      return rows.map(sourceFromRow);
    },

    async getTopics(): Promise<Topic[]> {
      const rows = await request<TopicRow[]>("GET", `topics?${mine}&select=*&order=sort`);
      return rows.map(topicFromRow);
    },

    async getVideos(sourceIds) {
      if (sourceIds.length === 0) return [];
      const rows = await request<VideoRow[]>("GET", `videos?source_id=in.${inList(sourceIds)}&select=*`);
      return rows.map(videoFromRow);
    },

    async upsertVideos(videos) {
      for (let i = 0; i < videos.length; i += 500) {
        await request(
          "POST",
          "videos?on_conflict=source_id,youtube_id",
          videos.slice(i, i + 500).map(videoToRow),
          "resolution=merge-duplicates,return=minimal",
        );
      }
    },

    async getManagedPlaylists(): Promise<ManagedPlaylist[]> {
      const rows = await request<{ key: string; youtube_playlist_id: string; title: string }[]>(
        "GET",
        `managed_playlists?${mine}&select=key,youtube_playlist_id,title`,
      );
      return rows.map((row) => ({ key: row.key, youtubePlaylistId: row.youtube_playlist_id, title: row.title }));
    },

    async saveManagedPlaylist(playlist) {
      await request(
        "POST",
        "managed_playlists?on_conflict=viewer_id,key",
        { viewer_id, key: playlist.key, youtube_playlist_id: playlist.youtubePlaylistId, title: playlist.title },
        "resolution=merge-duplicates,return=minimal",
      );
    },

    async getDailyPicks(fromDate, toDate) {
      const rows = await request<{ video_id: string }[]>(
        "GET",
        `daily_picks?${mine}&picked_on=gte.${fromDate}&picked_on=lte.${toDate}&select=video_id`,
      );
      return rows.map((row) => row.video_id);
    },

    async replaceDailyPicks(date, videoIds) {
      await request("DELETE", `daily_picks?${mine}&picked_on=eq.${date}`);
      if (videoIds.length > 0) {
        await request("POST", "daily_picks", videoIds.map((video_id) => ({ viewer_id, picked_on: date, video_id })), "return=minimal");
      }
    },

    async upsertSources(sources, upsertOptions) {
      if (sources.length === 0) return [];
      const rows = await request<SourceRow[]>(
        "POST",
        "sources?on_conflict=viewer_id,youtube_id",
        sources.map((source) => ({
          viewer_id,
          kind: source.kind,
          youtube_id: source.youtubeId,
          title: source.title,
          thumbnail_url: source.thumbnailUrl,
          topic_slug: source.topicSlug,
          enabled: source.enabled,
          origin: source.origin,
          subscribed: source.subscribed,
        })),
        `resolution=${upsertOptions?.ignoreExisting ? "ignore" : "merge"}-duplicates,return=representation`,
      );
      return rows.map(sourceFromRow);
    },

    async getAllSources() {
      const rows = await request<SourceRow[]>("GET", `sources?${mine}&select=*&order=created_at`);
      return rows.map(sourceFromRow);
    },

    async patchSources(patches: SourcePatch[]) {
      for (const { id, subscribed, enabled, title, thumbnailUrl, topicSlug } of patches) {
        const body = {
          ...(topicSlug === undefined ? {} : { topic_slug: topicSlug }),
          ...(subscribed === undefined ? {} : { subscribed }),
          ...(enabled === undefined ? {} : { enabled }),
          ...(title === undefined ? {} : { title }),
          ...(thumbnailUrl === undefined ? {} : { thumbnail_url: thumbnailUrl }),
        };
        await request("PATCH", `sources?${mine}&id=eq.${encodeURIComponent(id)}`, body, "return=minimal");
      }
    },

    async getSourcesReadBefore(time) {
      const rows = await request<SourceRow[]>("GET", `sources?${mine}&refreshed_at=lt.${encodeURIComponent(time.toISOString())}&select=*&order=created_at`);
      return rows.map(sourceFromRow);
    },

    async refreshSources(sources) {
      await request("POST", "rpc/refresh_sources", {
        p_viewer_id: viewer_id,
        p_sources: sources.map(({ id, title, thumbnailUrl }) => ({ id, title, thumbnail_url: thumbnailUrl })),
      });
    },

    async nextCleanup(dailyLimit) {
      const rows = await request<{ kind: CleanupAction["kind"]; target_id: string; channel_id: string }[]>("POST", "rpc/next_cleanup", {
        p_viewer_id: viewer_id,
        p_daily_limit: dailyLimit,
      });
      return rows.map((row) => ({ kind: row.kind, targetId: row.target_id, channelId: row.channel_id }));
    },

    async recordCleanup(action, result) {
      await request(
        "POST",
        "cleanup_actions?on_conflict=viewer_id,kind,target_id",
        { viewer_id, kind: action.kind, target_id: action.targetId, channel_id: action.channelId, result },
        // Two runs at the same time may do the same thing twice.
        "resolution=ignore-duplicates,return=minimal",
      );
    },

    async failStaleRuns(olderThan) {
      await request(
        "PATCH",
        `sync_runs?${mine}&status=eq.running&started_at=lt.${encodeURIComponent(olderThan.toISOString())}`,
        { status: "failed", finished_at: new Date().toISOString(), error: "執行逾時被中止（超過 150 秒）；下次執行會接著完成。" },
        "return=minimal",
      );
    },

    async startRun(trigger) {
      const [row] = await request<{ id: number }[]>("POST", "sync_runs?select=id", { viewer_id, trigger }, "return=representation");
      return row.id;
    },

    async finishRun(id, result) {
      const summary = result.summary;
      const status = result.error ? "failed" : summary && summary.errors.length > 0 ? "partial" : "success";
      await request(
        "PATCH",
        `sync_runs?${mine}&id=eq.${id}`,
        {
          status,
          finished_at: new Date().toISOString(),
          quota_used: summary?.quotaUsed ?? null,
          summary: summary ?? null,
          error: result.error ?? null,
        },
        "return=minimal",
      );
    },
  };
}
