import {test} from "node:test";
import assert from "node:assert/strict";
import {canRenderFinancialRoute} from "../lib/financial/accessBoundaryPolicy";

test("cached financial routes require the current workspace and path",()=>{
 const decision={slug:"alpha",path:"/app/alpha/jobs",allowed:true};
 assert.equal(canRenderFinancialRoute(true,decision,"alpha","/app/alpha/jobs"),true);
 assert.equal(canRenderFinancialRoute(true,decision,"beta","/app/beta/jobs"),false);
 assert.equal(canRenderFinancialRoute(true,decision,"alpha","/app/alpha/billing"),false);
});
test("revocation and an unavailable check hide cached financial content",()=>{
 const decision={slug:"alpha",path:"/app/alpha/jobs",allowed:false};
 assert.equal(canRenderFinancialRoute(true,decision,"alpha",decision.path),false);
 assert.equal(canRenderFinancialRoute(true,null,"alpha",decision.path),false);
 assert.equal(canRenderFinancialRoute(false,decision,"alpha",decision.path),true);
});
