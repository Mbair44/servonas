import React from "react";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import path from "node:path";
import {renderToStaticMarkup} from "react-dom/server";
import {WebsiteTemplate} from "../../lib/website-builder/rendering/WebsiteTemplate";
import {createRenderContext} from "../../lib/website-builder/rendering/presentation";
import {websiteMetadata} from "../../lib/website-builder/rendering/seo";
import {isTemplateId} from "../../lib/website-builder/registry";
import {mayPublishTemplate} from "../../lib/website-builder/policy";
import {previewFixture,applyPreviewScenario} from "./fixtures";

const root=process.cwd();
const port=Number(process.env.WEBSITE_PREVIEW_PORT??4179);
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url??"/",`http://127.0.0.1:${port}`);
  if(url.pathname==="/templates.css"){
   res.writeHead(200,{"content-type":"text/css; charset=utf-8"});
   res.end(await readFile(path.join(root,"lib/website-builder/rendering/templates.css")));return;
  }
  const media=/^\/media\/([a-z]+-(?:800|1600)\.webp)$/.exec(url.pathname);
  if(media){
   const content=await readFile(path.join(root,"assets/website-templates",media[1]));
   res.writeHead(200,{"content-type":"image/webp"});res.end(content);return;
  }
  if(url.pathname==="/book/sample-rentals"){
   res.writeHead(200,{"content-type":"text/html; charset=utf-8"});
   res.end("<!doctype html><html lang='en'><meta name='viewport' content='width=device-width,initial-scale=1'><meta name='robots' content='noindex'><title>Booking preview</title><main><h1>Booking preview</h1><p>This local preview demonstrates the tenant booking link.</p><a href='/'>Return to previews</a></main></html>");return;
  }
  if(url.pathname!=="/"){res.writeHead(404);res.end("Preview route not found");return;}
  const template=url.searchParams.get("template")??"wb_playful";
  if(!isTemplateId(template)){res.writeHead(404);res.end("Unknown template");return;}
  // Local design review uses a simulated Scale entitlement.
  const plan={id:"00000000-0000-4000-8000-000000000999",entitlement_key:"scale",status:"active",starts_at:"2020-01-01",ends_at:null};
  if(!mayPublishTemplate(plan,template)){res.writeHead(403);res.end("Template unavailable");return;}
  const fixture=applyPreviewScenario(previewFixture(template),url.searchParams.get("scenario")??"");
  const pageSlug=url.searchParams.get("page")??"";
  const pageHref=(page:{slug:string})=>`/?template=${template}&page=${encodeURIComponent(page.slug)}`;
  const ctx=createRenderContext({...fixture,pageSlug,pageHref});
  if(!ctx){res.writeHead(404);res.end("Page not found");return;}
  const meta=websiteMetadata(fixture.document,ctx.page,`http://127.0.0.1:${port}${pageHref(ctx.page)}`);
  const html=renderToStaticMarkup(React.createElement("html",{lang:"en"},
   React.createElement("head",null,
    React.createElement("meta",{charSet:"utf-8"}),React.createElement("meta",{name:"viewport",content:"width=device-width, initial-scale=1"}),
    React.createElement("meta",{name:"robots",content:"noindex,nofollow"}),React.createElement("title",null,meta.title),
    React.createElement("meta",{name:"description",content:meta.description}),
    React.createElement("link",{rel:"canonical",href:meta.canonicalUrl}),
    React.createElement("meta",{property:"og:title",content:meta.openGraph.title}),
    React.createElement("meta",{property:"og:description",content:meta.openGraph.description}),
    React.createElement("meta",{property:"og:url",content:meta.openGraph.url}),
    React.createElement("link",{rel:"stylesheet",href:"/templates.css"}),
    React.createElement("style",null,"html,body{margin:0}")),
   React.createElement("body",null,React.createElement(WebsiteTemplate,{ctx}))));
  res.writeHead(200,{"content-type":"text/html; charset=utf-8","cache-control":"no-store"});res.end("<!doctype html>"+html);
 }catch{res.writeHead(404);res.end("Preview unavailable");}
});
server.listen(port,"127.0.0.1",()=>console.log(`Website preview at http://127.0.0.1:${port}`));
