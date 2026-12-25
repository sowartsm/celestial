// Read-only legacy backup validator. No network access or credentials required.
// Run on the local CSV export; never commit the actual backup.
import fs from "node:fs";
import {pathToFileURL} from "node:url";
import Papa from "papaparse";

const TEXT_FIELDS=["name","nickname","note","friendNote","privateNote","file","relationship","origin","gameId","tags","friend_status"];
const PLAYER_FIELDS=["id","created_at","uid","dob",...TEXT_FIELDS];
const has=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
const object=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const uidValid=value=>typeof value==="string"&&/^\d{1,32}$/.test(value);
const dateOnly=value=>{
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith("0000"))return false;
  const d=new Date(value+"T00:00:00Z");
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;
};

export function legacyEncounter(file){
  if(file===null||file==="")return {status:"missing"};
  const hits=[...file.matchAll(/(\d{4})\.(\d{2})\.(\d{2})\s*-\s*(\d{2})\.(\d{2})\.(\d{2})/g)];
  if(!hits.length)return {status:"unrecognized"};
  const values=new Set(hits.map(m=>m.slice(1).join("-")));
  if(values.size!==1)return {status:"invalid"};
  const [,y,mo,d,h,mi,s]=hits[0];
  const local=y+"-"+mo+"-"+d+"T"+h+":"+mi+":"+s;
  if(!dateOnly(local.slice(0,10))||Number(h)>23||Number(mi)>59||Number(s)>59)return {status:"invalid"};
  const instant=new Date(local+"+05:30");
  if(!Number.isFinite(instant.getTime()))return {status:"invalid"};
  const normalized=new Date(instant.getTime()+330*60*1000).toISOString().slice(0,19);
  if(normalized!==local||instant.getTime()>Date.now())return {status:"invalid"};
  return {status:"valid",timestamp:instant.toISOString()};
}

export function validateLegacyRows(rows,expectedPlayers=764){
  const issues=[],players=[],categories=[],uids=new Set(),ids=new Set();
  const fail=(line,message)=>issues.push("CSV row "+line+": "+message);
  for(let i=0;i<rows.length;i++){
    const row=rows[i],line=i+2;
    if(!["player","category"].includes(row.kind)){fail(line,"unknown record kind");continue;}
    let data;
    try{data=JSON.parse(row.record)}catch{fail(line,"record is not valid JSON");continue;}
    if(!object(data)){fail(line,"record must be an object");continue;}
    if(row.kind==="player"){
      const missing=PLAYER_FIELDS.filter(k=>!has(data,k));
      const extra=Object.keys(data).filter(k=>!PLAYER_FIELDS.includes(k));
      if(missing.length||extra.length){fail(line,"player schema differs from expected (missing "+missing.length+", additional "+extra.length+" fields)");continue;}
      if(!uidValid(data.uid)){fail(line,"invalid numeric UID");continue;}
      if(uids.has(data.uid)){fail(line,"duplicate UID");continue;}
      if(!Number.isSafeInteger(data.id)||data.id<1||ids.has(data.id)){fail(line,"invalid or duplicate original row ID");continue;}
      if(typeof data.created_at!=="string"||!Number.isFinite(Date.parse(data.created_at))){fail(line,"invalid original creation timestamp");continue;}
      if(TEXT_FIELDS.some(k=>data[k]!==null&&typeof data[k]!=="string")){fail(line,"unexpected field type");continue;}
      if(data.dob!==null&&!dateOnly(data.dob)){fail(line,"invalid birthday date");continue;}
      const encounter=legacyEncounter(data.file);
      uids.add(data.uid);ids.add(data.id);
      players.push({record:data,encounter});
    }else{
      if(data.id!=="main"||!has(data,"starred")||!has(data,"custom")||Object.keys(data).some(k=>!["id","starred","custom"].includes(k))){fail(line,"unexpected category table schema");continue;}
      if(data.starred!==null&&(!Array.isArray(data.starred)||data.starred.some(x=>!uidValid(x)))){fail(line,"invalid starred UID list");continue;}
      if(data.custom!==null&&(!Array.isArray(data.custom)||data.custom.some(c=>!object(c)||typeof c.id!=="string"||!c.id||typeof c.label!=="string"||!Array.isArray(c.uids)||c.uids.some(x=>!uidValid(x))))){fail(line,"invalid custom category format");continue;}
      if(new Set((data.custom??[]).map(c=>c.id)).size!==(data.custom??[]).length){fail(line,"duplicate category IDs");continue;}
      categories.push(data);
    }
  }
  if(players.length!==expectedPlayers)issues.push("Expected "+expectedPlayers+" valid players; found "+players.length+".");
  if(categories.length!==1)issues.push("Expected exactly one categories record; found "+categories.length+".");
  if(issues.length)throw new Error(issues.slice(0,15).join("\n")+(issues.length>15?"\n... and "+(issues.length-15)+" more issue(s).":""));
  const category=categories[0];
  const enc={valid:0,missing:0,unrecognized:0,invalid:0};
  for(const p of players)enc[p.encounter.status]++;
  const members=(category.custom??[]).flatMap(c=>c.uids);
  const orphanUids=new Set([...(category.starred??[]),...members].filter(uid=>!uids.has(uid)));
  const summary={
    totalCsvRows:rows.length,validPlayers:players.length,uniqueUids:uids.size,
    categoryRows:categories.length,starredPlayers:(category.starred??[]).length,customCategories:(category.custom??[]).length,
    categoryUidsNotInRegistry:orphanUids.size,
    publicNotes:players.filter(p=>!!p.record.note).length,friendNotes:players.filter(p=>!!p.record.friendNote).length,privateNotes:players.filter(p=>!!p.record.privateNote).length,
    encounterDatesIST:{valid:enc.valid,missingFile:enc.missing,unrecognizedFilename:enc.unrecognized,invalidOrAmbiguous:enc.invalid,unknown:enc.missing+enc.unrecognized+enc.invalid},
  };
  return {players,category,summary};
}

export function readLegacyBackup(path,expectedPlayers=764){
  const csv=fs.readFileSync(path,"utf8").replace(/^\uFEFF/,"");
  const parsed=Papa.parse(csv,{header:true,skipEmptyLines:"greedy",transformHeader:h=>h.trim()});
  if(parsed.errors.length)throw new Error("CSV parser reported "+parsed.errors.length+" issue(s). Check that the whole query result was exported.");
  const fields=parsed.meta.fields??[];
  if(fields.length!==2||!fields.includes("kind")||!fields.includes("record"))throw new Error("Expected CSV columns: kind, record.");
  return validateLegacyRows(parsed.data,expectedPlayers);
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    if(process.argv.length!==3)throw new Error("Usage: node scripts/validate-legacy-import.mjs PATH_TO_BACKUP.csv");
    const {summary}=readLegacyBackup(process.argv[2]);
    console.log(JSON.stringify(summary,null,2));
    console.log("PASS — backup validated. No database connection or changes made.");
  }catch(error){
    console.error("VALIDATION STOPPED:",error instanceof Error?error.message:"Unexpected error");
    process.exitCode=1;
  }
}
