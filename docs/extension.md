# Chrome extension: "Don't recommend channel"

YouTube has no API for "Don't recommend channel", so an extension does it in the Chrome where the viewer is signed in.

## Install

The site shows the steps to viewers after they agree, and to owners on `/extension` (the plug icon on the clean-up card).

1. Use Chrome on a computer, best with a separate profile in which only the viewer is signed in to YouTube.
2. Unzip the repository, open `chrome://extensions`, turn on Developer mode, choose "Load unpacked" and select `extension/`.
3. Go back to the site and connect. Connecting another browser disconnects the earlier one.
4. Use ▶ in the extension's popup for a first run.

The extension only listens to `https://energy-protector.vercel.app`, not to Vercel Previews.

## How it works

- The site passes a token to the extension (`connect.js`). It only gives access to this viewer's open channels. The Google
  password, cookies and the YouTube API token never reach Handpicked's extension code or leave the browser.
- Once a day while Chrome is open, or on ▶, it opens a YouTube tab, checks that the signed-in account is the linked channel,
  and stops otherwise.
- It reads the recommendations on the home page and next to up to two videos of each channel (25 channels a run, 15 seconds
  apart), takes the "Don't recommend channel" command that YouTube attached for that channel, and lets YouTube's own app send it.
  Reading a page does not play the video. Cards that name several channels are ignored.
- A channel YouTube did not offer it for is tried again after 7 days.
- Undo: [My Activity](https://myactivity.google.com/) → Other activity → YouTube "Not interested" feedback. That clears all of it.

## Risks

- YouTube's terms restrict automated access, so the account could be limited. The consent page says so, and the option is off by default.
- None of this is a documented interface. If YouTube changes it, the clean-up card says YouTube may have changed; fix `youtube-data.js`
  (finding the command) or `sender.js` (sending it, and reading the gzip-compressed request to match the answer).
