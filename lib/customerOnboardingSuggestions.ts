// Suggestions for future confirmation screens. These values are never applied
// by provisioning or to existing workspaces.
export const rentalSetupSuggestions={
 rentalPeriod:"calendar_day",
 additionalDayPricing:"full_price",
 depositPercent:50,
 balanceDue:"on_delivery",
 businessHours:{days:[0,1,2,3,4,5,6],opens:"08:00",closes:"20:00"},
 categories:["Bounce houses","Water slides","Tables and chairs","Tents","Other"],
 fulfillment:"customer_choice",
 timezone:"from_confirmed_location",
 stripe:"optional"
} as const;
