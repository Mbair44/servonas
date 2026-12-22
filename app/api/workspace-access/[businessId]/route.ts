import {NextResponse} from "next/server";
import {createSupabaseServerClient} from "@/lib/supabaseServer";
export const dynamic="force-dynamic";
export async function GET(_:Request,{params}:{params:Promise<{businessId:string}>}){
 const {businessId}=await params;
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(businessId))return NextResponse.json({}, {status:400});
 const db=await createSupabaseServerClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)return NextResponse.json({}, {status:401});
 const {data,error}=await db.rpc("platform_access_snapshot",{p_business_id:businessId});
 if(error||!data)return NextResponse.json({}, {status:403});
 return NextResponse.json(data,{headers:{"Cache-Control":"private, no-store"}});
}
