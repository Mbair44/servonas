export const sectionTypes = ["hero","gallery","inventory","service_areas","reviews","faq","cta","contact","footer","rich_text"] as const;
export type SectionType = typeof sectionTypes[number];
export const templateIds = ["wb_playful","wb_modern","wb_signature","wb_showcase","wb_classic"] as const;
export type TemplateId = typeof templateIds[number];
export type Plan = "starter"|"growth"|"scale";
export const layouts = {
 hero:["split","full"], gallery:["grid","strip"], inventory:["cards","list"],
 service_areas:["list","cards"], reviews:["cards","list"], faq:["accordion","list"],
 cta:["banner","center"], contact:["split","stack"], footer:["columns","stack"], rich_text:["standard","wide"],
} as const satisfies Record<SectionType, readonly string[]>;
export type DesignTokens = {primary:string; secondary:string; background:string; font:"sans"|"serif"|"rounded"};
export type TemplateDefinition = {
 id:TemplateId; version:1; plans:readonly Plan[]; tokens:DesignTokens;
 supportedSections:readonly SectionType[]; layouts:typeof layouts;
 defaultOrder:readonly SectionType[];
 defaultPages:readonly {kind:"home"|"about"|"contact"|"faq";slug:string;sections:readonly SectionType[]}[];
};
const order = ["hero","inventory","gallery","service_areas","reviews","faq","cta","contact","footer"] as const;
const definition = (id:TemplateId, plans:readonly Plan[], tokens:DesignTokens):TemplateDefinition => ({
 id,version:1,plans,tokens,supportedSections:sectionTypes,layouts,defaultOrder:order,defaultPages:[
  {kind:"home",slug:"",sections:order},
  {kind:"about",slug:"about",sections:["rich_text","reviews","cta","footer"]},
  {kind:"contact",slug:"contact",sections:["contact","cta","footer"]},
  {kind:"faq",slug:"faq",sections:["faq","cta","footer"]},
 ],
});
export const templates:Record<TemplateId,TemplateDefinition> = {
 wb_playful:definition("wb_playful",["starter","growth","scale"],{primary:"#E44C78",secondary:"#23304D",background:"#FFF8F2",font:"rounded"}),
 wb_modern:definition("wb_modern",["starter","growth","scale"],{primary:"#1769F5",secondary:"#0B1733",background:"#FFFFFF",font:"sans"}),
 wb_signature:definition("wb_signature",["growth","scale"],{primary:"#785B45",secondary:"#29221F",background:"#FAF6EF",font:"serif"}),
 wb_showcase:definition("wb_showcase",["growth","scale"],{primary:"#007F86",secondary:"#172B39",background:"#FFFFFF",font:"sans"}),
 wb_classic:definition("wb_classic",["growth","scale"],{primary:"#234778",secondary:"#17243C",background:"#F8F5EF",font:"serif"}),
};
export const isTemplateId = (v:unknown):v is TemplateId => typeof v === "string" && (templateIds as readonly string[]).includes(v);
