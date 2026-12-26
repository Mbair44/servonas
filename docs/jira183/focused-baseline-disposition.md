# Financial and authorization baseline disposition

These 54 cases were classified in the earlier full-suite run. See [case names and signatures](preflight-test-triage.md). Focused main/candidate reruns and their limitations are in [focused findings](focused-release-findings.md). Other cases retain their prior evidence only. No waiver is implied.

| Test file | Cases | Disposition and remaining gate |
|---|---:|---|
| `assistedRentalBookingAction.test.ts` | 6 | Fixture returns generic booking failure. Re-establish tenant RPC fixture before accepting assisted booking. |
| `checkoutPriceReview.test.ts` | 1 | Price CTA source assertion. Verify displayed authoritative amount with checkout owner. |
| `christmasBookingHandoff.test.ts` | 1 | Campaign price source assertion. Verify dated quote without catalog fallback. |
| `christmasFlowWiring.test.ts` | 1 | Campaign route source assertion. Verify offer handoff. |
| `copperStatePowerRequest.test.ts` | 1 | Power requirement display source assertion. Verify no unconfirmed generator charge. |
| `criticalBookingReleaseGate.test.ts` | 1 | Old RPC name assertion. Verify assisted reservation authorization with booking owner. |
| `directRentalCheckout.test.ts` | 5 | Missing VM bindings prevent checkout assertions. Verify agreement and stale quote guards with repaired harness before checkout acceptance. |
| `jira126AcceptanceRemediation.test.ts` | 1 | Pickup window source assertion. No direct #183 financial gate. |
| `jira144NativeManifest.test.ts` | 2 | Unexpected workflow-policy import and screen assertion. Verify assignment authorization with #127. |
| `jira171AppointmentAcceptance.test.ts` | 1 | Module-mock runtime or dependency failure. Verify notification integration with #171; #183 stubbed dispatch is separate. |
| `jira171AssistedBookingIntegration.test.ts` | 1 | Module-mock runtime or dependency failure. Verify notification integration with #171; #183 stubbed dispatch is separate. |
| `jira171BookingLifecycleIntegration.test.ts` | 1 | Module-mock runtime or dependency failure. Verify notification integration with #171; #183 stubbed dispatch is separate. |
| `jira171DispatchIntegration.test.ts` | 1 | Module-mock runtime or dependency failure. Verify notification integration with #171; #183 stubbed dispatch is separate. |
| `jira171OfficeEntryPoints.test.ts` | 1 | Module-mock runtime or dependency failure. Verify notification integration with #171; #183 stubbed dispatch is separate. |
| `jira171PublicServiceIntegration.test.ts` | 1 | Module-mock runtime or dependency failure. Verify notification integration with #171; #183 stubbed dispatch is separate. |
| `jira171RentalCheckoutIntegration.test.ts` | 1 | Module-mock runtime or dependency failure. Verify notification integration with #171; #183 stubbed dispatch is separate. |
| `jira171ServiceIntegration.test.ts` | 1 | Module-mock runtime or dependency failure. Verify notification integration with #171; #183 stubbed dispatch is separate. |
| `jira173DashboardPolish.test.ts` | 1 | Widget ordering/permissions mismatch. Verify financial widget visibility with #173. |
| `manageBookingLinkControls.test.ts` | 1 | Previous-link wording assertion. Verify original-link policy and revocation behavior. |
| `mobileBookingFoundation.test.ts` | 2 | Versioned booking RPC source mismatch. Verify mobile tenant entitlement and quote checks with #127. |
| `mobileFoundations.test.ts` | 1 | Tab visibility assertion. Verify role navigation with mobile owner. |
| `mobileJobNotes.test.ts` | 2 | Native assignment and retry source assertions. Verify with #127. |
| `mobileRentalSetupInstructions.test.ts` | 1 | Authorization assertion fails. Verify assignment and tenant isolation with #127. |
| `mobileServiceJobFoundation.test.ts` | 1 | Duplicate-key 23505 in creation fixture. Verify creation idempotency with service owner. |
| `packageCheckoutRendering.test.ts` | 3 | Summary assertions. Verify setup charges appear once and deposit basis is accurate. |
| `partyRentalCheckoutConversion.test.ts` | 1 | Summary component source assertion. Verify today and remaining amounts. |
| `partyRentalDateAwareFlow.test.ts` | 1 | Checkout state source assertion. Verify empty checkout cannot submit. |
| `promotionBookingHandoff.test.ts` | 1 | Promo handoff source assertion. Verify server quote includes applicable discount. |
| `publicBookingNumbers.test.ts` | 1 | Delivery display assertion. Verify public visibility policy with booking owner. |
| `publicCheckoutTaxDisplay.test.ts` | 1 | Tax display assertion. Verify authoritative tax amount is displayed. |
| `rentalCheckoutAgreement.test.ts` | 1 | Summary source assertion. Verify policy snapshot and charge amount. |
| `rentalCompletionBilling.test.ts` | 1 | Completion billing source assertion. Verify post-discount collection once under #152. |
| `rentalPaymentPolicy.test.ts` | 1 | Changed pending-payment source assertion. Verify policy and recovery via #183 behavioral coverage. |
| `salesPerformance.test.ts` | 2 | Role and chart assertions. Verify dashboard visibility under #173. |
| `serviceJobQuote.test.ts` | 1 | Invalid synthetic tax classification blocks provider-failure test. Fail-closed observed; correct fixture before tax acceptance. |
| `setupCheckoutPricingDisplay.test.ts` | 1 | Quote shape assertion. Verify server-derived setup and tax totals. |
| `setupPublicDisclosure.test.ts` | 1 | Expected 3 disclosures, found 2. Verify minimum and description before booking. |
| `smartUpsellFinancial.test.ts` | 2 | Deposit basis mismatch (4625 vs 5005 cents), plus source assertion. Resolve tax-inclusive deposit policy with #136 before combined financial acceptance. |
