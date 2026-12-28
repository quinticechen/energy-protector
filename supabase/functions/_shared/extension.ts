// What the Chrome extension and the server tell each other.

/** How a run ended. Anything but "ok" needs someone to look at that browser. */
export const EXTENSION_STATUSES = ["ok", "signed_out", "wrong_account", "youtube_changed", "failed"] as const;
export type ExtensionStatus = (typeof EXTENSION_STATUSES)[number];

/** What a run did: channels it looked for, and channels YouTube accepted. */
export interface ExtensionRun {
  status: ExtensionStatus;
  checked: number | null;
  hidden: number | null;
}

/** Channels per request for videos to look next to. */
export const MAX_VIDEO_CHANNELS = 25;

export interface ExtensionWork {
  viewerId: string;
  viewerName: string;
  /** The YouTube channel that must be signed in; the extension does nothing on any other account. */
  accountId: string;
  accountTitle: string | null;
  /** `videoIds`: the last ones watched, if any. */
  channels: { channelId: string; title: string; videoIds: string[] }[];
}
