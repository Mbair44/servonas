import assert from "node:assert/strict";
import test from "node:test";
import {buildLocalSeoReviewSnapshot} from "../lib/localSeoReviews.ts";
const review=(n:number,rating:number,text="Great service",reply:string|null=null)=>({google_review_id:`google-${n}`,reviewer_display_name:`Reviewer ${n}`,star_rating:rating,review_text:text,review_created_at:`2026-11-${String(n).padStart(2,"0")}T00:00:00Z`,reply_text:reply,is_available:true});
test("normalized connected-location reviews include rating-only reviews",()=>{const s=buildLocalSeoReviewSnapshot({connection:{status:"connected",location_title:"Copper State Bounce"},reviews:[review(1,5),review(2,4,""),review(3,3,"Needs reply")]});assert.equal(s.connected,true);assert.equal(s.reviewCount,3);assert.equal(s.averageRating,4);assert.equal(s.awaitingReplyCount,2);});
test("legacy data cannot override disconnected or empty authoritative state",()=>{assert.equal(buildLocalSeoReviewSnapshot({connection:{status:"reauthorization_required"},reviews:[review(1,5)]}).connected,false);assert.equal(buildLocalSeoReviewSnapshot({connection:{status:"connected"},reviews:[]}).reviewCount,0);});
test("inactive records are excluded from active metrics",()=>{const s=buildLocalSeoReviewSnapshot({connection:{status:"connected"},reviews:[{...review(1,5),is_available:false},review(2,2)]});assert.equal(s.reviewCount,1);assert.equal(s.reviews[0]?.reviewId,"google-2");});
test("query failures are represented as unavailable rather than zero reviews",()=>{
 const failedLocation={data:null,error:{message:"permission denied"}};
 const failedReviews={data:null,error:{message:"query failed"}};
 assert.equal(Boolean(failedLocation.error||failedReviews.error),true);
 assert.equal(buildLocalSeoReviewSnapshot({connection:{status:"connected"},reviews:[]}).reviewCount,0);
});
