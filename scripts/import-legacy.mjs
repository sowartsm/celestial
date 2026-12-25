// Run locally with Node 22+ and --env-file=.env.local. Never print or upload the key.
import {createClient} from "@supabase/supabase-js";
import {readLegacyBackup} from "./validate-legacy-import.mjs";

const EXPECTED=765;
const PRODUCTION_REF="krdgfhocnfetoqkhlewz";
function stop(message){throw new Error(message)}
function checkTarget(ref,url){
  if(!/^[a-z0-9]{20}$/.test(ref??"")||ref===PRODUCTION_REF)stop("Enter the STAGING project ref, not production.");
  let target;try{target=new URL(url)}catch{stop("Missing or invalid staging URL in .env.local.");}
  if(target.protocol!=="https:"||target.hostname!==ref+".supabase.co"||target.port||target.username||target.password||
    target.pathname!=="/"||target.search||target.hash)stop("Staging ref does not exactly match the URL in .env.local.");
}
async function main(){
  const [mode,path,ref,...args]=process.argv.slice(2);
  if(!["preview","apply"].includes(mode)||!path||!ref||
    (mode==="preview"?args.length!==0:args.length!==2||args[1]!=="CONFIRM-STAGING-IMPORT"))
    stop("Usage: import-legacy.mjs preview CSV STAGING_REF (apply requires explicit archive UIDs and confirmation).");
  const {players,category,summary}=readLegacyBackup(path,EXPECTED);
  const url=process.env.NEXT_PUBLIC_CELESTIAL_STAGING_URL;
  const key=process.env.CELESTIAL_STAGING_SECRET_KEY;
  checkTarget(ref,url);
  if(!key)stop("Missing staging secret key in .env.local.");
  const server=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const getPreview=async()=>{
    const {data,error}=await server.rpc("celestial_legacy_import_preview");
    if(error)stop(error.code==="PGRST202"?"Run 006_legacy_import.sql on STAGING first.":"Staging preview failed (check staging configuration and migration).");
    if(!data||!Array.isArray(data.active_uids)||typeof data.existing_import_count!=="number")stop("Invalid preview response.");
    return data;
  };
  const preview=await getPreview();
  console.log("Destination staging ref:",ref);
  console.log(JSON.stringify({backup:summary,staging:{activePlayerCount:preview.active_uids.length,activeTestUids:preview.existing_import_count===0&&!preview.receipt?preview.active_uids:undefined,existingImportCount:preview.existing_import_count,receipt:preview.receipt}},null,2));
  if(preview.receipt||preview.existing_import_count!==0){
    if(preview.receipt)console.log("Import receipt exists. Do not repeat the import.");
    else console.log("Existing legacy rows found. Import stopped.");
    if(mode==="apply")process.exitCode=1;
    return;
  }
  if(mode==="preview"){
    console.log("PREVIEW ONLY — no rows inserted, updated or archived.");
    return;
  }
  const archive=args[0]==="NONE"?[]:args[0].split(",").sort();
  if(archive.some(x=>!/^\d{1,32}$/.test(x))||
    JSON.stringify(archive)!==JSON.stringify([...preview.active_uids].sort()))
    stop("Archive list does not match current staging players. Run preview again.");
  const existing=new Set(preview.active_uids);
  if(players.some(p=>existing.has(p.record.uid)))stop("An existing staging UID overlaps the backup. No changes made.");
  const {data,error}=await server.rpc("celestial_import_legacy",{
    p_players:players.map(p=>({original:p.record,occurred_at:p.encounter.timestamp??null})),
    p_category:category,p_archive_uids:archive,
  });
  if(error)stop("Import not confirmed. Run preview to check the receipt before any retry.");
  console.log("IMPORT CONFIRMED:",JSON.stringify(data));
  const confirmed=await getPreview();
  console.log("Verification:",JSON.stringify({activePlayerCount:confirmed.active_uids.length,importedCount:confirmed.existing_import_count,receipt:confirmed.receipt},null,2));
  if(confirmed.active_uids.length!==EXPECTED||confirmed.existing_import_count!==EXPECTED||confirmed.receipt?.encounter_count!==summary.encounterDatesIST.valid)
    stop("Post-import counts need review. Do not repeat this import.");
}
main().catch(e=>{console.error("STOP:",e instanceof Error?e.message:"Unexpected error");process.exitCode=1});
