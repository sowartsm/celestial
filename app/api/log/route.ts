import {NextResponse} from "next/server";
export const dynamic="force-dynamic";
function disabled(){return NextResponse.json({error:"Legacy API disabled. Sign in through Celestial 2.0."},{status:410,headers:{"Cache-Control":"no-store, private"}});}
export const GET=disabled;
export const POST=disabled;
export const DELETE=disabled;
