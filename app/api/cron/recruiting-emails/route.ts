import {withReleaseDrain} from "@/lib/releaseDrain";
import {NextResponse} from "next/server";
import {isAuthorizedCronRequest} from "@/lib/cronAuth";
import {dispatchRecruitingEmails} from "@/lib/communications/recruitingEmailService";
async function runOriginal(request:Request){if(!isAuthorizedCronRequest(request))return NextResponse.json({error:"Unauthorized"},{status:401});return NextResponse.json(await dispatchRecruitingEmails(50));}

export async function GET(request:Request){return withReleaseDrain(request,"recruiting-emails",()=>runOriginal(request))}
