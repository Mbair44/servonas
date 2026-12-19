import {templates, layouts, type TemplateId, type SectionType} from "./registry";
import type {WebsiteDocument, Section, Page} from "./document";

const copy:Record<TemplateId,{heading:string;body:string}> = {
 wb_playful:{heading:"Big fun starts here.",body:"Colorful rentals for birthdays, backyard parties and celebrations for the whole family."},
 wb_modern:{heading:"Rentals for the modern event.",body:"Thoughtfully selected furniture, tents and finishing touches for events of every scale."},
 wb_signature:{heading:"An affair to remember.",body:"Refined furnishings and timeless details for weddings and extraordinary gatherings."},
 wb_showcase:{heading:"Explore the collection.",body:"Discover distinctive tables, seating and tent collections for your next event."},
 wb_classic:{heading:"Your trusted event rental partner.",body:"Dependable tents, tables and seating for weddings, community events and family celebrations."},
};
// Draft defaults are editable and contain no tenant inventory, media or testimonials.
export function createDefaultWebsiteDocument(template:TemplateId,businessName:string,makeId:()=>string=()=>crypto.randomUUID()):WebsiteDocument {
 const definition=templates[template];
 const section=(type:SectionType,values:Partial<Section>={}):Section=>({
  id:makeId(),type,visible:true,layout:layouts[type][0],responsive:"stack",mediaIds:[],inventoryIds:[],
  heading:"",body:"",links:[],blocks:[],faqs:[],...values,
 });
 const page=(kind:Page["kind"],slug:string,title:string,sections:Section[]):Page=>({
  id:makeId(),kind,slug,title,description:"",inNavigation:kind!=="home",sections,
 });
 const footer=()=>section("footer",{body:"Event rentals for memorable gatherings."});
 const booking={kind:"booking"} as const;
 const home=page("home","","Home",[
  section("hero",{...copy[template],layout:template==="wb_signature"||template==="wb_showcase"?"full":"split",links:[booking]}),
  section("inventory",{heading:"Featured rentals",body:"Explore favorites from our rental collection.",
   layout:template==="wb_classic"||template==="wb_showcase"?"list":"cards"}),
  section("gallery",{heading:"Event inspiration",body:"Ideas for your next celebration."}),
  section("service_areas",{heading:"Where we deliver",body:"Contact our team to confirm delivery options."}),
  section("reviews",{heading:"From our customers"}),
  section("faq",{heading:"Frequently asked questions",faqs:[
   {question:"How do I reserve a rental?",answer:"Check availability for your date and follow the booking instructions."},
   {question:"Do you offer delivery?",answer:"Contact our team to confirm delivery and setup options for your location."},
  ]}),
  section("cta",{heading:"Ready to plan your event?",body:"Check availability for your date.",links:[booking]}),
  section("contact",{heading:"Contact our team"}),footer(),
 ]);
 const collection=page("custom","collection","Rentals",[section("inventory",{heading:"Rental collection"}),footer()]);
 const about=page("about","about","About",[section("rich_text",{heading:"Our approach",
  blocks:[{type:"paragraph",text:"We help bring celebrations together with thoughtfully selected rentals and attentive service."}]}),footer()]);
 const faq=page("faq","faq","FAQ",[section("faq",{heading:"Rental questions",faqs:home.sections.find(s=>s.type==="faq")!.faqs}),footer()]);
 const contact=page("contact","contact","Contact",[section("contact",{heading:"Get in touch"}),footer()]);
 const pages=[home,collection,about,faq,contact];
 return {schemaVersion:1,template,templateVersion:1,tokens:{...definition.tokens},header:{logoAssetId:null,layout:"inline"},
  seo:{title:businessName.slice(0,180),description:copy[template].body},pages,
  navigation:[collection,about,faq,contact].map(p=>({label:p.title,destination:{kind:"page",pageId:p.id}}))};
}
