const HUB_API_URL="https://br-wild-sun-bmuy3nn2-hubapi.compute.c-18.us-east-1.aws.neon.tech";
const HUB_SITE_ORIGIN="https://southstabr.github.io";
const PRODUCT_CODE="MONETA";
let checkRunning=false;
let accessLocked=false;

const styles=`
.hub-membership-gate{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;overflow:auto;padding:25px 18px;background:radial-gradient(ellipse at 78% 15%,rgba(160,176,184,.12),transparent 36%),#080808;color:#f0f1ef;font-family:Manrope,system-ui,sans-serif}
.hub-membership-card{width:min(100%,560px);padding:clamp(24px,5vw,44px);border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.035);box-shadow:0 30px 100px rgba(0,0,0,.45)}
.hub-membership-eyebrow{color:#8e9aa1;font:8px "DM Mono",monospace;letter-spacing:.16em}
.hub-membership-card h1{margin:24px 0 13px;font-size:clamp(32px,5vw,50px);font-weight:600;letter-spacing:-.07em;line-height:1.05}
.hub-membership-card p{max-width:430px;color:#aab3b7;font-size:11px;line-height:1.9}
.hub-membership-status{display:flex;align-items:center;gap:10px;margin:22px 0;padding-top:16px;border-top:1px solid rgba(255,255,255,.09);color:#9aa5ab;font:8px "DM Mono",monospace;letter-spacing:.08em}
.hub-membership-status:before{width:6px;height:6px;border-radius:50%;background:#d0ad7e;content:""}
.hub-membership-actions{display:flex;flex-wrap:wrap;gap:9px;margin-top:25px}
.hub-membership-actions a,.hub-membership-actions button{display:inline-flex;min-height:42px;align-items:center;justify-content:center;padding:0 15px;border:1px solid #e1e5e4;background:#e9ecea;color:#101417;font:700 9px Manrope,system-ui;cursor:pointer;text-decoration:none}
.hub-membership-actions .secondary{border-color:rgba(255,255,255,.23);background:transparent;color:#e0e5e6}
`;

function showGate(title,description,status,actionUrl,actionLabel){
 if(accessLocked)return;
 accessLocked=true;
 if(!document.getElementById("hub-membership-gate-style")){
  const style=document.createElement("style");
  style.id="hub-membership-gate-style";
  style.textContent=styles;
  document.head.append(style);
 }
 const shell=document.querySelector(".app-shell");
 if(shell)shell.inert=true;
 const gate=document.createElement("main");
 gate.className="hub-membership-gate";
 const card=document.createElement("section");
 card.className="hub-membership-card";
 const eyebrow=document.createElement("span");
 eyebrow.className="hub-membership-eyebrow";
 eyebrow.textContent="SOUTHSTAR HUB / ACCESS CONTROL";
 const heading=document.createElement("h1");
 heading.textContent=title;
 const copy=document.createElement("p");
 copy.textContent=description;
 const state=document.createElement("div");
 state.className="hub-membership-status";
 state.textContent=status;
 const actions=document.createElement("div");
 actions.className="hub-membership-actions";
 const link=document.createElement("a");
 link.href=actionUrl;
 link.textContent=actionLabel;
 actions.append(link);
 const retry=document.createElement("button");
 retry.type="button";
 retry.className="secondary";
 retry.textContent="Try again";
 retry.addEventListener("click",()=>window.location.reload());
 actions.append(retry);
 card.append(eyebrow,heading,copy,state,actions);
 gate.append(card);
 document.body.append(gate);
}
function safeHubDestination(rawUrl,fallbackPath){
 try{
  const destination=new URL(rawUrl||fallbackPath,HUB_SITE_ORIGIN);
  if(destination.origin!==HUB_SITE_ORIGIN||
   (destination.pathname!=="/account/"&&destination.pathname!=="/renewal/")){
   return new URL(fallbackPath,HUB_SITE_ORIGIN).href;
  }
  return destination.href;
 }catch{return new URL(fallbackPath,HUB_SITE_ORIGIN).href;}
}
async function requestHubDecision(){
 const headers=new Headers({"Content-Type":"application/json"});
 const response=await fetch(HUB_API_URL+"/access/check",{
  method:"POST",
  headers,
  body:JSON.stringify({systemCode:PRODUCT_CODE}),
  mode:"cors",
  cache:"no-store",
  credentials:"include"
 });
 let data={authorized:false};
 try{data=await response.json();}catch{throw new Error("The HUB returned an unreadable access decision.");}
 if(response.status===401||response.status===403)return data;
 if(!response.ok)throw new Error("The HUB could not complete the access check.");
 if(data.authorized!==true)throw new Error("The HUB did not grant permission to open MONETA.");
 return data;
}
function setConnectionNotice(message,state="offline"){
 const shell=document.querySelector(".app-shell");
 let notice=document.querySelector("[data-hub-connection-status]");
 if(!message){notice?.remove();return;}
 if(!notice){
  notice=document.createElement("div");
  notice.className="hub-connection-notice";
  notice.dataset.hubConnectionStatus="";
  notice.setAttribute("role","status");
  if(shell)shell.prepend(notice);
  else document.body.prepend(notice);
 }
 notice.dataset.state=state;
 notice.textContent=message;
}
async function waitForInitialHubDecision(){
 let attempt=0;
 for(;;){
  try{return await requestHubDecision();}
  catch{
   attempt+=1;
   setConnectionNotice("SOUTHSTAR HUB is temporarily unreachable. MONETA is retrying the connection; your account has not been signed out.");
   const wait=Math.min(30000,1500*Math.pow(2,Math.min(attempt-1,5)));
   await new Promise(resolve=>window.setTimeout(resolve,wait));
  }
 }
}
function denyAndRedirect(decision){
 const loginRequired=decision.reason==="login_required";
 const target=safeHubDestination(decision.redirectUrl,loginRequired?"/account/":"/renewal/");
 const description=loginRequired
  ?"Sign in to your SOUTHSTAR HUB account before opening MONETA. This application will not start without HUB authorisation."
  :"Your SOUTHSTAR membership does not currently include active access to MONETA. Renew it in the HUB to continue. Your saved local data has not been changed.";
 showGate(
  "Access denied",
  description,
  loginRequired?"HUB SIGN-IN REQUIRED":"MEMBERSHIP RENEWAL REQUIRED",
  target,
  loginRequired?"Sign in at SOUTHSTAR HUB":"Renew membership at SOUTHSTAR HUB"
 );
 try{
  window.location.replace(target);
  window.setTimeout(()=>{
   if(window.location.origin===HUB_SITE_ORIGIN&&
    window.location.pathname!==new URL(target).pathname&&
    document.visibilityState==="visible"){
    const copy=document.querySelector(".hub-membership-card p");
    if(copy)copy.textContent=loginRequired
     ?"SOUTHSTAR HUB sign-in could not be opened automatically. Use the button below to continue."
     :"SOUTHSTAR HUB renewal could not be opened automatically. Use the button below to continue.";
   }
  },1800);
 }catch{}
}
function denyIfHubUnavailable(){
 const target=new URL("/account/",HUB_SITE_ORIGIN).href;
 showGate(
  "Access denied",
  "The HUB could not verify your account or membership. MONETA will not start until the central access service confirms permission. Check your connection and try again.",
  "HUB VERIFICATION UNAVAILABLE",
  target,
  "Open SOUTHSTAR HUB"
 );
}
async function requireHubMembership(){
 // Local development and Playwright are deliberately exempt. Public hosting always checks with HUB.
 if(location.hostname==="localhost"||location.hostname==="127.0.0.1")return;
 const decision=await waitForInitialHubDecision();
 if(decision.authorized!==true){
  denyAndRedirect(decision);
  await new Promise(()=>{});
 }
 setConnectionNotice("");
 let retryDelay=3000;
 const recheck=async()=>{
  if(checkRunning||accessLocked||document.visibilityState==="hidden")return;
  checkRunning=true;
  try{
   const next=await requestHubDecision();
   if(next.authorized!==true){denyAndRedirect(next);return;}
   retryDelay=3000;
   setConnectionNotice("SOUTHSTAR HUB connection restored.","reconnected");
   window.setTimeout(()=>setConnectionNotice(""),3500);
  }catch{
   setConnectionNotice("Connection to SOUTHSTAR HUB is interrupted. MONETA remains open while the service retries; the session has not been revoked.");
   if(!accessLocked){
    const wait=retryDelay;
    retryDelay=Math.min(60000,retryDelay*2);
    window.setTimeout(()=>void recheck(),wait);
   }
  }finally{checkRunning=false;}
 };
 window.setInterval(()=>void recheck(),60000);
 window.addEventListener("focus",()=>void recheck());
 document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")void recheck();});
}
export { requireHubMembership };
