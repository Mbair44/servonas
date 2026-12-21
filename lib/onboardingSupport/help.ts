export const helpArticles={
 registration:{title:"Register and verify your email",steps:["If public registration is paused, join Early Access for updates. Joining the waitlist does not create an account. Existing customers can log in and invited users can use their invitation.","Check your inbox and spam folder for the Servonas verification message.","If the link expired, return to sign in and request a fresh verification email. Use the newest link.","Use the same email address when signing in to resume registration."]},
 google:{title:"Sign in with Google",steps:["Choose Continue with Google and select the account used for registration.","If you used a password previously, sign in with that method first. Avoid creating a second workspace."]},
 resume:{title:"Resume your setup",steps:["Sign in with the verified account that created the workspace.","Open Setup from your dashboard. Your saved goals and settings remain available on another device.","Skip optional tasks or change your goals at any time."]},
 inventory:{title:"Add rental inventory",steps:["Open Rental inventory and add an item with its quantity and rental price.","Save the item, then return to your setup checklist."]},
 bookings:{title:"Create a manual booking",steps:["Open New booking from the dashboard, select inventory and enter customer details.","Review the booking and save it. Online bookings and Stripe are optional."]},
 website:{title:"Publish your website",steps:["Open Website and review your saved draft and template.","Resolve highlighted validation issues, then confirm publication if authorized.","Your draft remains separate from the published website."]},
 online_bookings:{title:"Enable online bookings",steps:["Open Booking settings and review availability, booking rules and required terms.","Enable online booking only when the settings are ready. Manual bookings work independently."]},
 payments:{title:"Verify payment setup",steps:["Open payment setup and choose Continue payment setup.","Complete the requested verification in the secure provider window, then return and refresh status.","If payments or payouts are restricted, review the outstanding requirements."]},
 fees:{title:"Payment fees and payouts",steps:["Review the payment fee tracker for eligible online payments and the current platform fee cap.","Processing fees may apply separately. Net payment proceeds can differ from a bank payout.","Open the payment details for available actual fees. Missing fees are shown as unavailable."]},
 subscription:{title:"Upgrade your subscription",steps:["Compare Growth and Scale in subscription settings and review monthly terms before confirming.","If checkout was abandoned, return to billing and resume it. Stripe Connect is not required.","Access changes after billing confirmation. Refresh billing status if confirmation is delayed."]},
 billing:{title:"Billing and cancellation",steps:["Open billing settings as an owner or administrator to manage an existing subscription.","Review cancellation and plan-change terms in the billing portal before confirming.","If a payment fails, update the payment method in the billing portal and check your billing status."]},
 allowance:{title:"Understand the Starter booking allowance",steps:["Starter includes 10 manually created bookings per billing cycle.","Editing and rescheduling do not use another booking. The dashboard shows your next reset date.","Upgrade to Growth or Scale, or wait for the next cycle. Existing bookings remain accessible."]},
 employees:{title:"Employee permissions",steps:["Ask a workspace owner or administrator to review your role in Team.","Financial and subscription information is limited to authorized roles."]},
 tax:{title:"Tax and delivery settings",steps:["Open business settings and review your tax and delivery configuration.","Confirm applicable rates and charges with your business adviser before enabling them."]},
 communications:{title:"Configure communications",steps:["Review communication settings and consent requirements before enabling customer messages.","Optional communications can stay disabled."]},
 recovery:{title:"Recover from a setup problem",steps:["Check your connection and reload the page to see the latest saved state.","For a failed or interrupted checkout, check billing status before retrying.","If the issue persists, share the support reference and feature name with Servonas support."]}
} as const;
export type HelpTopic=keyof typeof helpArticles;
export function isHelpTopic(value:string):value is HelpTopic{return Object.hasOwn(helpArticles,value);}
export function helpPath(topic:HelpTopic,slug?:string){
 return "/help/"+topic+(slug&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)?"?workspace="+encodeURIComponent(slug):"");
}
export const recoveryMessages={
 verification:"Check your spam folder or request a new verification link. Use the newest link.",
 registration:"Sign in with your original email to resume your saved registration.",
 payments:"Continue payment setup to review outstanding verification requirements.",
 subscription:"Check billing status before retrying checkout. Your existing workspace remains available.",
 website:"Your draft remains saved if the last save succeeded. Review required fields and retry publication.",
 permissions:"Ask a workspace owner or administrator to review your access.",
 configuration:"Review the required settings for this feature. Other workspace features remain available.",
 allowance:"Wait for the next allowance reset or choose an upgrade. Existing bookings remain available."
} as const;

export const helpDestinations:Partial<Record<HelpTopic,{path:string;label:string}>>={
 resume:{path:"/setup",label:"Open setup"},inventory:{path:"/rental-inventory",label:"Open rental inventory"},
 bookings:{path:"/assisted-booking",label:"New manual booking"},website:{path:"/settings/website",label:"Open website settings"},
 online_bookings:{path:"/booking",label:"Open booking settings"},payments:{path:"/setup/payments",label:"Continue payment setup"},
 fees:{path:"/setup/payments/fees",label:"View payment fees"},subscription:{path:"/setup/subscription",label:"Compare plans"},
 billing:{path:"/settings#servonas-subscription",label:"Open billing settings"},allowance:{path:"/setup/subscription",label:"Compare plans"},
 employees:{path:"/team",label:"Open team"},tax:{path:"/settings",label:"Open business settings"},
 communications:{path:"/settings/notifications",label:"Open notification settings"}
};
