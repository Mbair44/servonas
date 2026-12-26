# SMS inbox consent incident

## Read-only investigation, December 22, 2026

The web action authorizes the business workspace and calls replyToConversation. The mobile route independently authorizes the business workspace and calls the same service. The service reserves a request before calling sendTenantTwilioMessage.

The manual_reply branch in messageUsage calls requireExpressCustomerMessageConsent, which reads only active customer_contact_channels rows. A missing row resolves to unknown and raises the local CONSENT_REQUIRED error before the Twilio HTTP request. The catch also masks lookup errors with the same code. The incident customer has an express customer status and express exact-phone SMS ledger entry, no opt-out, and no active contact channel. The supplied failed request has no provider SID in customer_message_send_requests. The supplied successful provider SID is recorded as delivered with source rental_payment_request.

The deposit path checks customer and customer_sms_consents status using resolveCurrentSmsConsent. Its source is not manual_reply, so it skips the contact-channel-only requirement. The common transactional check permits an unknown channel. The manual gate was added in commit 8713475d (PR 1222). Contact channels were seeded by a one-time migration and subsequent SMS consent writes do not consistently create them.

A read-only cross-tenant query found 13 distinct active, unmerged customer/phone pairs in one business with matching primary phone, express ledger status, no customer or ledger opt-out and no active express channel. Eleven also have express customer status. One customer has unconfirmed send requests, including the reported incident. The broader count includes two profiles with incomplete customer status. This is a candidate exposure count, not a count of failed sends. Secondary phones and ambiguous duplicate profiles require separate assessment. No customer records were changed and no messages were sent.

Twilio receives no submission on this failure. Provider-side opt-out state cannot be established from the application database alone; Twilio enforcement remains in place. The ledger's inbound_sms source alone does not prove marketing consent. Failed preflight requests retain their request claim, so an unchanged retry currently reports uncertainty even when no provider call occurred.

## Verification and implementation

Vercel production deployments report main commit e46db576. The latest request has zero tenant SMS send receipts and zero provider SIDs. The application records the supplied automated SID as delivered. Runtime log search for CONSENT_REQUIRED returned no entries. No direct Twilio consent API state was available to verify. The application consumes signed inbound OptOutType and maintains its own ledger; it does not establish that Twilio has an identical opt-in state.

The resolver reads the tenant's exact E.164 ledger entry and active channel opt-outs, follows explicit customer merge links, checks the canonical profile's phone and blocks conflicting identities and revocations. It does not cache consent. Booking workflows retain their booking-specific checks and pass the customer ID to the shared gateway. Marketing requires separate recorded disclosure, timestamp and affirmative marketing evidence in the ledger. Existing generic express status and inbound messages cannot satisfy that requirement. No historical consent records are changed.

The gateway retains Twilio submission and receipt enforcement. A typed local preflight denial releases the inbox request claim, allowing the same request to be retried. Unknown outcomes retain their claim and require reconciliation. Historical claims without a recorded outcome remain protected from automatic resubmission. The web inbox displays the actual message status and includes attachments in its request identity. Mobile continues to use the same reply service.

The branch disables Vercel deployment in vercel.json. Production acceptance remains open until Matthew authorizes and performs an inbox reply and delivery is independently verified. No production messages were sent during this investigation.
