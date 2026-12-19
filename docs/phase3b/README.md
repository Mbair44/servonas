# Phase 3B template design review

The five templates use the Phase 3A document and entitlement contracts. The
server component renders approved sections, custom pages and tenant scoped
presentation data. The preview harness uses fictional businesses and local
images. Its booking link opens a local demonstration page.

## Screenshots

| Template | Mobile, 375px | Tablet, 768px | Desktop, 1440px |
| --- | --- | --- | --- |
| Playful | [375](screenshots/playful-375.jpg) | [768](screenshots/playful-768.jpg) | [1440](screenshots/playful-1440.jpg) |
| Modern | [375](screenshots/modern-375.jpg) | [768](screenshots/modern-768.jpg) | [1440](screenshots/modern-1440.jpg) |
| Signature | [375](screenshots/signature-375.jpg) | [768](screenshots/signature-768.jpg) | [1440](screenshots/signature-1440.jpg) |
| Showcase | [375](screenshots/showcase-375.jpg) | [768](screenshots/showcase-768.jpg) | [1440](screenshots/showcase-1440.jpg) |
| Classic | [375](screenshots/classic-375.jpg) | [768](screenshots/classic-768.jpg) | [1440](screenshots/classic-1440.jpg) |

Screenshots show full pages. Images were generated for design review or derived
from existing repository images. Names, contact details, prices and reviews in
the preview are fictional.

## Local preview

Install the repository dependencies and run
`pnpm exec tsx scripts/website-builder-preview/server.ts`.
Open `http://127.0.0.1:4179/?template=wb_playful` and change the template
parameter to `wb_modern`, `wb_signature`, `wb_showcase` or `wb_classic`.
The server binds to localhost.

Run `pnpm exec tsc -p tsconfig.website-builder.json` and
`node --import tsx --test tests/website-builder/rendering.test.ts` for focused
checks. With the preview server running, run
`node scripts/website-builder-preview/screenshots.mjs` to capture screenshots
and check navigation. Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` if using a
separately installed Chromium executable.

## Integration boundaries

The server component receives data resolved for the website business. The
presentation adapter filters inventory, images, reviews, service areas and
booking identity by that business. Publication eligibility continues to use the
Phase 3A policy. An already published revision can render after a downgrade.

Public routes, editor interfaces and production activation remain outside
this phase. The future public integration must resolve verified domains, load
live inventory and booking data, and supply canonical URLs. Media upload and
storage verification remain part of the media integration work.
