# Phase 3B visual polish

Baseline: edb41876786f12cb0ffbac8316c8cb5c6b55c6a4

The shared reviews section now has a separate responsive card grid. Empty reviews are hidden. FAQ spacing, inventory photos, prices and availability buttons have been refined. Classic retains its formal serif styling with an aligned mobile header and structured inventory rows. Showcase has a stronger image overlay.

The comparisons show desktop sections and the Classic mobile header. The original preview used one fictional review and the updated preview uses three. Full previews are in screenshots at 375, 768 and 1440 pixels.

Preview data and scenario controls live only under scripts/website-builder-preview. The renderer requires explicit tenant data and has no fallback to preview fixtures. The local preview server is not a public application route.

Focused checks
- Website builder rendering and foundation tests
- Website builder TypeScript configuration
- Browser scenarios for all five templates at 375, 390, 430 and 1440 pixels
- Empty, single and multiple reviews, long text and business names, 30 rentals across three categories, alternate photography and branding
- Responsive navigation and custom rental page
