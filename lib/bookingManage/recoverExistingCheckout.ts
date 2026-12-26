import type Stripe from "stripe";
import {checkoutRejectionReason,verifiedExistingCheckout,sameCheckoutSnapshot,checkoutReviewMessage,checkoutExpiredMessage,readCheckoutSnapshot} from "./existingCheckout";

type Access={business_id:string;booking_id:string};
type Snapshot=NonNullable<Awaited<ReturnType<typeof readCheckoutSnapshot>>>;
type Dependencies={
 resolve:()=>Promise<Access|null>;
 read:(access:Access)=>Promise<Snapshot|null>;
 retrieve:(snapshot:Snapshot)=>Promise<Stripe.Checkout.Session>;
 now?:()=>number;
};

export async function recoverExistingCheckout(deps:Dependencies){
 const unavailable={status:404,error:"This booking link is unavailable.",reason:"token_unavailable"};
 const review={status:409,error:checkoutReviewMessage};
 const access=await deps.resolve();
 if(!access)return unavailable;
 const before=await deps.read(access);
 if(!before)return {...review,reason:"snapshot_unavailable"};
 const rejection=checkoutRejectionReason(before);
 if(rejection)return {...review,reason:rejection};
 const session=await deps.retrieve(before);
 const now=deps.now??Date.now;
 if(session.status==="expired"||session.expires_at*1000<=now())return {status:409,error:checkoutExpiredMessage,reason:"session_expired"};
 const current=await deps.resolve();
 if(!current||current.business_id!==access.business_id||current.booking_id!==access.booking_id)return unavailable;
 const after=await deps.read(current);
 if(!after||!sameCheckoutSnapshot(before,after))return {...review,reason:"snapshot_changed"};
 const checkoutUrl=verifiedExistingCheckout(after,session,now());
 if(!checkoutUrl)return {...review,reason:"session_ineligible"};
 return {status:200,checkoutUrl};
}
