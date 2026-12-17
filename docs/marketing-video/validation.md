# Homepage marketing video integration

## Discovery and implementation

The public homepage uses a party rental hero, early access and demo links, a dark operator section, and feature sections. The overview sits directly after the hero. The demo overview follows its hero and preserves the live business links. The primary video CTA opens the existing signup route with Servonas attribution; the secondary CTA opens Features.

The reusable facade uses a local 1280×720 WebP (85 KB). The privacy enhanced iframe and YouTube player API load only after Play. The player supports fullscreen and has a YouTube fallback link. The section uses the existing Servonas button, container and kicker styles.

Video events use the existing consent gated marketing endpoint. They are stored in the existing click event bucket with `element_type=marketing_video`, and `event_name`, `video_id`, `placement`, `page_location` and applicable milestone or CTA in metadata. No database migration or advertising conversion was added. Reports counting all click rows should exclude this element type if they need literal clicks.

## Verification

- YouTube watch response on 2026-12-17: public, listed, `playableInEmbed=true`, playback status OK. The published upload date and title were verified from that response. Homepage VideoObject uses those values and the local thumbnail. Duration is omitted from schema because YouTube returned both 60 and 61 seconds in different fields.
- Chrome checked 375, 390, 430, 768 and 1440 px layouts. No horizontal overflow was observed. Keyboard Enter activated the iframe; fullscreen permission was present. No YouTube requests occurred before activation.
- A controlled player simulation generated one impression, one play, 25/50/75/100 progress events, and both CTA events. API requests were intercepted during simulation. Live persistence and actual end to end playback/fullscreen were not verified in the local browser.
- Local GET responses for homepage, demo, signup and features were HTTP 200. Homepage title and canonical remain intact; one VideoObject was added alongside the existing Organization schema. Sitemap and robots files were untouched.
- Targeted ESLint passed. Relevant tests: 19 passed, 1 failed. The failing homepage signup attribution source assertion also fails against the original homepage. TypeScript reports five existing errors in PartyRentalBookingClient.tsx; those same errors were reproduced in the baseline copy.
- Warm local development Chrome loads at 1440 px: baseline 237–315 ms, updated 221–245 ms. Resource transfers were approximately 2.51 MB and 2.58 MB respectively; observed CLS was zero in both. These are small local samples, not production performance measurements.

## Screenshots

- [Desktop before](before-desktop.png) · [Desktop after](after-desktop.png)
- [Mobile before](before-mobile.png) · [Mobile after](after-mobile.png)
- [375 px](layout-375.png) · [430 px](layout-430.png) · [768 px](layout-768.png)

## Publication recommendation

**NO-GO pending release checks:** resolve or explicitly account for the existing TypeScript errors and failing baseline attribution assertion, and confirm real playback, fullscreen and persisted analytics in the release environment. No deployment was performed.
