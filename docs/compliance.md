# Compliance checklist

Reviewed 2026-12-28 against the owner's 20 points. This is engineering work, not legal advice.

| # | Point | Status |
| --- | --- | --- |
| 1 | Privacy policy | `/privacy`, also shown in full before a viewer links YouTube |
| 2 | Terms of service | `/terms` |
| 3 | Refund policy | `/refunds`: the app is free, so it says that nothing is charged |
| 4 | Cookie policy | `/cookies` |
| 5 | Cookie consent | Banner with two equal choices; YouTube's player waits for it |
| 6 | Consent boxes | Sign-in, linking YouTube, importing a watch history; all start off |
| 7 | No unneeded data | Google sign-in asks only for the basic profile; YouTube needs the one scope that can edit playlists |
| 8 | Third-party SDKs | No analytics, ads or error tracking. Companies that receive data are listed in `/privacy` |
| 9 | No dark patterns | Optional permissions start off; stopping takes one step for owners |
| 10 | No hidden fees | No payment code |
| 11 | No fake reviews | None in the app |
| 12 | No unfounded claims | "Reduces recommendations" is now "may reduce" |
| 13 | Image alternatives | Pictures stand beside their title, so they are marked decorative (`alt=""`) |
| 14 | Contrast | axe finds no violation of WCAG AA; borders of fields and switches darkened to 3:1 |
| 15 | Keyboard | Skip link, visible focus, all actions are buttons or links |
| 16 | Company details | Name and email in the footer and the legal pages (`OPERATOR` in `src/lib/legal.ts`); no address given |
| 17 | Children | A guardian must agree for anyone under 18 (self-declared) |
| 18 | Unsubscribe link | No mail is sent to users; Resend only alerts whoever runs the site |
| 19 | Fonts and pictures | System fonts, lucide icons (ISC), YouTube's own thumbnails; licences in `/licenses.txt` |
| 20 | Deletion on request | Owners delete at once under 觀看者; `/privacy` gives the email address for requests |

## Open risks

- YouTube's API policy: stored YouTube data must be refreshed or deleted within 30 days, and deleted after the permission is
  withdrawn. `videos` rows and unlinked viewers do not follow this yet (`database.md`, Known gaps).
- The Google app is unverified, and the consent page explains how to pass Google's warning. Verification is needed before opening the app to the public.
- The Chrome extension automates YouTube's website, which YouTube's terms restrict. The risk is disclosed, not removed.
- The name "Handpicked" was not checked for trademarks, and no lawyer has read the texts.
