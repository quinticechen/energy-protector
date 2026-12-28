// Reads YouTube's page data. No access to the page or to Chrome, so the tests can run it alone.
globalThis.HandpickedYouTube = (() => {
  const CARD_KEYS = ["lockupViewModel", "videoRenderer", "compactVideoRenderer", "gridVideoRenderer"];
  // The icon of "Don't recommend channel". The text depends on the language.
  const ICON = "REMOVE";
  const TOKEN = /^[\w\-=%.]{8,2048}$/;
  const CHANNEL = /^UC[\w-]{22}$/;

  /** The data a YouTube page starts with, or null. */
  function initialData(html) {
    const match = /ytInitialData\s*=\s*(\{.*?\});\s*<\/script>/s.exec(html);
    if (!match) return null;
    try {
      return JSON.parse(match[1]);
    } catch {
      return null;
    }
  }

  function visit(value, onObject) {
    if (!value || typeof value !== "object") return;
    if (!Array.isArray(value) && onObject(value) === false) return;
    for (const child of Object.values(value)) visit(child, onObject);
  }

  /** The token of a card's "Don't recommend channel" item, or null. */
  function hideToken(card) {
    let token = null;
    visit(card, (item) => {
      const icon = item.leadingImage?.sources?.[0]?.clientResource?.imageName ?? item.icon?.iconType;
      // Never look for the item inside another command, such as the Undo button of "Not interested".
      if (icon !== ICON || token) return !item.feedbackEndpoint;
      // The first one: the command also holds an Undo button with a token of its own.
      visit(item, (command) => {
        const found = command.feedbackEndpoint?.feedbackToken;
        if (typeof found !== "string") return undefined;
        if (!token && TOKEN.test(found)) token = found;
        return false;
      });
      return false;
    });
    return token;
  }

  /** Recommended videos as { channelId, token }. */
  function recommendations(data) {
    const cards = [];
    visit(data, (object) => {
      for (const key of CARD_KEYS) {
        const card = object[key];
        if (!card) continue;
        const channels = new Set();
        visit(card, (part) => {
          if (CHANNEL.test(part.browseEndpoint?.browseId ?? "")) channels.add(part.browseEndpoint.browseId);
        });
        const token = hideToken(card);
        // A video by several channels could hide the wrong one.
        if (token && channels.size === 1) cards.push({ channelId: [...channels][0], token });
      }
    });
    return cards;
  }

  return {
    initialData,
    recommendations,
    isSignedIn: (html) => /"LOGGED_IN":\s*true/.test(html),
  };
})();
