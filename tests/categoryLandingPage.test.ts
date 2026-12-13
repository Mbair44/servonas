import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";

const read=(path:string)=>readFile(new URL(`../${path}`,import.meta.url),"utf8");

test("custom domains resolve published category pages instead of returning an early 404",async()=>{
 const route=await read("app/sites/domain/[domain]/[promotionSlug]/page.tsx");
 assert.match(route,/from\("category_website_pages"\)/);
 assert.match(route,/eq\("status","published"\)/);
 assert.match(route,/if\(categoryPage\)return/);
 assert.match(route,/if\(!locationPage\)notFound\(\)/);
 assert.ok(route.indexOf("if(categoryPage)return")>route.indexOf("if(promotion)"));
 assert.match(route,/<CategoryLanding/);
 assert.match(route,/publicLandingItems\(categoryPage,items\?\?\[\]\)/);
});

test("category landing pages reuse promotion styling and tenant branding only",async()=>{
 const [landing,hosted,domain,layout]=await Promise.all([read("components/CategoryLanding.tsx"),read("app/sites/[siteSlug]/[promotionSlug]/page.tsx"),read("app/sites/domain/[domain]/[promotionSlug]/page.tsx"),read("app/layout.tsx")]);
 assert.match(landing,/business-site-category/);
 assert.match(landing,/site\.logoUrl/);
 assert.match(landing,/site\.name/);
 assert.match(landing,/href=\{websiteUrl\}/);
 assert.match(landing,/business-site-brand/);
 assert.match(landing,/BusinessRentalProductCard/);
 assert.doesNotMatch(landing,/Servonas/);
 assert.match(hosted,/booking_settings/);
 assert.match(hosted,/websiteUrl=\{websiteUrl\}/);
 assert.match(hosted,/logo_url,brand_color/);
 assert.match(hosted,/landingType="category"/);
 assert.match(domain,/landingType="category"/);
 assert.match(layout,/!barePublicShell&&<footer/);
});
