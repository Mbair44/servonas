export const blogBase = "https://servonas.com";
export const blogAuthor = {
  name: "Matthew Bair",
  bio: "Matthew Bair owns Copper State Bounce, an Arizona inflatable rental business, and founded Servonas. He writes about the practical decisions behind running a rental operation.",
  businessUrl: "https://copperstatebounce.com",
};
export const blogLinks = {
  calculator: {href: "/bounce-house-profit-calculator", label: "bounce house profit calculator"},
  party: {href: "/party-rental-software", label: "party rental software"},
  bounce: {href: "/bounce-house-rental-software", label: "bounce house rental software"},
  inflatable: {href: "/inflatable-rental-software", label: "inflatable rental software"},
  signup: {href: "/signup?source=servonas.com", label: "Get started for free"},
} as const;

export const launchSales = [
  {month:"September 2026", cents:300250},
  {month:"October 2026", cents:399800},
  {month:"November 2026", cents:421000},
] as const;
export const formatSales = (cents:number) => new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(cents/100);

export type BlogSection = {id: string; title: string; paragraphs: string[]};
export type BlogArticle = {
  slug: string; title: string; description: string; published: string; sections: BlogSection[];
};
export const blogArticles: BlogArticle[] = [
  {
    slug: "how-to-start-a-bounce-house-rental-business",
    title: "How to Start a Bounce House Rental Business in 2027: Lessons From Our $15,000 Investment",
    description: "Matthew Bair shares how Copper State Bounce started with approximately $15,000, what we bought, and what we learned about launching and marketing rentals.",
    published: "2026-12-21",
    sections: [
      {id:"starting-point",title:"Our starting point",paragraphs:[
        "I launched Copper State Bounce in September 2026. We invested approximately $15,000 to get started. That figure included equipment and business insurance. We already owned a truck and trailer, so their purchase prices were not part of that investment. If you need to buy a vehicle or trailer, your starting budget will look different.",
        "Before you buy inflatables, work backward from the events you can serve. Think about storage, transport, setup time, and the types of events in your area. Get insurance quotes and check local requirements for operating and inspecting inflatables before accepting bookings."
      ]},
      {id:"inventory",title:"What we bought",paragraphs:[
        "Our initial inventory was four standard bounce houses, one combo, one obstacle course, and one slide. The investment also covered blowers, one dolly, stakes, tarps, extension cords, and business insurance.",
        "I would buy the same mix again. The standard units gave us a straightforward starting selection, while the combo, obstacle course, and slide gave customers different options. When comparing equipment, consider the space and access needed for delivery and safe setup. Follow the manufacturer’s instructions and applicable safety requirements."
      ]},
      {id:"seasonality",title:"Consider the season before buying",paragraphs:[
        "Our Halloween-themed inflatable performed well in October. It is now stored outside its season. That experience makes seasonal timing important when I think about equipment purchases. A unit can be popular during its season and still require storage the rest of the year.",
        "For your own plan, list the months when you expect demand, the events that drive it, and where each unit will be stored. Compare a seasonal purchase with a year-round option using conservative booking assumptions."
      ]},
      {id:"launch-marketing",title:"How we approached launch marketing",paragraphs:[
        "Google Ads was our initial advertising channel. Facebook Ads generated our strongest initial return. Your results will depend on your market, creative, and follow-up.",
        "We offered 50% off rentals to the first five bookings. That launch promotion helped generate immediate bookings and build customer reviews. If you try a promotion, decide its limit in advance and check that the discounted price still covers the costs of serving the rental. Ask customers for honest feedback."
      ]},
      {id:"budget",title:"Build your own budget",paragraphs:[
        "Separate the upfront purchase from the costs that recur with every rental or every month. Include delivery, labor, cleaning, maintenance, insurance, storage, advertising, and payment processing where applicable. Our $15,000 starting figure is not a universal startup price.",
        "Use the [calculator] to test your own assumptions, including quieter months. Compare your estimates with our [related] and keep sales separate from profit."
      ]},
      {id:"operations",title:"Prepare for the first booking",paragraphs:[
        "Set up a repeatable process for checking availability, confirming the address and access, taking deposits under your terms, and scheduling pickup. Keep a checklist for inspection, cleaning, and safe setup. A shared schedule can help prevent double bookings as inventory grows.",
        "If you need a dedicated system, compare [bounce] and [inflatable] options against the tasks you actually do. Start with a process your team can follow consistently."
      ]}
    ]
  },
  {
    slug: "how-much-money-can-you-make-renting-bounce-houses",
    title: "How Much Money Can You Make Renting Bounce Houses? Our First Three Months in Business",
    description: "See Copper State Bounce’s first three months of sales, what our $11,210.50 total does and does not tell us, and how to estimate your own rental costs.",
    published: "2026-12-21",
    sections: [
      {id:"first-three-months",title:"Our first three months of sales",paragraphs:[
        "Copper State Bounce launched in September 2026. Here are the sales figures from our first three months.",
        "These are sales figures. They do not tell you our profit. I’m sharing them so you can see the revenue recorded during our launch period without assuming that the same results will apply to another business."
      ]},
      {id:"startup-context",title:"Put the numbers in context",paragraphs:[
        "Our initial investment was approximately $15,000. We started with four standard bounce houses, one combo, one obstacle course, and one slide. The investment included blowers, one dolly, stakes, tarps, extension cords, and business insurance. We already owned our truck and trailer.",
        "Subtracting sales from the initial investment would not establish whether we broke even. We would also need to account for operating expenses and when they were incurred. I haven’t included expense totals here."
      ]},
      {id:"costs",title:"What affects take-home profit?",paragraphs:[
        "For each rental, consider delivery fuel, labor, cleaning, maintenance, and payment fees. Track fixed expenses such as insurance, storage, advertising, and software separately. Include the value of your own time when deciding whether the work fits your goals.",
        "To estimate operating profit, subtract operating expenses from sales for the same period. To assess recovery of your initial investment, track the cash available after expenses over time. Taxes, financing, and equipment replacement can also affect your cash needs."
      ]},
      {id:"seasonality",title:"Why the months may differ",paragraphs:[
        "Our Halloween-themed inflatable performed well in October and is now stored outside its season. Seasonal equipment can affect the mix of rentals you can offer. Three months of sales do not establish a full-year pattern.",
        "Build a month-by-month forecast using your local event calendar. Try a quieter scenario as well as a busy one, and include expenses that continue while equipment is stored."
      ]},
      {id:"marketing",title:"What we learned about getting bookings",paragraphs:[
        "We began with Google Ads. Facebook Ads generated our strongest initial return. We also offered 50% off rentals to the first five bookings, which helped generate immediate bookings and build customer reviews.",
        "When evaluating a promotion, compare the amount collected with the cost of delivery and setup. Track advertising spend and the bookings you can attribute to each channel before increasing your budget."
      ]},
      {id:"forecast",title:"Estimate your own rental results",paragraphs:[
        "Start with your expected rental price, available inventory, and realistic bookings per month. Subtract estimated costs per rental and recurring expenses. Use the [calculator] to explore how changes in volume and season length affect your estimate.",
        "For more on choosing equipment and preparing for launch, read [related]. If your schedule gets hard to manage, compare [party] with your current booking and delivery process."
      ]}
    ]
  }
];
export const articlePath = (article: Pick<BlogArticle, "slug">) => `/blog/${article.slug}`;
export const formatBlogDate = (date: string) => new Intl.DateTimeFormat("en-US", {month:"long", day:"numeric", year:"numeric", timeZone:"UTC"}).format(new Date(date));
