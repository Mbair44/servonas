export type LocalSeoNormalizedReview = {
  id?: string; google_review_id?: string; reviewer_display_name?: string | null;
  star_rating?: number | null; review_text?: string | null; review_created_at?: string | null;
  reply_text?: string | null; is_available?: boolean;
};
export type LocalSeoReviewSnapshot = {
  connected: boolean; connectionStatus: string | null; locationTitle: string | null;
  reviewCount: number; averageRating: number | null; awaitingReplyCount: number;
  reviews: Array<{reviewId:string;author:string;rating:number;text:string;publishedAt:string|null;reply:string|null}>;
};
const activeConnectionStatuses = new Set(["connected", "account_discovery_rate_limited"]);
export function buildLocalSeoReviewSnapshot(input:{connection:{status?:string|null;location_title?:string|null}|null;reviews:LocalSeoNormalizedReview[]}):LocalSeoReviewSnapshot {
 const status=input.connection?.status??null, connected=activeConnectionStatuses.has(status??"");
 const active=connected?input.reviews.filter(review=>review.is_available!==false):[], rated=active.filter(review=>Number(review.star_rating)>=1&&Number(review.star_rating)<=5);
 const averageRating=rated.length?rated.reduce((sum,review)=>sum+Number(review.star_rating),0)/rated.length:null;
 const reviews=active.map(review=>({reviewId:String(review.google_review_id??review.id??""),author:String(review.reviewer_display_name??"Google user"),rating:Number(review.star_rating??0),text:String(review.review_text??""),publishedAt:review.review_created_at??null,reply:review.reply_text??null}));
 return {connected,connectionStatus:status,locationTitle:connected?input.connection?.location_title??null:null,reviewCount:active.length,averageRating,awaitingReplyCount:active.filter(review=>Boolean(String(review.review_text??"").trim())&&!String(review.reply_text??"").trim()).length,reviews};
}
