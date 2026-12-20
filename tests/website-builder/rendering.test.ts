import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {previewFixture} from "../../scripts/website-builder-preview/fixtures";
import {validateDocument} from "../../lib/website-builder/document";
import {createDefaultWebsiteDocument} from "../../lib/website-builder/default-document";
import {templateIds} from "../../lib/website-builder/registry";
import {mayPublishTemplate} from "../../lib/website-builder/policy";
import {createRenderContext} from "../../lib/website-builder/rendering/presentation";
import {WebsiteTemplate} from "../../lib/website-builder/rendering/WebsiteTemplate";

const pageHref=(p:{slug:string})=>"/?page="+p.slug;
test("all templates render approved sections and custom pages",()=>{
 for(const id of templateIds){
  const fixture=previewFixture(id);
  const ctx=createRenderContext({...fixture,pageSlug:"",pageHref});
  assert.ok(ctx,id);
  const html=renderToStaticMarkup(React.createElement(WebsiteTemplate,{ctx}));
  assert.match(html,new RegExp("wt-"+id.slice(3)));
  assert.match(html,/wt-mobile-nav/);
  assert.match(html,/wt-inventory/);
  assert.match(html,/wt-faq/);
  const custom=createRenderContext({...fixture,pageSlug:"collection",pageHref});
  assert.equal(custom?.page.title,"Rentals");
 }
});
test("presentation filters tenant data and handles missing images, empty inventory and long names",()=>{
 const fixture=previewFixture("wb_modern");
 fixture.data.name="Very Long Business Name ".repeat(15);
 fixture.data.images=fixture.data.images.map(i=>({...i,businessId:"other"}));
 fixture.data.inventory=fixture.data.inventory.map(i=>({...i,businessId:"other"}));
 fixture.data.areas=[{businessId:"other",name:"Private area"}];
 fixture.data.reviews=[{businessId:"other",author:"Private author",quote:"Private quote",rating:5}];
 fixture.data.booking={businessId:"other",publicSlug:"other",enabled:true};
 const ctx=createRenderContext({...fixture,pageSlug:"",pageHref});
 assert.ok(ctx);
 const html=renderToStaticMarkup(React.createElement(WebsiteTemplate,{ctx}));
 assert.match(html,/Image coming soon/);
 assert.match(html,/collection is being updated/);
 assert.doesNotMatch(html,/Private area|Private author|\/book\/other/);
 assert.equal(ctx.bookingHref,null);
 assert.equal(createRenderContext({...fixture,pageSlug:"missing",pageHref}),null);
});
test("template selection follows current plan rules",()=>{
 const row={id:"test",entitlement_key:"starter",status:"active",starts_at:"2020-01-01",ends_at:null};
 for(const id of templateIds){
  assert.equal(mayPublishTemplate(row,id),id==="wb_playful"||id==="wb_modern");
  assert.equal(mayPublishTemplate({...row,entitlement_key:"growth"},id),true);
  assert.equal(mayPublishTemplate({...row,entitlement_key:"scale"},id),true);
 }
});

test("default documents validate for each template",()=>{
 for(const id of templateIds){
  const document=createDefaultWebsiteDocument(id,"Example Event Rentals");
  assert.equal(validateDocument(document),true);
  assert.equal(document.pages.filter(p=>p.kind==="custom").length,1);
 }
});

test("empty tenant data never falls back to preview reviews, inventory or media",()=>{
 for(const template of templateIds){
  const fixture=previewFixture(template);
  fixture.data.reviews=[];
  fixture.data.inventory=[];
  fixture.data.images=[];
  fixture.data.areas=[];
  fixture.data.phone=null;
  fixture.data.email=null;
  const ctx=createRenderContext({...fixture,pageSlug:"",pageHref});
  assert.ok(ctx);
  const html=renderToStaticMarkup(React.createElement(WebsiteTemplate,{ctx}));
  assert.doesNotMatch(html,/Sample client|Sample host|Garden Lounge Collection|events@example.com|\/media\//);
  assert.doesNotMatch(html,/wt-review-grid/);
  assert.match(html,/collection is being updated/);
 }
});
