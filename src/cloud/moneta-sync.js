import { PROFILE_INDEX_KEY, PROFILE_DATA_PREFIX } from "../moneta/profiles.js";

const HUB_API_URL="https://br-wild-sun-bmuy3nn2-hubapi.compute.c-18.us-east-1.aws.neon.tech";
const SYNC_KEY="moneta.cloud-sync.v1";
const CONFLICT_KEY="moneta.cloud-recovery-conflict.v1";
let saveTimer=null;
let initialized=false;
let inFlight=false;
let retryDelay=2000;
let lastStatus={state:"idle",message:""};

function emitStatus(state,message){
  lastStatus={state,message};
  if(typeof window!=="undefined"&&typeof window.dispatchEvent==="function"&&typeof CustomEvent!=="undefined"){
    window.dispatchEvent(new CustomEvent("moneta:cloud-sync-status",{detail:lastStatus}));
  }
}
function readMeta(){
  try{
    const raw=localStorage.getItem(SYNC_KEY);
    const value=raw?JSON.parse(raw):{};
    return {
      revision:Number.isSafeInteger(value.revision)?value.revision:0,
      pending:value.pending===true,
      conflict:value.conflict===true,
      syncedAt:value.syncedAt||""
    };
  }catch{return {revision:0,pending:false,conflict:false,syncedAt:""};}
}
function writeMeta(value){
  localStorage.setItem(SYNC_KEY,JSON.stringify(value));
}
function captureLocalSnapshot(){
  const rawIndex=localStorage.getItem(PROFILE_INDEX_KEY);
  if(!rawIndex)return null;
  const profileIndex=JSON.parse(rawIndex);
  if(!profileIndex||!Array.isArray(profileIndex.profiles))throw new Error("The local MONETA profile index is invalid.");
  const profiles={};
  for(const profile of profileIndex.profiles){
    const raw=localStorage.getItem(PROFILE_DATA_PREFIX+profile.id);
    if(raw===null)throw new Error("A local financial profile is incomplete. Its original data has been preserved.");
    JSON.parse(raw);
    profiles[profile.id]=raw;
  }
  return {version:1,profileIndex,profiles};
}
function applyRemoteSnapshot(payload){
  if(!payload||payload.version!==1||!payload.profileIndex||!Array.isArray(payload.profileIndex.profiles)||!payload.profiles){
    throw new Error("The cloud copy has an unsupported MONETA structure. The local data has not been changed.");
  }
  const nextKeys=new Set();
  for(const profile of payload.profileIndex.profiles){
    const raw=payload.profiles[profile.id];
    if(typeof raw!=="string")throw new Error("The cloud copy is missing a financial profile. The local data has not been changed.");
    JSON.parse(raw);
    nextKeys.add(PROFILE_DATA_PREFIX+profile.id);
  }
  localStorage.setItem(PROFILE_INDEX_KEY,JSON.stringify(payload.profileIndex));
  for(const profile of payload.profileIndex.profiles){
    localStorage.setItem(PROFILE_DATA_PREFIX+profile.id,payload.profiles[profile.id]);
  }
}
async function request(path,options={}){
  let response;
  try{
    response=await fetch(HUB_API_URL+path,{
      ...options,
      headers:{...(options.headers||{}),"Content-Type":"application/json"},
      mode:"cors",
      cache:"no-store",
      credentials:"include"
    });
  }catch{
    const error=new Error("The cloud connection is unavailable. Your local changes remain saved.");
    error.status=0;
    throw error;
  }
  let data={};
  try{data=await response.json();}catch{}
  if(!response.ok){
    const error=new Error(data.message||"The cloud operation could not be completed.");
    error.status=response.status;
    error.code=data.error||"request_failed";
    error.currentRevision=data.currentRevision;
    throw error;
  }
  return data;
}
async function readRemote(){
  return request("/content/moneta");
}
async function writeRemote(payload,expectedRevision){
  return request("/content/moneta",{
    method:"PUT",
    body:JSON.stringify({schemaVersion:1,expectedRevision,payload})
  });
}
function preserveLocalConflict(snapshot){
  if(snapshot)localStorage.setItem(CONFLICT_KEY,JSON.stringify(snapshot));
}
function applyAndMarkRemote(document){
  applyRemoteSnapshot(document.payload);
  writeMeta({revision:Number(document.revision),pending:false,conflict:false,syncedAt:document.updatedAt||new Date().toISOString()});
}
async function initialiseFromCloud(){
  const meta=readMeta();
  const local=captureLocalSnapshot();
  let remote;
  try{remote=await readRemote();}
  catch(error){
    if(error.status===401)throw error;
    emitStatus("offline","The cloud connection is interrupted. MONETA will keep your local data and retry synchronisation.");
    return;
  }
  if(remote.document){
    const doc=remote.document;
    if(meta.conflict){
      emitStatus("conflict","A previous synchronisation conflict is still unresolved. Your recovery copy remains on this device.");
      return;
    }
    if(meta.pending&&local){
      if(meta.revision===Number(doc.revision)){
        try{
          const saved=await writeRemote(local,Number(doc.revision));
          writeMeta({revision:saved.revision,pending:false,conflict:false,syncedAt:saved.updatedAt||new Date().toISOString()});
          return;
        }catch(error){
          if(error.status===409){
            preserveLocalConflict(local);
            applyAndMarkRemote(doc);
            writeMeta({...readMeta(),conflict:true});
            emitStatus("conflict","Another device saved newer data. Your unsynchronised local copy was preserved in this browser's recovery storage.");
            return;
          }
          emitStatus("offline","Your local data is safe on this device. Cloud synchronisation will retry when the connection returns.");
          return;
        }
      }
      preserveLocalConflict(local);
      applyAndMarkRemote(doc);
      writeMeta({...readMeta(),conflict:true});
      emitStatus("conflict","The cloud copy changed on another device. Your local version was preserved separately; review the recovery copy before continuing.");
      return;
    }
    if(local&&!meta.syncedAt&&JSON.stringify(local)!==JSON.stringify(doc.payload)){
      preserveLocalConflict(local);
      applyAndMarkRemote(doc);
      writeMeta({...readMeta(),conflict:true});
      emitStatus("conflict","An existing local MONETA copy differs from the cloud copy. The local version has been preserved in recovery storage.");
      return;
    }
    applyAndMarkRemote(doc);
    return;
  }
  if(local){
    try{
      const saved=await writeRemote(local,0);
      writeMeta({revision:saved.revision,pending:false,conflict:false,syncedAt:saved.updatedAt||new Date().toISOString()});
    }catch(error){
      writeMeta({...meta,pending:true});
      if(error.status===409)emitStatus("conflict","A cloud workspace was created elsewhere. Your local copy has been preserved.");
      else emitStatus("offline","Your existing local MONETA data is intact. It will be uploaded when the cloud connection returns.");
    }
  }else{
    writeMeta({revision:0,pending:false,conflict:false,syncedAt:""});
  }
}
async function syncLocalSnapshot(){
  if(inFlight)return;
  const meta=readMeta();
  if(meta.conflict)return;
  let snapshot;
  try{snapshot=captureLocalSnapshot();}catch(error){emitStatus("error",error.message);return;}
  if(!snapshot)return;
  inFlight=true;
  try{
    const result=await writeRemote(snapshot,meta.revision);
    writeMeta({revision:Number(result.revision),pending:false,conflict:false,syncedAt:result.updatedAt||new Date().toISOString()});
    retryDelay=2000;
  }catch(error){
    if(error.status===409){
      preserveLocalConflict(snapshot);
      writeMeta({...meta,pending:true,conflict:true});
      emitStatus("conflict","Another device has updated MONETA. Your local changes are preserved in recovery storage; automatic overwriting has been stopped.");
    }else{
      writeMeta({...meta,pending:true});
      emitStatus("offline","MONETA is saved locally. Cloud synchronisation is retrying automatically.");
      const delay=retryDelay;
      retryDelay=Math.min(60000,retryDelay*2);
      window.setTimeout(()=>void syncLocalSnapshot(),delay);
    }
  }finally{inFlight=false;}
}
export async function initializeMonetaCloudSync(){
  if(initialized)return lastStatus;
  initialized=true;
  try{await initialiseFromCloud();}
  catch(error){
    if(error.status===401)throw error;
    emitStatus("offline","The cloud copy could not be loaded. The original local data remains untouched.");
  }
  window.addEventListener("moneta:local-change",()=>{
    const meta=readMeta();
    if(!meta.conflict)writeMeta({...meta,pending:true});
    if(saveTimer)window.clearTimeout(saveTimer);
    saveTimer=window.setTimeout(()=>void syncLocalSnapshot(),900);
  });
  return lastStatus;
}
export function getMonetaCloudSyncStatus(){return {...lastStatus};}
export function getMonetaRecoveryCopy(){
  try{return JSON.parse(localStorage.getItem(CONFLICT_KEY)||"null");}catch{return null;}
}
