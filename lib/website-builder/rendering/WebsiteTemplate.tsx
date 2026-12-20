import React from "react";
import type {CSSProperties} from "react";
import type {Destination, Section} from "../document";
import type {TemplateId} from "../registry";
import type {RenderContext, WebsiteImage} from "./presentation";

function Photo({image,hero=false,label="Image coming soon",focal,alt}:{image?:WebsiteImage;hero?:boolean;label?:string;focal?:{x:number;y:number};alt?:string}) {
 if(!image)return <div className="wt-placeholder" role="img" aria-label={label}>
  <svg viewBox="0 0 48 48" aria-hidden="true"><rect x="5" y="8" width="38" height="32" rx="4"/><circle cx="17" cy="19" r="4"/><path d="m7 35 11-10 7 6 8-11 9 15"/></svg>
  <span>{label}</span>
 </div>;
 return <img style={focal?{objectPosition:focal.x+"% "+focal.y+"%"}:undefined} src={image.src} srcSet={image.srcSet} sizes={hero?"(max-width: 760px) 100vw, 65vw":"(max-width: 600px) 100vw, (max-width: 1000px) 50vw, 33vw"}
  alt={alt??image.alt} width={image.width} height={image.height} loading={hero?"eager":"lazy"} fetchPriority={hero?"high":"auto"} />;
}
function Mark({template}:{template:TemplateId}) {
 const shapes:Record<TemplateId,React.ReactNode>={
  wb_playful:<><path d="m20 2 4 10 11-4-5 10 8 7-11 2-4 11-7-9-12 2 6-10-7-8 12 1z"/></>,
  wb_modern:<><path d="M3 3h15v15H3zM22 3h15v15H22zM3 22h15v15H3zM22 22h15v15H22z"/></>,
  wb_signature:<><path d="M20 2 37 20 20 38 3 20zM20 9 30 20 20 31 10 20z"/></>,
  wb_showcase:<><circle cx="20" cy="20" r="17"/><path d="M20 3 12 20l8 17M36 14 20 12 4 25M32 31 25 17 12 20"/></>,
  wb_classic:<><path d="M5 5h30v19c0 7-8 12-15 15C13 36 5 31 5 24zM12 24l8-13 8 13"/></>,
 };
 return <svg className="wt-mark" viewBox="0 0 40 40" aria-hidden="true">{shapes[template]}</svg>;
}
function Brand({ctx}:{ctx:RenderContext}) {
 const logo=ctx.image(ctx.document.header.logoAssetId);
 const home=ctx.document.pages.find(p=>p.kind==="home")!;
 return <a className="wt-brand" href={ctx.pageHref(home)}>{logo?<img src={logo.src} alt="" width="40" height="40"/>:<Mark template={ctx.document.template}/>}<span>{ctx.data.name}</span></a>;
}
function Action({ctx,destination,label,secondary=false}:{ctx:RenderContext;destination:Destination;label?:string;secondary?:boolean}) {
 const href=ctx.href(destination);
 if(!href)return null;
 const target=destination.kind==="page"?ctx.document.pages.find(p=>p.id===destination.pageId):null;
 return <a className={secondary?"wt-link":"wt-button"} href={href}
  {...(destination.kind==="external"?{target:"_blank",rel:"noopener noreferrer"}:{})}>
  {label??(destination.kind==="booking"?"Check availability":target?.title??"Learn more")} <span aria-hidden="true">↗</span>
 </a>;
}
function Navigation({ctx}:{ctx:RenderContext}) {
 const links=ctx.document.navigation.map(n=>{
  const href=ctx.href(n.destination);
  return href?<a key={n.label+href} href={href} aria-current={href===ctx.pageHref(ctx.page)?"page":undefined}
   {...(n.destination.kind==="external"?{target:"_blank",rel:"noopener noreferrer"}:{})}>{n.label}</a>:null;
 });
 return <><nav className="wt-nav" aria-label="Main navigation">{links}</nav>
  <details className="wt-mobile-nav"><summary>Menu <span aria-hidden="true">☰</span></summary>
   <nav aria-label="Mobile navigation">{links}</nav></details></>;
}
function Header({ctx}:{ctx:RenderContext}) {
 return <header className="wt-header"><div className={`wt-header-inner wt-header-${ctx.document.header.layout}`}>
  <Brand ctx={ctx}/><Navigation ctx={ctx}/>
  {ctx.bookingHref&&<div className="wt-header-action"><Action ctx={ctx} destination={{kind:"booking"}} label="Book a rental"/></div>}
 </div></header>;
}
function Hero({ctx,section}:{ctx:RenderContext;section:Section}) {
 const photo=ctx.image(section.mediaIds[0]);
 const focal=section.focalPoints?.[section.mediaIds[0]];
 const eyebrow:Record<TemplateId,string>={wb_playful:"Party rentals · Made for play",wb_modern:"Event rental collection",
  wb_signature:"Events with distinction",wb_showcase:"The rental collection",wb_classic:"Event rental specialists"};
 const copy=<><p className="wt-eyebrow">{eyebrow[ctx.document.template]}</p>
  <h1>{section.heading||ctx.data.name}</h1><p className="wt-hero-body">{section.body}</p>
  <div className="wt-actions">{section.links.map((d,i)=><Action key={i} ctx={ctx} destination={d} secondary={i>0}/>)}</div></>;
 switch(ctx.document.template) {
  case "wb_playful": return <section className={`wt-hero wt-hero-playful wt-hero-layout-${section.layout}`} id={section.id}>
   <div className="wt-hero-copy">{copy}</div><div className="wt-playful-photo"><Photo image={photo} hero focal={focal} alt={section.altTexts?.[section.mediaIds[0]]}/>
    <span className="wt-playful-stamp" aria-hidden="true">LET’S<br/>CELEBRATE ✦</span></div></section>;
  case "wb_modern": return <section className={`wt-hero wt-hero-modern wt-hero-layout-${section.layout}`} id={section.id}>
   <div className="wt-hero-copy">{copy}<span className="wt-modern-rule" aria-hidden="true"/></div>
   <div className="wt-modern-photo"><Photo image={photo} hero focal={focal} alt={section.altTexts?.[section.mediaIds[0]]}/></div></section>;
  case "wb_signature": return <section className={`wt-hero wt-hero-signature wt-hero-layout-${section.layout}`} id={section.id}>
   <div className="wt-hero-copy">{copy}</div><div className="wt-signature-photo"><Photo image={photo} hero focal={focal} alt={section.altTexts?.[section.mediaIds[0]]}/></div></section>;
  case "wb_showcase": return <section className={`wt-hero wt-hero-showcase wt-hero-layout-${section.layout}`} id={section.id}>
   <div className="wt-showcase-photo"><Photo image={photo} hero focal={focal} alt={section.altTexts?.[section.mediaIds[0]]}/></div><div className="wt-hero-copy">{copy}</div>
   <span className="wt-showcase-index" aria-hidden="true">01 / COLLECTION</span></section>;
  case "wb_classic": return <section className={`wt-hero wt-hero-classic wt-hero-layout-${section.layout}`} id={section.id}>
   <div className="wt-classic-frame"><div className="wt-hero-copy">{copy}</div>
    <div className="wt-classic-photo"><Photo image={photo} hero focal={focal} alt={section.altTexts?.[section.mediaIds[0]]}/></div></div></section>;
 }
}
function SectionHeading({section}:{section:Section}) {
 return <div className="wt-section-heading"><h2>{section.heading}</h2>{section.body&&<p>{section.body}</p>}</div>;
}
function SectionContent({ctx,section:s}:{ctx:RenderContext;section:Section}) {
 const {data}=ctx;
 switch(s.type) {
  case "hero": return <Hero ctx={ctx} section={s}/>;
  case "inventory": {
   const items=ctx.inventory(s.inventoryIds,s.categoryIds);
   return <><SectionHeading section={s}/>{items.length?<div className="wt-inventory-grid">
    {items.map(item=><article className="wt-item" key={item.id}>
     <div className="wt-item-photo"><Photo image={ctx.image(item.imageId)} label="Photo coming soon"/></div>
     <div className="wt-item-copy">{item.category&&<p className="wt-item-category">{item.category}</p>}<h3>{item.name}</h3><p>{item.description}</p>
      {item.priceCents!==null&&<p className="wt-price">From {new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",minimumFractionDigits:item.priceCents%100===0?0:2,maximumFractionDigits:2}).format(item.priceCents/100)}</p>}
      {ctx.bookingHref&&<Action ctx={ctx} destination={{kind:"booking"}} label="Check availability"/>}
     </div></article>)}</div>:<p className="wt-empty">Our rental collection is being updated. Please contact us for availability.</p>}</>;
  }
  case "gallery": return <><SectionHeading section={s}/><div className="wt-gallery-grid">
   {s.mediaIds.map(id=><div className="wt-gallery-photo" key={id}><Photo image={ctx.image(id)} focal={s.focalPoints?.[id]} alt={s.altTexts?.[id]}/></div>)}
  </div>{!s.mediaIds.length&&<p className="wt-empty">Gallery photos are coming soon.</p>}</>;
  case "service_areas": return <><SectionHeading section={s}/><ul className="wt-areas">
   {data.areas.filter(a=>a.businessId===data.businessId).map(a=><li key={a.name}>{a.name}</li>)}
  </ul></>;
  case "reviews": if(!data.reviews.some(r=>r.businessId===data.businessId && r.quote.trim()))return null;
  return <><SectionHeading section={s}/><div className="wt-review-grid">
   {data.reviews.filter(r=>r.businessId===data.businessId && r.quote.trim()).map((r,i)=><blockquote key={i}>
    <span aria-label={`${Math.min(5,Math.max(0,Math.floor(r.rating)))} out of 5 stars`}>{"★".repeat(Math.min(5,Math.max(0,Math.floor(r.rating))))}{"☆".repeat(5-Math.min(5,Math.max(0,Math.floor(r.rating))))}</span>
    <p>“{r.quote}”</p><cite>{r.author}</cite></blockquote>)}</div></>;
  case "faq": return <><SectionHeading section={s}/><div className="wt-faq-list">
   {s.faqs.map((f,i)=>s.layout==="accordion"?<details key={i}><summary>{f.question}</summary><p>{f.answer}</p></details>:
    <div key={i}><h3>{f.question}</h3><p>{f.answer}</p></div>)}</div></>;
  case "cta": return <><SectionHeading section={s}/><div className="wt-actions">
   {s.links.map((d,i)=><Action key={i} ctx={ctx} destination={d} secondary={i>0}/>)}</div></>;
  case "contact": return <><SectionHeading section={s}/><address className="wt-contact">
   {data.phone&&<a href={"tel:"+data.phone.replace(/[^+\d]/g,"")}>{data.phone}</a>}
   {data.email&&<a href={"mailto:"+encodeURIComponent(data.email)}>{data.email}</a>}
  </address></>;
  case "footer": return <><Brand ctx={ctx}/><p>{s.body}</p><div className="wt-actions">
   {s.links.map((d,i)=><Action key={i} ctx={ctx} destination={d} secondary/>)}</div><small>Powered by Servonas</small></>;
  case "rich_text": return <><SectionHeading section={s}/><div className="wt-rich">
   {s.blocks.map((b,i)=>b.type==="heading"?<h3 key={i}>{b.text}</h3>:b.type==="bullet"?<p className="wt-bullet" key={i}>• {b.text}</p>:<p key={i}>{b.text}</p>)}</div></>;
 }
}
function SectionView({ctx,section}:{ctx:RenderContext;section:Section}) {
 if(!section.visible)return null;
 if(section.type==="reviews" && !ctx.data.reviews.some(r=>r.businessId===ctx.data.businessId && r.quote.trim()))return null;
 if(section.type==="hero")return <Hero ctx={ctx} section={section}/>;
 const className=`wt-section wt-${section.type} wt-layout-${section.layout} wt-responsive-${section.responsive}`;
 if(section.type==="footer")return <footer className={className} id={section.id}><SectionContent ctx={ctx} section={section}/></footer>;
 return <section className={className} id={section.id}><SectionContent ctx={ctx} section={section}/></section>;
}
// Server component. Import the stylesheet in the host route when public integration is approved.
export function WebsiteTemplate({ctx}:{ctx:RenderContext}) {
 const tokens=ctx.document.tokens;
 const rgb=([1,3,5] as const).map(i=>parseInt(tokens.primary.slice(i,i+2),16)/255)
  .map(c=>c<=0.04045?c/12.92:Math.pow((c+0.055)/1.055,2.4));
 const luminance=rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722;
 const secondaryRgb=([1,3,5] as const).map(i=>parseInt(tokens.secondary.slice(i,i+2),16)/255)
  .map(c=>c<=0.04045?c/12.92:Math.pow((c+0.055)/1.055,2.4));
 const secondaryLum=secondaryRgb[0]*0.2126+secondaryRgb[1]*0.7152+secondaryRgb[2]*0.0722;
 const style={"--wt-on-secondary":secondaryLum>0.179?"#000000":"#ffffff","--wt-primary":tokens.primary,"--wt-secondary":tokens.secondary,"--wt-bg":tokens.background,
  "--wt-on-primary":luminance>0.179?"#000000":"#ffffff"} as CSSProperties;
 const template:TemplateId=ctx.document.template;
 return <div className={`wt-site wt-${template.slice(3)} wt-font-${tokens.font} wt-buttons-${ctx.document.appearance?.button??"solid"}`} style={style}>
  <a className="wt-skip" href="#wt-main">Skip to content</a>
  <Header ctx={ctx}/><main id="wt-main">
   {ctx.page.kind!=="home"&&<div className="wt-page-title"><p className="wt-eyebrow">{ctx.data.name}</p><h1>{ctx.page.title}</h1><p>{ctx.page.description}</p></div>}
   {ctx.page.sections.filter(s=>s.type!=="footer").map(s=><SectionView key={s.id} ctx={ctx} section={s}/>)}
  </main>
  {ctx.page.sections.filter(s=>s.type==="footer").map(s=><SectionView key={s.id} ctx={ctx} section={s}/>)}
 </div>;
}
