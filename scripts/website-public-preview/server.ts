// Local-only fixture harness. No database, auth or production routes are used.
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import path from "node:path";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {WebsiteTemplate} from "../../lib/website-builder/rendering/WebsiteTemplate";
import {createRenderContext} from "../../lib/website-builder/rendering/presentation";
import {isTemplateId} from "../../lib/website-builder/registry";
import {publishedDocument,publicPagePath} from "../../lib/website-builder/public-contract";
import {previewFixture,applyPreviewScenario} from "../website-builder-preview/fixtures";
const port=Number(process.env.WEBSITE_PUBLIC_PREVIEW_PORT??4191);
createServer(async(req,res)=>{
 try{
  const url=new URL(req.url??"/",`http://127.0.0.1:${port}`);
  if(url.pathname==="/styles.css"){
   res.writeHead(200,{"Content-Type":"text/css"});return res.end(await readFile("components/website-editor/preview.css"));
  }
  const media=/^\/media\/([a-z]+-(?:800|1600)\.webp)$/.exec(url.pathname);
  if(media){res.writeHead(200,{"Content-Type":"image/webp"});return res.end(await readFile(path.join("assets/website-templates",media[1])));}
  const parts=url.pathname.split("/").filter(Boolean),template=parts[1],slug=parts[2]??"";
  if(parts[0]!=="sites"||!isTemplateId(template)||parts.length>3){res.writeHead(404);return res.end();}
  const fixture=applyPreviewScenario(previewFixture(template),url.searchParams.get("scenario")??"");
  const b=fixture.data.businessId,site="00000000-0000-4000-8000-000000000777",revision="00000000-0000-4000-8000-000000000778";
  const document=publishedDocument({businessId:b,siteId:site,pointer:revision,revision:{id:revision,business_id:b,site_id:site,document:fixture.document}});
  const base="/sites/"+template;
  const ctx=createRenderContext({document,data:fixture.data,pageSlug:slug,pageHref:p=>publicPagePath(base,p.slug),
   bookingHref:url.searchParams.has("noBooking")?null:"/booking-preview"});
  if(!ctx){res.writeHead(404);return res.end();}
  const markup=renderToStaticMarkup(React.createElement(WebsiteTemplate,{ctx}));
  const title=ctx.page.seoTitle||ctx.page.title;
  res.writeHead(200,{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"});
  res.end(`<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${title.replace(/[<>&"]/g,"")}</title><link rel="stylesheet" href="/styles.css"><style>html,body{margin:0}.wt-public-container{container:wt-preview / inline-size}</style></head><body><div class="wt-public-container">${markup}</div></body></html>`);
 }catch{res.writeHead(404);res.end();}
}).listen(port,"127.0.0.1",()=>console.log("Local public renderer fixture at "+port));
