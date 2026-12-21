import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as setupService from "../lib/rentalSetupService.ts";
import * as access from "../lib/access.ts";
import {claimBookingEmailEvent} from "../lib/communications/claimBookingEmailEvent";

test("customer receipt and payment confirmation read the immutable setup snapshot",()=>{
  const receipt=fs.readFileSync("app/receipt/[token]/page.tsx","utf8");
  const success=fs.readFileSync("components/StripeCheckoutSuccess.tsx","utf8");
  assert.match(receipt,/total_cents/); assert.match(receipt,/readAcceptedRentalSetup/);
  assert.match(success,/bookingTotalCents/); assert.match(success,/booking_id|bookingId/);
});

test("document setup lines use accepted fee values and do not query current settings",()=>{
  const receipt=fs.readFileSync("app/receipt/[token]/page.tsx","utf8");
  assert.match(receipt,/feeCents/); assert.doesNotMatch(receipt,/rental_setup_service_settings/);
});

test("individual receipt renders the accepted setup line once",()=>{
  const receipt=fs.readFileSync("app/receipt/[token]/page.tsx","utf8");
  assert.match(receipt,/const setupLine=setup\?\.selected/);
});

test("public invoice renders one accepted setup line without changing totals",()=>{
  const invoice=fs.readFileSync("app/invoice/[token]/page.tsx","utf8");
  assert.match(invoice,/sourceBooking/);
  assert.match(invoice,/rentalSetupInvoiceLines/);
  assert.match(invoice,/renderedLines\.map/);
});

test("booking management and confirmation email render accepted setup services",()=>{
  const manage=fs.readFileSync("app/manage-booking/[token]/page.tsx","utf8");
  const email=fs.readFileSync("lib/communications/rentalBookingEmailService.ts","utf8");
  assert.match(manage,/setupPanel/); assert.match(manage,/setupPurchased/);
  assert.match(email,/setupPurchased/); assert.match(email,/feeCents/);
});

test("individual Stripe confirmation renders the accepted setup snapshot",()=>{
  const success=fs.readFileSync("components/StripeCheckoutSuccess.tsx","utf8");
  assert.match(success,/bookingTotalCents/);
  assert.match(success,/Payment received/);
  assert.match(success,/paymentReturnStage\(paid,bookingConfirmed\)/);
  assert.match(success,/Remaining balance/);
});

const require = createRequire(import.meta.url);
const adminSetup = {} as typeof import("../components/AdminRentalSetupSection");
runInNewContext(ts.transpileModule(
  fs.readFileSync(new URL("../components/AdminRentalSetupSection.tsx", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } },
).outputText, {
  exports: adminSetup,
  require: (id: string) => id === "@/lib/access" ? access : id === "@/lib/rentalSetupService" ? setupService : require(id),
});

const acceptedSetup = {
  name: "Event setup",
  description: "Set out rented furniture before guests arrive.",
  feeCents: 1875,
  quantities: { "Banquet tables": 3, "chair-id": 18, "Excluded add-on": 2, "excluded-id": 4 },
  pricesByCategory: { "Banquet tables": 25, "excluded-id": 100 },
  productOverrides: { "chair-id": 100, "excluded-id": null },
  minimumChargeCents: 0,
};

function renderSetup(setupService: unknown, role = "manager") {
  return renderToStaticMarkup(adminSetup.AdminRentalSetupSection({
    taxSnapshot: { setupService },
    bookingItems: [{
      inventory_item_id: "chair-id",
      item_name_snapshot: "Oak chairs",
      inventory_items: { name: "Renamed chairs" },
    }],
    role,
  }));
}

test("administrative setup renders accepted individual and expanded package quantities", () => {
  const individual = renderSetup({
    ...acceptedSetup,
    quantities: { "Banquet tables": 3 },
    feeCents: 75,
  });
  assert.match(individual, /Purchased/);
  assert.match(individual, /Banquet tables: 3/);
  assert.match(individual, /Service charge: \$0\.75/);

  const mixed = renderSetup(acceptedSetup);
  assert.match(mixed, /Event setup/);
  assert.match(mixed, /Set out rented furniture before guests arrive\./);
  assert.match(mixed, /Banquet tables: 3/);
  assert.match(mixed, /Oak chairs: 18/);
  assert.match(mixed, /Service charge: \$18\.75/);
  assert.doesNotMatch(mixed, /Excluded add-on|excluded-id|Renamed chairs/);
});

test("administrative setup renders a zero-dollar purchase and restricts fee visibility by role", () => {
  const free = { ...acceptedSetup, selected: true, feeCents: 0 };
  for (const role of ["owner", "admin", "manager", "platform_admin"]) {
    assert.match(renderSetup(free, role), /Service charge: \$0\.00/);
  }
  const staff = renderSetup(free, "staff");
  assert.match(staff, /Purchased/);
  assert.match(staff, /Oak chairs: 18/);
  assert.doesNotMatch(staff, /Service charge|\$0\.00/);
});

test("administrative setup requires purchase evidence or an explicit eligible decline", () => {
  for (const snapshot of [
    undefined, {}, { selected: false }, { ...acceptedSetup, selected: "true" },
    { ...acceptedSetup, feeCents: null }, { ...acceptedSetup, quantities: {} },
    { selected: false, offered: true, eligible: false },
  ]) {
    assert.equal(renderSetup(snapshot), "");
  }

  const declined = renderSetup({ selected: false, eligible: true, name: acceptedSetup.name }, "staff");
  assert.match(declined, /Not purchased/);
  assert.match(declined, /Deliver and collect eligible equipment stacked\./);
  assert.doesNotMatch(declined, /Service charge/);
});

test("invoice projection splits legacy combined lines once and preserves persisted totals",()=>{
  const setup=setupService.setupServiceSnapshot({
    enabled:true,name:"Same name",description:"Accepted description",minimumChargeCents:0,
    pricesByCategory:{Tables:300},
  },{Tables:4},1200,true);
  const booking={total_cents:12700,tax_snapshot:{
    setupService:setup,lines:[{id:setupService.RENTAL_SETUP_SERVICE_ID,amountCents:1200,taxCents:0}],
  }};
  const invoice={grand_total_cents:12700,subtotal_cents:12700,tax_total_cents:0};
  const existing=[{id:"original",name_snapshot:"Same name",description_snapshot:null,unit_type_snapshot:"visit",
    quantity:1,unit_price_cents:12700,line_total_cents:12700}];
  const projected=setupService.rentalSetupInvoiceLines(existing,invoice,booking);
  assert.deepEqual(projected.map(line=>[line.id,line.line_total_cents]),[["original",11500],["rental_setup_service",1200]]);
  assert.equal(projected.reduce((sum,line)=>sum+line.line_total_cents,0),invoice.grand_total_cents);
  assert.equal(setupService.rentalSetupInvoiceLines(projected,invoice,booking),projected);
  assert.equal(setupService.rentalSetupInvoiceLines(existing,invoice,null),existing);
  assert.equal(setupService.rentalSetupInvoiceLines(existing,invoice,{...booking,tax_snapshot:{setupService:{...setup,selected:false,feeCents:0}}}),existing);
});

function loadDocument(path: string, dependencies: Record<string, unknown>) {
  const exports: Record<string, (...args: any[]) => any> = {};
  runInNewContext(ts.transpileModule(fs.readFileSync(path,"utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX},
  }).outputText,{
    exports,require:(id:string)=>id==="@/lib/rentalSetupService"?setupService:id==="@/lib/thanksgivingRentalOffer"?{CHRISTMAS_MESSAGE:"Delivered Wednesday, Dec 23 · Picked up Saturday, Dec 26 · One-day price"}:dependencies[id]??require(id),
  });
  return exports;
}

test("individual and mixed receipts render purchased setup exactly once", async()=>{
  for (const mixed of [false,true]) {
    for(const fee of [2400,0,null]){
      const stored = fee===null?{...acceptedSetup,selected:false,eligible:true,feeCents:0}:{...acceptedSetup,selected:true,feeCents:fee};
      const total = 11500+(fee??0);
      const booking={tax_snapshot:{setupService:stored},booking_items:[],booking_number:123,status:"confirmed",
        subtotal_cents:9000+(fee??0),delivery_fee_cents:2500,discount_cents:0,tax_cents:0,
        total_cents:total,deposit_cents:total/2,amount_paid_cents:total/2,balance_due_cents:total/2};
      const query={select:()=>query,eq:()=>query,single:async()=>({data:booking})};
      const receipt=loadDocument("app/receipt/[token]/page.tsx",{
        "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>({from:()=>query})},
        "@/lib/rentalBookingPresentation":{
          resolveMixedBookingPresentation:()=>mixed?{lines:[],subtotalCents:9000}:null,
          mixedBookingMayConfirm:async()=>true,
          mixedBookingBalance:()=>({received:total/2,due:total/2}),
        },
        "@/components/MixedBookingLines":{MixedBookingLines:()=>null},
        "next/navigation":{notFound:()=>{throw Error("Receipt not found");}},
      });
      const html=renderToStaticMarkup(await receipt.default({params:Promise.resolve({token:"test"})}));
      assert.equal(html.match(/Event setup/g)?.length??0,fee===null?0:1);
      assert.match(html, fee===2400? /\$139\.00/ : /\$115\.00/);
      if(fee===0)assert.match(html,/Event setup<\/span><strong>\$0\.00/);
    }
  }
});

test("confirmation email uses the accepted setup amount and does not send from the fixture",async()=>{
  for(const selected of [true,false]){
    const booking={tax_snapshot:{setupService:{...acceptedSetup,selected,feeCents:selected?1875:0}},
      customers:{first_name:"Customer",email:"customer@example.test"},businesses:{name:"Rental business"},
      booking_number:123,booking_items:[],event_start_time:"09:00",event_end_time:"17:00",
      total_cents:selected?13375:11500,deposit_cents:0,balance_due_cents:selected?13375:11500};
    let message="";
    const db={from:(name:string)=>{
      const query={
        select:()=>query,eq:()=>query,maybeSingle:async()=>({data:name==="bookings"?booking:null}),
        insert:(value:{message_body:string})=>{message=value.message_body;return query;},
        single:async()=>({data:{id:"stub"}}),
      };
      return query;
    }};
    const email=loadDocument("lib/communications/rentalBookingEmailService.ts",{
      "./claimBookingEmailEvent":{claimBookingEmailEvent},
      "@/lib/supabaseAdmin":{getSupabaseAdmin:()=>db},
      "@/lib/rentalBookingPresentation":{resolveMixedBookingPresentation:()=>null},
      "@/lib/emailDeliveryMode":{rentalEmailDeliveryIsLive:()=>false},
    });
    assert.equal((await email.sendRentalBookingConfirmationEmail("booking","job")).stubbed,true);
    if(selected){
      assert.match(message,/Event setup: \$18\.75/);
      assert.match(message,/Reservation total: \$133\.75/);
    }else assert.doesNotMatch(message,/Event setup/);
  }
});
