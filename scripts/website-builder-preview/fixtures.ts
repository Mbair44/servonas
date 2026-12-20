import {templates, type TemplateId, type SectionType, layouts} from "../../lib/website-builder/registry";
import type {WebsiteDocument, Section, Page} from "../../lib/website-builder/document";
import type {WebsitePresentation} from "../../lib/website-builder/rendering/presentation";

const uid=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const names:Record<TemplateId,string>={wb_playful:"Sunnyday Party Co.",wb_modern:"Northline Event Rentals",
 wb_signature:"Maison Event Atelier",wb_showcase:"Fieldwork Rental Co.",wb_classic:"Heritage Event Supply"};
const headlines:Record<TemplateId,string>={wb_playful:"Big fun starts here.",wb_modern:"Rentals for the modern event.",
 wb_signature:"An affair to remember.",wb_showcase:"Explore the collection.",wb_classic:"Your trusted event rental partner."};
const descriptions:Record<TemplateId,string>={wb_playful:"Bounce houses, party tents and colorful extras for celebrations the whole family will love.",
 wb_modern:"Thoughtfully selected furniture, tents and finishing touches for events of every scale.",
 wb_signature:"Refined furnishings and timeless details for weddings, receptions and extraordinary gatherings.",
 wb_showcase:"Discover distinctive tables, seating and tent collections for your next outdoor celebration.",
 wb_classic:"Dependable tents, tables and seating for weddings, community events and family celebrations."};
const heroNames:Record<TemplateId,string>={wb_playful:"playful",wb_modern:"modern",wb_signature:"signature",wb_showcase:"showcase",wb_classic:"classic"};
export function previewFixture(template:TemplateId):{document:WebsiteDocument;data:WebsitePresentation} {
 const businessId=uid(900);
 const hero=heroNames[template];
 const mediaNames=[hero,"bounce","tent","floral","setup","showcase","modern"];
 const images=[...new Set(mediaNames)].map((name,i)=>({id:uid(100+i),businessId,
  src:`/media/${name}-1600.webp`,srcSet:`/media/${name}-800.webp 800w, /media/${name}-1600.webp 1600w`,
  alt:({playful:"Colorful inflatable castle at an outdoor party",modern:"Contemporary white lounge furniture in a courtyard",
   signature:"Candlelit wedding tables beneath an ivory marquee",showcase:"Wood chairs and long tables under a garden tent",
   classic:"Formal banquet room with round tables and chandeliers",bounce:"Bounce house being set up",
   tent:"Outdoor event tent setup",floral:"Floral event arrangement",setup:"Event team setting up a tent"} as Record<string,string>)[name],
  width:1600,height:1067}));
 const imageId=(name:string)=>images.find(i=>i.src.includes("/"+name+"-"))!.id;
 const inventory=[
  {id:uid(201),businessId,active:true,name:template==="wb_playful"?"Pastel Castle Bounce House":"Garden Lounge Collection",
   description:template==="wb_playful"?"A cheerful inflatable castle for birthdays and backyard celebrations.":"Comfortable seating with a clean finish for elegant gatherings.",
   imageId:imageId(hero),category:template==="wb_playful"?"Inflatables":"Lounge furniture",priceCents:template==="wb_playful"?22500:45000},
  {id:uid(202),businessId,active:true,name:"Outdoor Event Tent",description:"A versatile covered space for dining and celebrations.",imageId:imageId("tent"),category:"Tents",priceCents:65000},
  {id:uid(203),businessId,active:true,name:"Garden Reception Set",description:"Coordinated tables and chairs for a welcoming reception.",imageId:imageId("showcase"),category:"Tables and seating",priceCents:38000},
 ];
 let next=300;
 const section=(type:SectionType,overrides:Partial<Section>={}):Section=>({
  id:uid(next++),type,visible:true,layout:layouts[type][0],responsive:"stack",mediaIds:[],inventoryIds:[],
  heading:"",body:"",links:[],blocks:[],faqs:[],...overrides});
 const homeId=uid(1),aboutId=uid(2),faqId=uid(3),contactId=uid(4),rentalsId=uid(5);
 const booking={kind:"booking"} as const;
 const heroLayout=template==="wb_signature"||template==="wb_showcase"?"full":"split";
 const home:Page={id:homeId,kind:"home",slug:"",title:"Home",description:"",inNavigation:false,sections:[
  section("hero",{layout:heroLayout,heading:headlines[template],body:descriptions[template],mediaIds:[imageId(hero)],
   links:[booking,{kind:"page",pageId:rentalsId}]}),
  section("inventory",{layout:template==="wb_classic"||template==="wb_showcase"?"list":"cards",
   heading:"Featured rentals",body:"Explore a few favorites from our collection.",inventoryIds:inventory.map(i=>i.id)}),
  section("gallery",{heading:"Event inspiration",body:"Ideas for your next celebration.",mediaIds:[imageId("tent"),imageId("floral"),imageId("setup")]}),
  section("service_areas",{heading:"Where we deliver",body:"Ask us about delivery and setup in your area."}),
  section("reviews",{heading:"From our customers"}),
  section("faq",{heading:"Frequently asked questions",faqs:[
   {question:"Do you deliver and set up?",answer:"Delivery and setup options depend on your location and rental selection. Contact our team for details."},
   {question:"How do I reserve a rental?",answer:"Check availability for your event date and follow the booking steps to request a reservation."},
  ]}),
  section("cta",{heading:"Ready to plan your event?",body:"Check your date and explore availability.",links:[booking]}),
  section("contact",{heading:"Contact our team"}),
  section("footer",{body:"Event rentals for memorable gatherings.",links:[{kind:"page",pageId:contactId}]}),
 ]};
 if(template==="wb_signature") {
  const gallery=home.sections.splice(2,1)[0];
  home.sections.splice(1,0,gallery);
 }
 if(template==="wb_modern") {
  const areas=home.sections.splice(3,1)[0];
  home.sections.splice(2,0,areas);
 }
 const page=(id:string,kind:Page["kind"],slug:string,title:string,sections:Section[]):Page=>({
  id,kind,slug,title,description:`Learn more about ${title.toLowerCase()} at ${names[template]}.`,inNavigation:true,sections});
 const pages=[home,
  page(rentalsId,"custom","collection","Rentals",[section("inventory",{heading:"Rental collection",inventoryIds:inventory.map(i=>i.id)}),section("footer")]),
  page(aboutId,"about","about","About",[section("rich_text",{heading:"Our approach",blocks:[{type:"paragraph",text:"We help plan thoughtful events with dependable equipment and attentive service."}]}),section("footer")]),
  page(faqId,"faq","faq","FAQ",[section("faq",{heading:"Rental questions",faqs:home.sections.find(s=>s.type==="faq")!.faqs}),section("footer")]),
  page(contactId,"contact","contact","Contact",[section("contact",{heading:"Get in touch"}),section("footer")]),
 ];
 const document:WebsiteDocument={schemaVersion:1,template,templateVersion:1,tokens:templates[template].tokens,
  header:{logoAssetId:null,layout:"inline"},seo:{title:names[template],description:descriptions[template]},
  navigation:[{label:"Rentals",destination:{kind:"page",pageId:rentalsId}},{label:"About",destination:{kind:"page",pageId:aboutId}},
   {label:"FAQ",destination:{kind:"page",pageId:faqId}},{label:"Contact",destination:{kind:"page",pageId:contactId}}],pages};
 const data:WebsitePresentation={businessId,name:names[template],phone:"(602) 555-0142",email:"events@example.com",images,inventory,
  areas:["Phoenix","Scottsdale","Tempe","Mesa"].map(name=>({businessId,name})),
  reviews:[
   {businessId,author:"Sample client",quote:"The setup was thoughtful, and everything arrived ready for our event.",rating:5},
   {businessId,author:"Sample event planner",quote:"The team helped us choose the right pieces and kept the delivery on schedule.",rating:5},
   {businessId,author:"Sample host",quote:"Everything looked wonderful when our guests arrived. The pickup was just as smooth.",rating:5},
  ],
  booking:{businessId,publicSlug:"sample-rentals",enabled:true}};
 return {document,data};
}

// Local preview scenarios only. Production presentation requires explicit tenant data.
export function applyPreviewScenario(fixture:ReturnType<typeof previewFixture>,scenario:string) {
 const {data}=fixture;
 if(scenario==="empty"){data.inventory=[];data.reviews=[];}
 if(scenario==="single")data.reviews=[data.reviews[0]];
 if(scenario==="long"){
  data.name="The Very Long Regional Event Rental and Celebration Supply Company";
  data.reviews=[{businessId:data.businessId,author:"Sample event coordinator",rating:5,
   quote:"The team coordinated delivery, setup and pickup with exceptional care. ".repeat(12)}];
 }
 if(scenario==="catalog"){
  const base=[...data.inventory];
  const collections=[
   ["Garden Lounge Set","Ivory Sofa Pair","Velvet Lounge Chairs","Outdoor Sectional","Low Coffee Table","Rattan Lounge Set","Cocktail Lounge","Modern Loveseat","Accent Chair Pair","Patio Lounge Set"],
   ["Clear Span Tent","Sailcloth Tent","Frame Tent","Garden Canopy","Reception Tent","High Peak Tent","Cocktail Canopy","Marquee Tent","Patio Tent","Event Pavilion"],
   ["Round Banquet Table","Crossback Chairs","Farmhouse Table","Chiavari Chairs","Cocktail Tables","Harvest Table","Bistro Seating","Ceremony Chairs","Folding Banquet Set","Reception Table Set"],
  ];
  data.inventory=collections.flatMap((names,categoryIndex)=>names.map((name,i)=>({
   ...base[categoryIndex],id:"00000000-0000-4000-8000-"+String(500+categoryIndex*10+i).padStart(12,"0"),
   name,priceCents:base[categoryIndex].priceCents!+i*2500
  })));
  for(const page of fixture.document.pages) for(const section of page.sections)
   if(section.type==="inventory")section.inventoryIds=[];
 }
 if(scenario==="bright"){
  data.name="Bright Events";
  fixture.document.tokens={...fixture.document.tokens,primary:"#fff3a0",secondary:"#202020",background:"#fff8e7"};
  const hero=fixture.document.pages[0].sections.find(s=>s.type==="hero")!;
  const image=data.images.find(i=>i.src.includes("modern-"))??data.images.find(i=>i.src.includes("tent-"))??data.images[1];
  hero.mediaIds=[image.id];
 }
 return fixture;
}
