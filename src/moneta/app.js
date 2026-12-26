import { getModule, MODULES } from "./catalog.js";
import { blankState, makeId, todayISO, shiftDate, parseMoney, money, totalBalance } from "./core.js";
import {
  loadProfileIndex, getActiveProfile, loadProfileState, saveProfileState,
  switchActiveProfile, createFinancialProfile, addHouseholdMember,
  archiveHouseholdMember, activeMembers
} from "./profiles.js";
import { refreshExchangeRates, readCachedExchangeSnapshot, loadPriceLevelIndices } from "./exchange.js";
import { shoppingListTotals } from "./groceries.js";
import { renderApp, renderFormModal } from "./views.js";
import { initialiseReadabilityControls } from "../app/accessibility/readability.js";

const root=document.getElementById("app");
let route="home";
let profileIndex=null;
let profile=null;
let state=null;
let exchangeSnapshot=readCachedExchangeSnapshot();
let priceLevels=null;
let fxRequest=null;
let bootError="";

try{
  profileIndex=loadProfileIndex();
  profile=getActiveProfile(profileIndex);
  state=loadProfileState(profile);
}catch(error){
  bootError=String(error?.message||error);
  profileIndex={version:2,profiles:[],activeProfileId:""};
  profile={id:"recovery",name:"Recovery required",currency:"BRL",country:"BR",members:[]};
  state=blankState("BRL");
}

function notify(message,kind="success"){
  const node=document.querySelector(".toast-region");
  if(!node)return;
  node.textContent=message;
  node.dataset.kind=kind;
  node.classList.add("visible");
  clearTimeout(notify.timer);
  notify.timer=setTimeout(()=>node.classList.remove("visible"),3600);
}
function escapeText(value){
  return String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
}
function render(){
  if(bootError){
    root.innerHTML='<main class="recovery-screen"><p class="eyebrow">MONETA / DATA PROTECTION</p><h1>Your saved data needs attention.</h1><p>'+escapeText(bootError)+'</p><p>The original data has not been deleted or overwritten. Restore access to the original profile storage before continuing.</p></main>';
    return;
  }
  root.innerHTML=renderApp(state,route,profile,profileIndex,exchangeSnapshot,priceLevels);
  initialiseReadabilityControls(document);
  hydrateClientQuickEntry();
  updateSimulator();
  updateFxConverter();
}
function commit(mutator,message){
  const before=JSON.stringify(state);
  try{
    mutator(state);
    saveProfileState(profile,state);
  }catch(error){
    state=JSON.parse(before);
    render();
    notify(String(error?.message||"This change could not be saved."),"error");
    return false;
  }
  render();
  if(message)notify(message);
  return true;
}
function persistProfileIndex(next){
  try{
    profileIndex=next;
    profile=getActiveProfile(profileIndex);
    state=loadProfileState(profile);
    render();
    return true;
  }catch(error){
    notify(String(error?.message||"Could not switch profiles."),"error");
    return false;
  }
}
function openForm(id,editing=""){
  const mod=getModule(id);
  if(!mod?.collection){notify("This area does not use a standard record form.","error");return;}
  document.querySelector(".modal-scrim")?.remove();
  document.body.insertAdjacentHTML("beforeend",renderFormModal(id,state,editing||null,profile));
  document.querySelector(".modal-panel input, .modal-panel select")?.focus();
}
function closeModal(){document.querySelector(".modal-scrim")?.remove();}
function amountModal(action,id,title){
  document.querySelector(".modal-scrim")?.remove();
  document.body.insertAdjacentHTML("beforeend",
    '<div class="modal-scrim" data-close-modal><section class="modal-panel compact-modal" role="dialog" aria-modal="true"><header class="modal-header"><div><p class="eyebrow">MONETA / PROGRESS</p><h2>'+title+'</h2><p>This updates your planning record. It does not create a bank transaction.</p></div><button class="icon-close" type="button" data-close-modal>×</button></header><form data-amount-form data-action="'+action+'" data-id="'+escapeText(id)+'"><label class="field"><span>Amount to add</span><input name="amount" inputmode="decimal" placeholder="'+(profile.currency==="BRL"?"0,00":"0.00")+'" required></label><footer class="form-actions"><button type="button" class="button quiet" data-close-modal>Cancel</button><button type="submit" class="button primary">Save progress</button></footer></form></section></div>');
}
function transferModal(){
  const accounts=state.accounts||[];
  if(accounts.length<2){notify("Create at least two manual accounts before recording a transfer.","error");return;}
  const options=accounts.map((account,index)=>'<option value="'+escapeText(account.id)+'">'+escapeText(account.name)+'</option>').join("");
  document.querySelector(".modal-scrim")?.remove();
  document.body.insertAdjacentHTML("beforeend",
    '<div class="modal-scrim" data-close-modal><section class="modal-panel compact-modal" role="dialog" aria-modal="true"><header class="modal-header"><div><p class="eyebrow">MONETA / INTERNAL MOVEMENT</p><h2>Move money between accounts.</h2><p>A transfer changes two account balances. It is not income or spending.</p></div><button class="icon-close" type="button" data-close-modal>×</button></header><form data-transfer-form><div class="form-grid"><label class="field"><span>From account</span><select name="fromAccountId" required>'+options+'</select></label><label class="field"><span>To account</span><select name="toAccountId" required>'+options+'</select></label><label class="field"><span>Amount</span><input name="amount" inputmode="decimal" placeholder="'+(profile.currency==="BRL"?"0,00":"0.00")+'" required></label><label class="field"><span>Date</span><input name="date" type="date" value="'+todayISO()+'" required></label><label class="field"><span>Description</span><input name="description" maxlength="100" placeholder="Move to savings"></label></div><footer class="form-actions"><button type="button" class="button quiet" data-close-modal>Cancel</button><button type="submit" class="button primary">Record transfer</button></footer></form></section></div>');
}
function openDeleteConfirmation(id){
  const mod=getModule(route);
  if(!mod?.collection)return;
  const record=(state[mod.collection]||[]).find(item=>item.id===id);
  if(!record)return;
  document.querySelector(".modal-scrim")?.remove();
  document.body.insertAdjacentHTML("beforeend",
    '<div class="modal-scrim" data-close-modal><section class="modal-panel confirm-panel" role="dialog" aria-modal="true"><p class="eyebrow">REVIEW THIS ACTION</p><h2>Delete this record?</h2><p><strong>'+escapeText(record.name||record.clientName||"Selected record")+'</strong> will be removed from this profile.</p><footer class="form-actions"><button class="button quiet" type="button" data-close-modal>Keep record</button><button class="button danger" type="button" data-confirm-delete="'+escapeText(id)+'">Delete record</button></footer></section></div>');
}
function normaliseForm(form){
  const mod=getModule(form.dataset.module),fd=new FormData(form),record={id:form.dataset.recordId||makeId(),updatedAt:new Date().toISOString()};
  for(const field of mod.fields){
    const [name,,type]=field,value=fd.get(name);
    if(type==="money")record[name]=parseMoney(value,profile.currency);
    else if(type==="number")record[name]=value===""?0:Number(value);
    else record[name]=String(value??"").trim();
  }
  record.notes=String(fd.get("notes")||"").trim();
  return record;
}
function saveRecord(form){
  const mod=getModule(form.dataset.module);
  if(!mod?.collection)return;
  const record=normaliseForm(form),editing=Boolean(form.dataset.recordId);
  if(mod.collection==="paymentPlans"){
    record.installments=Math.max(1,Math.floor(record.installments));
    record.paidInstallments=Math.min(record.installments,Math.max(0,Math.floor(record.paidInstallments)));
    if(!record.nextDate)record.nextDate=shiftDate(record.startDate,record.frequency,record.paidInstallments);
  }
  if(mod.collection==="clients")record.active=true;
  if(mod.collection==="subscriptions")record.active=editing?(state.subscriptions.find(x=>x.id===record.id)?.active!==false):true;
  if(mod.collection==="bills")record.paid=editing?Boolean(state.bills.find(x=>x.id===record.id)?.paid):false;
  if(mod.collection==="incomeItems"||mod.collection==="expenses")record.accountId=record.accountId||state.accounts[0]?.id||"";
  if(mod.collection==="incomeItems"){
    record.kind="confirmed";
    record.source=record.source||"Manual entry";
    record.memberId=record.memberId||activeMembers(profile)[0]?.id||"";
  }
  if(mod.collection==="expenses"){
    record.kind="confirmed";
    record.memberId=record.memberId||activeMembers(profile)[0]?.id||"";
    record.allocation=record.allocation||"individual";
  }
  if(mod.collection==="bills")record.memberId=record.memberId||"";
  if(mod.collection==="subscriptions")record.memberId=record.memberId||"";
  if(mod.collection==="goals"||mod.collection==="reserves"||mod.collection==="purchasePlans"){
    record.currentAmount=record.currentAmount||0;
    record.savedAmount=record.savedAmount||0;
  }
  if(mod.collection==="debts"){
    record.balance=Math.max(0,record.balance);
    record.minimumPayment=Math.max(0,record.minimumPayment);
  }
  if(mod.collection==="assets")record.value=Math.max(0,record.value);
  const collection=mod.collection;
  const ok=commit(s=>{
    const index=s[collection].findIndex(item=>item.id===record.id);
    if(index>=0)s[collection][index]={...s[collection][index],...record};
    else s[collection].push(record);
  },editing?"Record updated.":"Record saved.");
  if(ok)closeModal();
}
function addExpense(name,amount,date=todayISO(),accountId=state.accounts[0]?.id||"",referenceId="",memberId=activeMembers(profile)[0]?.id||"",allocation="individual"){
  if(amount<=0)return null;
  const item={id:makeId(),name,amount,date,category:"other",accountId,kind:"confirmed",referenceId,memberId,allocation};
  state.expenses.push(item);
  return item;
}
function addIncome(name,amount,date=todayISO(),accountId=state.accounts[0]?.id||"",source="Manual entry",referenceId="",memberId=activeMembers(profile)[0]?.id||""){
  if(amount<=0)return null;
  const item={id:makeId(),name,amount,date,accountId,source,kind:"confirmed",referenceId,memberId};
  state.incomeItems.push(item);
  return item;
}
function runAction(action,id,context={}){
  return commit(s=>{
    if(action==="plan-payment"){
      const plan=s.paymentPlans.find(item=>item.id===id);
      if(!plan||plan.paidInstallments>=plan.installments)return;
      addExpense(plan.name+" · instalment",plan.installmentAmount,todayISO(),state.accounts[0]?.id||"",plan.id,plan.memberId||activeMembers(profile)[0]?.id||"");
      plan.paidInstallments+=1;
      plan.nextDate=plan.paidInstallments<plan.installments?shiftDate(plan.startDate,plan.frequency,plan.paidInstallments):"";
    }
    if(action==="visit-paid"){
      const visit=s.clientVisits.find(item=>item.id===id);
      if(!visit||visit.status!=="scheduled")return;
      const receipt=addIncome("Service · "+visit.clientName,visit.amount,visit.date,visit.accountId||state.accounts[0]?.id||"",visit.details||"Client service",visit.id,visit.memberId||activeMembers(profile)[0]?.id||"");
      visit.status="paid";
      visit.incomeId=receipt?.id||"";
    }
    if(action==="visit-cancel"){
      const visit=s.clientVisits.find(item=>item.id===id);
      if(visit&&visit.status==="scheduled")visit.status="cancelled";
    }
    if(action==="bill-paid"){
      const bill=s.bills.find(item=>item.id===id);
      if(!bill||bill.paid)return;
      addExpense(bill.name,bill.amount,todayISO(),bill.accountId||state.accounts[0]?.id||"",bill.id,bill.memberId||activeMembers(profile)[0]?.id||"");
      bill.paid=true;
    }
    if(action==="debt-payment"){
      const debt=s.debts.find(item=>item.id===id);
      if(!debt||debt.balance<=0||debt.minimumPayment<=0)return;
      const amount=Math.min(debt.balance,debt.minimumPayment);
      addExpense("Debt payment · "+debt.name,amount,todayISO(),state.accounts[0]?.id||"",debt.id);
      debt.balance-=amount;
    }
    if(action==="archive-member"){
      profileIndex=archiveHouseholdMember(profileIndex,profile.id,id);
      profile=getActiveProfile(profileIndex);
    }
    if(action==="mark-shopping-item"){
      const list=s.shoppingLists.find(item=>item.id===context.listId);
      const item=list?.items?.find(record=>record.id===id);
      if(item&&!item.purchased){
        item.purchased=true;
        item.actualUnitPriceCents=Number(item.unitPriceCents)||0;
        item.purchasedAt=todayISO();
        item.memberId=item.memberId||activeMembers(profile)[0]?.id||"";
      }
    }
    if(action==="complete-shopping-list"){
      const list=s.shoppingLists.find(item=>item.id===id);
      if(!list||list.status==="completed")return;
      const totals=shoppingListTotals(list);
      if(totals.purchasedCount===0)throw new Error("Mark at least one product as bought before completing this shop.");
      const member=list.memberId||activeMembers(profile)[0]?.id||"";
      const expense=addExpense("Groceries · "+list.name,totals.purchasedCents,list.completedAt||todayISO(),state.accounts[0]?.id||"",list.id,member,"shared");
      for(const item of list.items.filter(record=>record.purchased)){
        s.priceObservations.push({
          id:makeId(),productId:item.productId,priceCents:Number(item.actualUnitPriceCents??item.unitPriceCents)||0,
          packageQuantity:Number(item.packageQuantity)||1,packageUnit:item.packageUnit||"each",
          store:item.store||list.store||"",brandLabel:item.brandLabel||"",date:item.purchasedAt||todayISO(),
          memberId:item.memberId||member,shoppingListId:list.id,expenseId:expense?.id||""
        });
      }
      list.status="completed";
      list.completedAt=todayISO();
      list.totalCents=totals.purchasedCents;
      list.expenseId=expense?.id||"";
    }
    if(action==="add-product-to-list"){
      const product=s.products.find(item=>item.id===id);
      const list=s.shoppingLists.find(item=>item.status!=="completed");
      if(!product)throw new Error("Product not found.");
      if(!list)throw new Error("Create a shopping list first.");
      const latest=s.priceObservations.filter(item=>item.productId===id).sort((a,b)=>b.date.localeCompare(a.date))[0];
      if(!latest)throw new Error("Record a price before adding this product to a shopping list.");
      list.items.push({
        id:makeId(),productId:id,productName:product.name,quantity:1,
        unitPriceCents:latest.priceCents,packageQuantity:latest.packageQuantity,
        packageUnit:latest.packageUnit,brandLabel:product.brandLabel,store:latest.store,
        memberId:activeMembers(profile)[0]?.id||"",purchased:false
      });
    }
  },({
    "plan-payment":"Payment recorded.","visit-paid":"Service marked as received.",
    "visit-cancel":"Service cancelled.","bill-paid":"Bill marked as paid.",
    "debt-payment":"Debt payment recorded.","archive-member":"Household member archived.",
    "mark-shopping-item":"Item marked as bought.","complete-shopping-list":"Shopping purchase recorded.",
    "record-product-price":"Price entry selected.","add-product-to-list":"Product added to the next shopping list."
  })[action]||"Changes saved.");
}
function hydrateClientQuickEntry(){
  const form=document.querySelector("[data-service-form]");
  if(!form)return;
  const select=form.querySelector('[name="clientId"]');
  const input=form.querySelector('[name="partAmount"]');
  const client=state.clients.find(item=>item.id===select?.value);
  if(input&&!input.value&&client?.defaultAmount)input.value=(client.defaultAmount/100).toFixed(2).replace(".",profile.currency==="BRL"?",":".");
  updateServiceTotal();
}
function updateServiceTotal(){
  const form=document.querySelector("[data-service-form]");
  if(!form)return;
  const total=[...form.querySelectorAll('[name="partAmount"]')].reduce((sum,input)=>sum+parseMoney(input.value,profile.currency),0);
  const out=form.querySelector("[data-service-total]");
  if(out)out.textContent=money(total,profile.currency);
}
function quoteValues(form){
  const lines=[...form.querySelectorAll(".quote-line")];
  const lineTotals=lines.map(line=>Math.round(parseMoney(line.querySelector('[name="unitPrice"]').value,profile.currency)*Math.max(0,Number(line.querySelector('[name="quantity"]').value)||0)));
  const base=lineTotals.reduce((sum,value)=>sum+value,0);
  const costs=parseMoney(form.querySelector('[name="costs"]')?.value||0,profile.currency);
  const margin=Math.max(0,Number(form.querySelector('[name="margin"]')?.value)||0);
  const total=Math.round((base+costs)*(1+margin/100));
  lines.forEach((line,index)=>{const output=line.querySelector("[data-line-total]");if(output)output.textContent=money(lineTotals[index],profile.currency);});
  const output=form.querySelector("[data-quote-total]");
  if(output)output.textContent=money(total,profile.currency);
  return {lines,total,base,costs,margin};
}
function updateSimulator(){
  const form=document.querySelector(".simulator-form");
  if(!form)return;
  const price=parseMoney(form.querySelector('[data-sim="price"]').value,profile.currency);
  const count=Math.max(1,Math.floor(Number(form.querySelector('[data-sim="count"]').value)||1));
  const rate=Math.max(0,Number(form.querySelector('[data-sim="rate"]').value)||0);
  const total=Math.round(price*(1+rate/100));
  document.querySelector("[data-sim-result]").textContent=money(Math.round(total/count),profile.currency);
  document.querySelector("[data-sim-total]").textContent=money(total,profile.currency);
  document.querySelector("[data-sim-extra]").textContent=money(total-price,profile.currency);
  document.querySelector("[data-sim-count]")?.replaceChildren(String(count));
}
function updateFxConverter(){
  const form=document.querySelector("[data-fx-converter]");
  if(!form)return;
  const fd=new FormData(form),amount=Number(fd.get("amount"))||0,from=String(fd.get("from")),to=String(fd.get("to"));
  const rate=currency=>{
    if(currency==="BRL")return 1;
    return exchangeSnapshot?.summaries?.[currency]?.rate??null;
  };
  const source=rate(from),target=rate(to),output=form.querySelector("[data-fx-converted]");
  if(!Number.isFinite(source)||!Number.isFinite(target)||target<=0){
    output.textContent="Waiting for rates";
    return;
  }
  const converted=amount*source/target;
  output.textContent=money(Math.round(converted*100),to);
}
async function ensureFxData(force=false){
  if(fxRequest)return fxRequest;
  fxRequest=(async()=>{
    const [rates,levels]=await Promise.all([
      refreshExchangeRates({force}),loadPriceLevelIndices({force})
    ]);
    exchangeSnapshot=rates;
    priceLevels=levels;
    return true;
  })();
  try{return await fxRequest;}
  catch(error){notify("Some exchange sources could not be reached. Cached data remains available.","error");return false;}
  finally{fxRequest=null;render();}
}
function exportBackup(){
  const payload=JSON.stringify({
    application:"MONETA",schemaVersion:2,exportedAt:new Date().toISOString(),
    activeProfile:profile.id,
    profiles:profileIndex.profiles.map(item=>({profile:item,data:loadProfileState(item)}))
  },null,2);
  const blob=new Blob([payload],{type:"application/json"});
  const url=URL.createObjectURL(blob),anchor=document.createElement("a");
  anchor.href=url;
  anchor.download="moneta-"+profile.currency.toLowerCase()+"-backup-"+todayISO()+".json";
  anchor.click();
  URL.revokeObjectURL(url);
  notify("Profile backup prepared.");
}
function refreshExchange(){
  notify("Checking exchange-rate sources…");
  void ensureFxData(false);
}
function saveShoppingList(form){
  const fd=new FormData(form);
  const name=String(fd.get("name")||"").trim();
  const plannedDate=String(fd.get("plannedDate")||"");
  if(!name||!plannedDate){notify("Add a list name and shopping date.","error");return;}
  commit(s=>s.shoppingLists.push({
    id:makeId(),name,plannedDate,store:String(fd.get("store")||"").trim(),
    memberId:String(fd.get("memberId")||activeMembers(profile)[0]?.id||""),
    allocation:"shared",status:"planned",items:[],createdAt:new Date().toISOString()
  }),"Shopping list created.");
}
function saveGroceryProduct(form){
  const fd=new FormData(form),name=String(fd.get("name")||"").trim();
  if(!name){notify("Enter a product name.","error");return;}
  const id=makeId(),price=parseMoney(fd.get("price"),profile.currency),quantity=Number(fd.get("packageQuantity"))||1;
  if(quantity<=0){notify("Package size must be greater than zero.","error");return;}
  const record={
    id,name,brandLabel:String(fd.get("brandLabel")||"").trim(),
    category:String(fd.get("category")||"other"),packageQuantity:quantity,
    packageUnit:String(fd.get("packageUnit")||"each"),
    expectedMonthlyPacks:Math.max(0,Number(fd.get("expectedMonthlyPacks"))||0),
    essential:fd.get("essential")==="on",createdAt:new Date().toISOString()
  };
  commit(s=>{
    s.products.push(record);
    if(price>0)s.priceObservations.push({
      id:makeId(),productId:id,priceCents:price,packageQuantity:quantity,
      packageUnit:record.packageUnit,store:String(fd.get("store")||"").trim(),
      brandLabel:record.brandLabel,date:todayISO(),memberId:activeMembers(profile)[0]?.id||""
    });
  },"Product saved to your price book.");
}
function saveGroceryItem(form){
  const fd=new FormData(form),list=state.shoppingLists.find(item=>item.id===form.dataset.listId);
  const product=state.products.find(item=>item.id===fd.get("productId"));
  const quantity=Number(fd.get("quantity"))||0,price=parseMoney(fd.get("unitPrice"),profile.currency);
  if(!list||!product||quantity<=0||price<=0){notify("Choose a product and enter a valid quantity and price.","error");return;}
  commit(s=>{
    const target=s.shoppingLists.find(item=>item.id===list.id);
    target.items.push({
      id:makeId(),productId:product.id,productName:product.name,quantity,unitPriceCents:price,
      packageQuantity:product.packageQuantity,packageUnit:product.packageUnit,
      brandLabel:product.brandLabel,store:String(fd.get("store")||target.store||"").trim(),
      memberId:String(fd.get("memberId")||activeMembers(profile)[0]?.id||""),purchased:false
    });
  },"Shopping item added.");
}
function savePriceObservation(form){
  const fd=new FormData(form),product=state.products.find(item=>item.id===fd.get("productId"));
  const price=parseMoney(fd.get("price"),profile.currency),quantity=Number(fd.get("packageQuantity"))||0;
  if(!product||price<=0||quantity<=0){notify("Choose a product and enter a valid package price.","error");return;}
  commit(s=>s.priceObservations.push({
    id:makeId(),productId:product.id,priceCents:price,packageQuantity:quantity,
    packageUnit:String(fd.get("packageUnit")||product.packageUnit),
    store:String(fd.get("store")||"").trim(),brandLabel:product.brandLabel,
    date:String(fd.get("date")||todayISO()),memberId:activeMembers(profile)[0]?.id||""
  }),"Price observation recorded.");
}
function handleProfileCreate(form){
  const fd=new FormData(form),currency=String(fd.get("currency")||""),name=String(fd.get("name")||"").trim();
  try{
    const next=createFinancialProfile(profileIndex,currency,name);
    persistProfileIndex(next);
    route="home";
    render();
    notify("New "+currency+" profile created with separate records.");
  }catch(error){notify(String(error?.message||error),"error");}
}
function switchProfile(id){
  try{
    const next=switchActiveProfile(profileIndex,id);
    persistProfileIndex(next);
    route="home";
    render();
    notify("Financial profile switched. Values were not converted.");
  }catch(error){notify(String(error?.message||error),"error");}
}
function handleTransfer(form){
  const fd=new FormData(form),from=String(fd.get("fromAccountId")),to=String(fd.get("toAccountId"));
  const amount=parseMoney(fd.get("amount"),profile.currency);
  if(from===to||!state.accounts.some(item=>item.id===from)||!state.accounts.some(item=>item.id===to)){
    notify("Choose two different accounts.","error");return;
  }
  if(amount<=0){notify("Enter an amount greater than zero.","error");return;}
  const ok=commit(s=>s.transfers.push({
    id:makeId(),fromAccountId:from,toAccountId:to,amount,
    date:String(fd.get("date")||todayISO()),description:String(fd.get("description")||"").trim(),
    createdAt:new Date().toISOString()
  }),"Transfer recorded. It was excluded from income and spending.");
  if(ok)closeModal();
}
function saveRecordService(form){
  const fd=new FormData(form),client=state.clients.find(item=>item.id===fd.get("clientId"));
  const amount=[...fd.getAll("partAmount")].reduce((sum,value)=>sum+parseMoney(value,profile.currency),0);
  if(!client||amount<=0){notify("Choose a client and enter at least one amount.","error");return;}
  commit(s=>s.clientVisits.push({
    id:makeId(),clientId:client.id,clientName:client.name,
    date:String(fd.get("date")||todayISO()),details:String(fd.get("details")||"").trim(),
    amount,status:"scheduled",memberId:activeMembers(profile)[0]?.id||"",
    createdAt:new Date().toISOString()
  }),"Service added to the diary.");
}
function saveProgress(form){
  const fd=new FormData(form),amount=parseMoney(fd.get("amount"),profile.currency);
  const kind=form.dataset.action,id=form.dataset.id;
  if(amount<=0){notify("Enter an amount greater than zero.","error");return;}
  const ok=commit(s=>{
    if(kind==="goal-contribute"){const item=s.goals.find(x=>x.id===id);if(item)item.currentAmount+=amount;}
    if(kind==="reserve-contribute"){const item=s.reserves.find(x=>x.id===id);if(item)item.currentAmount+=amount;}
    if(kind==="purchase-contribute"){const item=s.purchasePlans.find(x=>x.id===id);if(item)item.savedAmount+=amount;}
  },"Progress updated.");
  if(ok)closeModal();
}
function saveQuote(form){
  const values=quoteValues(form),name=String(new FormData(form).get("name")||"").trim();
  if(!name||values.total<=0){notify("Add a job name and at least one priced item.","error");return;}
  commit(s=>s.quotes.push({
    id:makeId(),name,date:todayISO(),total:values.total,items:values.lines.length,
    base:values.base,costs:values.costs,margin:values.margin
  }),"Quote saved.");
}
function quoteAddLine(){
  const holder=document.querySelector(".quote-items");
  holder?.insertAdjacentHTML("beforeend",
    '<div class="quote-line"><input name="itemName" placeholder="Service item" value="Additional item"><input name="unitPrice" inputmode="decimal" placeholder="0,00"><input name="quantity" type="number" min=".01" step=".01" value="1"><b data-line-total>R$ 0,00</b><button type="button" data-remove-line>×</button></div>');
  const form=document.querySelector("[data-quote-form]");
  if(form)quoteValues(form);
}
function confirmDelete(id){
  const mod=getModule(route);
  if(!mod?.collection)return;
  commit(s=>{
    s[mod.collection]=s[mod.collection].filter(item=>item.id!==id);
  },"Record deleted.");
  closeModal();
}

document.addEventListener("click",event=>{
  const target=event.target.closest("button,[data-module],[data-nav],[data-open-form],[data-edit],[data-delete],[data-action],[data-close-modal],[data-switch-profile]");
  if(!target)return;
  if(target.hasAttribute("data-close-modal")){
    if(target.classList.contains("modal-scrim")&&event.target!==target)return;
    closeModal();return;
  }
  if(target.dataset.nav){
    event.preventDefault();
    route=target.dataset.nav;
    render();
    window.scrollTo({top:0,behavior:"instant"});
    if(route==="currency-intelligence")void ensureFxData(false);
    return;
  }
  if(target.dataset.module){
    route=target.dataset.module;
    render();
    window.scrollTo({top:0,behavior:"instant"});
    if(route==="currency-intelligence")void ensureFxData(false);
    return;
  }
  if(target.dataset.switchProfile){switchProfile(target.dataset.switchProfile);return;}
  if(target.dataset.openForm){openForm(target.dataset.openForm);return;}
  if(target.dataset.edit){
    const mod=getModule(route);
    if(mod?.collection)openForm(route,target.dataset.edit);
    return;
  }
  if(target.dataset.delete){openDeleteConfirmation(target.dataset.delete);return;}
  if(target.dataset.confirmDelete){confirmDelete(target.dataset.confirmDelete);return;}
  if(target.dataset.action==="export"){exportBackup();return;}
  if(target.dataset.action==="new-transfer"){transferModal();return;}
  if(target.dataset.action==="refresh-exchange"){refreshExchange();return;}
  if(target.dataset.action==="goal-contribute"||target.dataset.action==="reserve-contribute"||target.dataset.action==="purchase-contribute"){
    amountModal(target.dataset.action,target.dataset.id,"Add to your target");return;
  }
  if(target.hasAttribute("data-add-amount")){
    document.querySelector(".amount-parts")?.insertAdjacentHTML("beforeend",'<input name="partAmount" inputmode="decimal" placeholder="'+(profile.currency==="BRL"?"0,00":"0.00")+'">');
    return;
  }
  if(target.hasAttribute("data-add-quote-line")){quoteAddLine();return;}
  if(target.hasAttribute("data-remove-line")){
    target.closest(".quote-line")?.remove();
    const form=document.querySelector("[data-quote-form]");if(form)quoteValues(form);
    return;
  }
  if(target.dataset.action==="record-product-price"){
    const form=document.querySelector("[data-grocery-price-form]");
    const select=form?.querySelector('[name="productId"]');
    if(select){select.value=target.dataset.id;form.scrollIntoView({behavior:"smooth",block:"center"});form.querySelector('[name="store"]')?.focus();}
    return;
  }
  if(target.dataset.action){
    runAction(target.dataset.action,target.dataset.id,{listId:target.dataset.listId||""});
    return;
  }
});
document.addEventListener("submit",event=>{
  const form=event.target;
  if(form.matches("[data-record-form]")){event.preventDefault();saveRecord(form);return;}
  if(form.matches("[data-service-form]")){event.preventDefault();saveRecordService(form);return;}
  if(form.matches("[data-amount-form]")){event.preventDefault();saveProgress(form);return;}
  if(form.matches("[data-transfer-form]")){event.preventDefault();handleTransfer(form);return;}
  if(form.matches("[data-quote-form]")){event.preventDefault();saveQuote(form);return;}
  if(form.matches("[data-create-profile-form]")){event.preventDefault();handleProfileCreate(form);return;}
  if(form.matches("[data-member-form]")){
    event.preventDefault();
    try{
      const fd=new FormData(form);
      const result=addHouseholdMember(profileIndex,profile.id,String(fd.get("name")||""));
      profileIndex=result.index;
      profile=getActiveProfile(profileIndex);
      render();
      notify("Household member added. Local attribution is now available.");
    }catch(error){notify(String(error?.message||error),"error");}
    return;
  }
  if(form.matches("[data-grocery-list-form]")){event.preventDefault();saveShoppingList(form);return;}
  if(form.matches("[data-grocery-product-form]")){event.preventDefault();saveGroceryProduct(form);return;}
  if(form.matches("[data-grocery-item-form]")){event.preventDefault();saveGroceryItem(form);return;}
  if(form.matches("[data-grocery-price-form]")){event.preventDefault();savePriceObservation(form);return;}
  if(form.matches("[data-fx-converter]")){event.preventDefault();updateFxConverter();return;}
});
document.addEventListener("input",event=>{
  if(event.target.matches('[name="partAmount"]'))updateServiceTotal();
  if(event.target.closest("[data-quote-form]"))quoteValues(event.target.closest("[data-quote-form]"));
  if(event.target.matches("[data-sim]"))updateSimulator();
  if(event.target.closest("[data-fx-converter]"))updateFxConverter();
});
document.addEventListener("change",event=>{
  if(event.target.matches('[data-service-form] [name="clientId"]')){
    const form=event.target.closest("[data-service-form]");
    const client=state.clients.find(item=>item.id===event.target.value);
    const input=form?.querySelector('[name="partAmount"]');
    if(input&&client?.defaultAmount)input.value=(client.defaultAmount/100).toFixed(2).replace(".",profile.currency==="BRL"?",":".");
    updateServiceTotal();
  }
  if(event.target.closest("[data-fx-converter]"))updateFxConverter();
});
window.addEventListener("storage",event=>{
  if(event.key?.startsWith("moneta.profile-data.v2.")||event.key==="moneta.profile-index.v2"){
    try{
      profileIndex=loadProfileIndex();
      profile=getActiveProfile(profileIndex);
      state=loadProfileState(profile);
      render();
      notify("Profile data refreshed from this browser.");
    }catch(error){notify(String(error?.message||error),"error");}
  }
});

if(!bootError){
  render();
  if(route==="currency-intelligence")void ensureFxData(false);
}
