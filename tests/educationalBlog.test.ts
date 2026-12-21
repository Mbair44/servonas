import test from "node:test";
import assert from "node:assert/strict";
import {articlePath,blogArticles,blogLinks,formatSales,launchSales} from "../lib/educationalBlog.ts";
import {publicSitemapXml} from "../lib/locationSitemap.ts";

test("launch sales add up to the owner-approved total",()=>{
 assert.deepEqual(launchSales.map(row=>row.cents),[300250,399800,421000]);
 assert.equal(launchSales.reduce((sum,row)=>sum+row.cents,0),1121050);
 assert.equal(formatSales(1121050),"$11,210.50");
});
test("published articles have unique paths, sections and descriptions",()=>{
 assert.equal(blogArticles.length,2);
 assert.equal(new Set(blogArticles.map(articlePath)).size,2);
 for(const article of blogArticles){
  assert.match(article.slug,/^[a-z0-9-]+$/);
  assert.equal(article.published,"2026-12-21");
  assert.ok(article.description.length>50);
  assert.equal(new Set(article.sections.map(s=>s.id)).size,article.sections.length);
  assert.ok(article.sections.every(s=>s.paragraphs.length>0));
 }
});
test("sitemap includes both article paths and the index",()=>{
 const paths=["blog",...blogArticles.map(articlePath)];
 const xml=publicSitemapXml("https://servonas.com",paths.map(slug=>({slug,updated_at:null})));
 for(const path of paths)assert.ok(xml.includes(`<loc>${new URL(path,"https://servonas.com").href}</loc>`));
 assert.equal(blogLinks.signup.href,"/signup?source=servonas.com");
});
