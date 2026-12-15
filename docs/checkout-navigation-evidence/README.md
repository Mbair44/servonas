# Checkout navigation acceptance

The package Continue handler previously set checkout state without scrolling. The existing focus helper used preventScroll and retried for only twelve frames. Individual rentals separately scrolled to the page top. Back navigation had no positioning step.

The shared navigation hook requests a destination and positions its heading after the destination mounts and the browser commits layout. It accounts for the public sticky header, uses immediate scrolling, and leaves initial navigation and ordinary edits alone. Native invalid fields are positioned on validation. Package transitions use the existing transition guard.

The images show a local synthetic furniture-package fixture at 390px. They capture the Continue control before navigation and the reservation heading afterward.

## Production acceptance checklist

- On a tenant with package checkout enabled, select a furniture package and continue from the bottom of the catalog. Confirm the reservation heading and first available field are visible below the header.
- Repeat with an inflatable, an individual rental, multiple packages, and a mixed cart where enabled.
- Repeat with the fixed Christmas offer and verify the dates remain unchanged.
- Navigate back and forward. Check invalid fields, correction, and rapid repeated Continue clicks.
- Check mobile widths 375, 390 and 430, tablet 768, and desktop 1280 and 1440 in Safari and Chrome. Repeat with reduced motion and slow network.
- Verify quantities, add-ons, setup, discounts and customer details persist. Use the established owner-approved payment and invoice acceptance procedure.

## Related work

Repository records for Jira #39 cover setup pricing, assisted booking and amendments. Setup availability warnings may overlap that work and should be reviewed against the current ticket. Generator recommendations and customer-facing generator copy belong to the power requirement and catalog recommendation paths. Live Jira status and the Power Requirements ticket could not be verified from this repository. No pricing, inventory, payment or recommendation rules were changed.
