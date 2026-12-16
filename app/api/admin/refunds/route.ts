import {NextResponse} from "next/server";

// Legacy key based refunds bypass the payment ledger and tenant review.
export async function POST(){
 return NextResponse.json({error:"Legacy refunds are disabled. Use workspace refund review."},{status:409});
}
