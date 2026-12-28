# Chrome extension: "Don't recommend channel"

YouTube has no API for "Don't recommend channel", so an extension does it in the Chrome where the viewer is signed in.

## Install

「觀看者」 (`/viewers`) shows for each viewer whether they agreed, whether an extension is connected (in this browser or another) and
what its last run did, with the button for the next step. The steps to install or update are on the same page.

1. Use the browser that is signed in to the viewer's YouTube account.
2. Unzip the repository, open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and select `extension/`.
3. Connect the viewer under 觀看者. A viewer who agrees through an invitation link in a browser with the extension is connected at once.
4. Use ▶ in the extension's popup for a first run.

**Update:** replace the `extension/` folder and press reload in `chrome://extensions`; connections are kept. Raise `version` in
`manifest.json` together with `EXTENSION_VERSION` (`src/lib/extension.ts`), so the site asks for the update.

The extension only listens to `https://energy-protector.vercel.app`, not to Vercel Previews.

## How it works

- One browser can hold several viewers. A run works for the one whose YouTube account is signed in, and does nothing on any other account.
- A viewer has one connection. A new token replaces it only when an extension uses it, so agreeing again on a phone does not
  disconnect the computer. The popup asks the server which connections still count, and marks the others as ended.
- The site passes a token to the extension (`connect.js`). It only gives access to this viewer's open channels. The Google
  password, cookies and the YouTube API token never reach Handpicked's extension code or leave the browser.
- It runs once a day while the browser is open, or on ▶, in a YouTube tab of its own.
- It reads the recommendations on the home page and next to up to two videos of each channel (25 channels a run, 15 seconds
  apart), takes the "Don't recommend channel" command that YouTube attached for that channel, and lets YouTube's own app send it.
  Reading a page does not play the video. Cards that name several channels are ignored.
- The videos are the last ones watched. If there are fewer than two, the server adds the channel's newest (`step: "videos"`, 1 quota
  unit per channel, stored in `channel_previews`).
- A channel YouTube did not offer it for is tried again after 7 days. The popup lists what was pressed and what was not offered.
- Undo: [My Activity](https://myactivity.google.com/) → Other activity → YouTube "Not interested" feedback. That clears all of it.

## Risks

- YouTube's terms restrict automated access, so the account could be limited. The consent page says so, and the option is off by default.
- None of this is a documented interface. If YouTube changes it, the clean-up card says YouTube may have changed; fix `youtube-data.js`
  (finding the command) or `sender.js` (sending it, and reading the gzip-compressed request to match the answer).
