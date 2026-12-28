// What the Chrome extension and the server tell each other.

/** How a run ended. Anything but "ok" needs someone to look at that browser. */
export const EXTENSION_STATUSES = ["ok", "signed_out", "wrong_account", "youtube_changed", "failed"] as const;
export type ExtensionStatus = (typeof EXTENSION_STATUSES)[number];

export interface ExtensionWork {
  viewerName: string;
  /** The YouTube channel that must be signed in; the extension does nothing on any other account. */
  accountId: string;
  channels: { channelId: string; videoIds: string[] }[];
}
