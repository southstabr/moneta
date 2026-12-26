import { observeWritingFields } from "./app/forms/field-examples.js";
import { observeCanadianEnglishUI, getInterfaceLanguage, setInterfaceLanguage } from "./app/localization.js";
import { MEASUREMENT_UNIT_OPTIONS, nameOptionsFrom, resolveFieldControl } from "./app/forms/field-catalogs.js";
import { normalizeFieldValue, validateFieldDefinitions } from "./app/forms/field-contracts.js";
import { renderModalShell } from "./app/forms/modal-shell.js";
import { observeModalPageLock } from "./app/forms/modal-page-lock.js";
import { formatMoney, toCents } from "./domain/core/money.js";
import { calculateBalances, summarize, currentLocalISODate, selectFinancialProfileLedger, isISODate } from "./domain/core/ledger.js";
import { loadState, saveState, exportBackup, restoreBackup, diagnoseState, getActiveFinancialCurrency, setActiveFinancialCurrency } from "./infrastructure/storage.js";
import { createEmptyState, appendAudit } from "./domain/core/financial-state.js";
import { MODULES, assertModuleRegistry } from "./app/module-registry.js";
import { getBankingSection, renderBankingSectionNavigation } from "./app/navigation/module-navigation.js";
import { isBankingHubModule, getHubDefaultTab } from "./app/navigation/banking-hubs.js";
import { renderBankingHub } from "./app/banking-hub-renderer.js";
import { renderFinancialRecords } from "./app/financial-records-renderer.js";
import { readDisplayPreferences, setDisplayPreference, applyDisplayPreferences } from "./app/settings/display-preferences.js";
import { renderSettingsPage } from "./app/settings/settings-page.js";
import { getLearningCatalog, fieldGuidance } from "./app/learning-center.js";
import { EMPLOYMENT_TYPES, DISCIPLINE_MODES, TRANSACTION_CATEGORIES, EXPENSE_CATEGORIES, INCOME_CATEGORIES, PAYMENT_METHODS } from "./domain/finance-catalog.js";
import { readFinancialProfile, updateFinancialProfile } from "./domain/financial-profile.js";
import { WORKSPACE_PANELS, getWorkspacePanel, getWorkspaceItems } from "./app/workspace-ui.js";
import { addCreditCard, addAsset, addRecurrence, addShoppingList, addGoal, addProject, addProtectionPlan, addBudget, addIncomeSource, addIncomeForecast, addCommitment, addTransaction, acquireAsset, purchaseOnCreditCard, payCreditCard, contributeToGoal, withdrawFromGoal, budgetUsage, projectUsage, assetNetWorth, recordProjectExpense, revalueAsset, setCreditCardActive, recordUtilityBillPayment, recordSubscriptionPayment, generateRecurringTransaction, purchaseShoppingItem } from "./application/advanced-commands.js";
import { createAccount } from "./domain/core/accounts.js";
import { createIncomeOccurrence } from "./domain/planning/income.js";
import { createCommitment } from "./domain/planning/commitments.js";
import { cardAvailableLimit, cardStatement, cardCycleForDate, goalProgress } from "./domain/credit/advanced-finance.js";
import { buildFinancialIntelligence } from "./domain/analytics/financial-intelligence.js";
import { previewLegacyImport, validateLegacyImport } from "./domain/migration/legacy-import.js";
import { confirmIncomeOccurrence, payCommitment } from "./application/commands/financial-commands.js";
import { generateAllDueRecurrences, createInstallmentPlan, recordStockMovement, simulateDebtAmortization } from "./domain/operations/advanced-operations.js";
import { applyCardFinanceCharges, rolloverOverdueUtilityBills, recordMeterReading, reconcileUtilityBillToMeter, getCardCycleStatements, receiveInventoryBatch, consumeInventoryFEFO, reverseTransactionWithAudit, editTransactionWithAudit } from "./domain/operations/reconciliation.js";

assertModuleRegistry();
let activeCurrency = "BRL";
try { activeCurrency = getActiveFinancialCurrency(); } catch {}
const loaded=loadState(undefined, activeCurrency);
let recoveryBlocked=loaded.status==="recovery-required";
let state=loaded.state ?? createEmptyState({ currency: activeCurrency });
let active="overview";
let learningOpen=false;
let settingsOpen=false;
let statementOpen=false;
let moreOpen=false;
let statementFilter="all";
let bottomView="start";
let settingsSection="appearance";
let displayPreferences=readDisplayPreferences();
let balanceHidden=false;
let showAllCards=false;
let showAllAccounts=false;
let showAllBudgets=false;
let hubTab="overview";
let month=new Date().toISOString().slice(0,7);
const $=(s,r=document)=>r.querySelector(s);
observeCanadianEnglishUI(document);
const view=$("#view");
const money=n=>formatMoney(n,state.settings?.currency ?? activeCurrency,getInterfaceLanguage());
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));

let noticeTimer=null;
function notify(message,kind="info"){
 let notice=$("#app-notice");
 if(!notice){
  notice=document.createElement("div");
  notice.id="app-notice";
  notice.className="app-toast";
  notice.setAttribute("role","status");
  notice.setAttribute("aria-live","polite");
  notice.setAttribute("aria-atomic","true");
  document.body.append(notice);
 }
 notice.textContent=String(message??"");
 notice.dataset.kind=kind;
 notice.hidden=false;
 notice.classList.remove("is-leaving");
 requestAnimationFrame(()=>notice.classList.add("is-visible"));
 clearTimeout(noticeTimer);
 noticeTimer=setTimeout(()=>{
  notice.classList.remove("is-visible");
  notice.classList.add("is-leaving");
  setTimeout(()=>{notice.hidden=true;notice.classList.remove("is-leaving");},220);
 },4200);
}

function modalDensity(fieldCount){
 return fieldCount<=4?"compact":fieldCount<=8?"standard":"wide";
}
function mountModalShell(options){
 const {onRequestClose,...shellOptions}=options;
 const returnFocus=document.activeElement;
 view.insertAdjacentHTML("afterbegin",renderModalShell(shellOptions));
 const modal=view.querySelector("#"+CSS.escape(shellOptions.backdropId));
 const dialog=modal?.querySelector("#"+CSS.escape(shellOptions.dialogId));
 if(!modal||!dialog){modal?.remove();throw new Error("Não foi possível montar a janela solicitada.");}
 let closed=false;
 const close=()=>{
  if(closed)return;
  closed=true;
  document.removeEventListener("keydown",onKeydown);
  modal.remove();
  if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
 };
 const mounted={modal,dialog,close,returnFocus,onRequestClose:null};
 mounted.onRequestClose=()=>{if(typeof onRequestClose==="function")onRequestClose(mounted);else close();};
 const onKeydown=event=>{
  if(event.key==="Escape"){
   if(event.defaultPrevented)return;
   event.preventDefault();event.stopPropagation();mounted.onRequestClose();return;
  }
  if(event.key!=="Tab")return;
  const focusableSelector='button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])';
  const dialogFocusable=[...dialog.querySelectorAll(focusableSelector)];
  const popoverFocusable=[...document.querySelectorAll('[data-viewport-popover="true"]')]
   .flatMap(popover=>[...popover.querySelectorAll(focusableSelector)]);
  const focusable=[...dialogFocusable,...popoverFocusable]
   .filter(item=>!item.hidden&&item.getClientRects().length);
  if(!focusable.length)return;
  const first=focusable[0],last=focusable[focusable.length-1];
  if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus({preventScroll:true});}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus({preventScroll:true});}
 };
 document.addEventListener("keydown",onKeydown);
  dialog.querySelector("[data-modal-close]")?.addEventListener("click",()=>mounted.onRequestClose());
 dialog.querySelector("[data-modal-close]")?.focus({preventScroll:true});
 return mounted;
}
function modalFields(markup){
 return '<div class="sp-modal-form-grid">'+markup+"</div>";
}


const navIcons=["⌂","◈","⇄","＋","▤","⬡","▦","◷","↻","▦","▱","▣","◎","▤","⚙"];
const descriptors={
 "cashflow":{title:"Livro universal",collection:"transactions",kind:"transaction",fields:[["type","Tipo","select",[["expense","Despesa"],["income","Receita"],["transfer","Transferência"]]],["description","Descrição","text"],["categoryId","Categoria","category"],["paymentMethod","Meio de pagamento","select",PAYMENT_METHODS],["amount","Valor (R$)","money"],["date","Data","date"],["accountId","Conta","account"],["destinationAccountId","Conta de destino","account"],["status","Estado","select",[["confirmed","Confirmada"],["pending","Pendente"]]]]},
 "occasional-income":{title:"Entradas avulsas",collection:"incomeOccurrences",kind:"incomeOccurrence",fields:[["sourceId","Fonte de renda","source"],["expectedDate","Data prevista","date"],["amount","Valor (R$)","money"]]},
 "income-work":{title:"Fontes de renda",collection:"incomeSources",kind:"incomeSource",fields:[["name","Nome da fonte","text"],["kind","Tipo","select",[["employment","Emprego"],["freelance","Freelance"],["benefit","Benefício"],["other","Outro"]]],["frequency","Frequência","select",[["weekly","Semanal"],["biweekly","Quinzenal"],["monthly","Mensal"],["irregular","Irregular"]]],["expectedAmount","Valor esperado (R$)","money"],["expectedDay","Dia previsto","number"]]},
 "financial-protection":{title:"Planos de protecção",collection:"protectionPlans",kind:"protection",fields:[["name","Nome do plano","text"],["target","Reserva necessária (R$)","money"],["reserveAccountId","Conta de reserva","account"],["monthlyEssential","Despesas essenciais mensais (R$)","money"]]},
 "budget":{title:"Orçamentos",collection:"budgets",kind:"budget",fields:[["name","Nome","text"],["categoryId","Categoria","category"],["limit","Limite (R$)","money"],["month","Mês","month"]]},
 "commitments":{title:"Compromissos",collection:"commitments",kind:"commitment",fields:[["name","Descrição","text"],["amount","Valor (R$)","money"],["dueDate","Vencimento","date"],["categoryId","Categoria","category"],["accountId","Conta associada","account"]]},
 "routines":{title:"Recorrências",collection:"recurrenceRules",kind:"recurrence",fields:[["name","Descrição","text"],["type","Tipo","select",[["expense","Despesa"],["income","Receita"]]],["amount","Valor (R$)","money"],["accountId","Conta","account"],["frequency","Frequência","select",[["weekly","Semanal"],["biweekly","Quinzenal"],["monthly","Mensal"],["quarterly","Trimestral"],["annual","Anual"]]],["startDate","Início","date"]]},
 "shopping":{title:"Listas de compras",collection:"shoppingLists",kind:"shopping",fields:[["name","Nome da lista","text"],["itemName","Primeiro produto","text"],["quantity","Quantidade","number"],["unitPrice","Preço unitário (R$)","money"]]},
 "vault":{title:"Contas e reservas",collection:"accounts",kind:"account",fields:[["name","Nome da conta","text"],["type","Tipo","select",[["bank","Bancária"],["cash","Dinheiro"],["savings","Poupança"],["reserve","Reserva"],["other","Outra"]]],["balance","Saldo inicial (R$)","money"]]},
 "goals-projects":{title:"Metas",collection:"goals",kind:"goal",fields:[["name","Nome da meta","text"],["target","Valor-alvo (R$)","money"],["reserveAccountId","Conta de reserva","account"],["deadline","Prazo","date"]]},
 "credit-assets":{title:"Cartões",collection:"creditCards",kind:"card",fields:[["name","Nome do cartão","text"],["issuer","Banco/emissor","text"],["limit","Limite total (R$)","money"],["purpose","Finalidade","select",[["general","Uso geral"],["online","Online"],["in-person","Presencial"],["reserve","Reserva"]]],["isPrimary","Cartão principal","select",[["false","Não"],["true","Sim"]]],["closingDay","Dia de fechamento","number"],["dueDay","Dia de vencimento","number"],["revolvingMonthlyPercent","Juros rotativos ao mês (%)","number"],["minimumPayment","Pagamento mínimo (R$)","money"],["lateFee","Multa por atraso (R$)","money"]]},
 "asset":{title:"Activo",collection:"assets",kind:"asset",fields:[["name","Nome do activo","text"],["kind","Tipo","select",[["property","Imóvel"],["vehicle","Veículo"],["equipment","Equipamento"],["other","Outro"]]],["acquiredAt","Data de aquisição","date"],["acquisitionValue","Valor de aquisição (R$)","money"],["currentValue","Valor actual (R$)","money"],["accountId","Conta usada na aquisição","account"]]},
 "project":{title:"Projecto",collection:"projects",kind:"project",fields:[["name","Nome do projecto","text"],["budget","Orçamento (R$)","money"],["startDate","Início","date"],["targetDate","Prazo","date"]]},
};
const titles=Object.fromEntries(MODULES.map(m=>[m.id,m.label]));
let lastPersistedSnapshot=JSON.stringify(state);
function save(){
 if(recoveryBlocked)throw Error("Importe um backup válido antes de voltar a gravar.");
 try{
  saveState(state, undefined, activeCurrency);
  lastPersistedSnapshot=JSON.stringify(state);
  $("#storage-status").textContent="Salvo neste dispositivo";
  $("#storage-status").removeAttribute("data-error");
 }catch(error){
  if(lastPersistedSnapshot)state=JSON.parse(lastPersistedSnapshot);
  $("#storage-status").textContent="Falha ao salvar";
  $("#storage-status").dataset.error="true";
  throw new Error("Não foi possível guardar os dados neste dispositivo. A última versão salva foi preservada. "+error.message);
 }
}
if(!recoveryBlocked){
 try{
  const rollover=rolloverOverdueUtilityBills(state,currentLocalISODate());
  if(rollover.auditLog.length>state.auditLog.length){state=rollover;delete state.result;saveState(state);lastPersistedSnapshot=JSON.stringify(state);}
 }catch(error){console.warn("Não foi possível transportar automaticamente as contas vencidas:",error);}
}
function panel(title,body,action=""){return '<section class="panel moneta-panel"><div class="panel-head"><h2>'+title+'</h2>'+action+'</div>'+body+'</section>';}
function rows(items,kind){if(!items?.length)return '<p class="empty-state">Ainda não há registos nesta área.</p>';return items.map(x=>'<div class="data-row"><div><b>'+esc(x.name??x.description??x.id)+'</b><small>'+esc([x.date??x.dueDate??x.expectedDate??x.frequency??x.kind??x.status??null,x.categoryId?TRANSACTION_CATEGORIES.find(([id])=>id===x.categoryId)?.[1]:null,x.paymentMethod?PAYMENT_METHODS.find(([id])=>id===x.paymentMethod)?.[1]:null].filter(Boolean).join(" · ")||"Registo")+'</small></div><strong>'+((x.amountCents??x.targetCents??x.limitCents??x.currentValueCents)!=null?money(x.amountCents??x.targetCents??x.limitCents??x.currentValueCents):"")+'</strong></div>').join("");}
function fieldHtml([key,label,originalType,originalOptions]){
 const field=resolveFieldControl({key,label,type:originalType,options:originalOptions});
 const type=field.type??"text";
 const opts=field.options??originalOptions;
 const id="entry-field-"+key;
 let input="";
 if(type==="category"){
  input='<select id="'+id+'" name="'+key+'" required><option value="">Seleccionar categoria</option>'+
   TRANSACTION_CATEGORIES.map(([value,title])=>'<option value="'+esc(value)+'">'+esc(title)+'</option>').join("")+'</select>';
 }else if(type==="select"||type==="quantity"){
  input='<select id="'+id+'" name="'+key+'" required><option value="">Seleccionar uma opção</option>'+
   (opts??[]).map(([value,title])=>'<option value="'+esc(value)+'">'+esc(title)+'</option>').join("")+'</select>';
 }else if(type==="account"){
  input='<select id="'+id+'" name="'+key+'" required><option value="">Seleccionar conta</option>'+
   state.accounts.map(account=>'<option value="'+esc(account.id)+'">'+esc(account.name)+'</option>').join("")+'</select>';
 }else if(type==="source"){
  input='<select id="'+id+'" name="'+key+'" required><option value="">Seleccionar fonte</option>'+
   state.incomeSources.map(source=>'<option value="'+esc(source.id)+'">'+esc(source.name)+'</option>').join("")+'</select>';
 }else{
  input='<input id="'+id+'" name="'+key+'" type="'+(type==="money"?"text":type==="number"?"number":type)+'" '+
   (type==="money"?'inputmode="decimal" placeholder="0,00"':"")+
   (key==="revolvingMonthlyPercent"||key==="minimumPayment"||key==="lateFee"?' value="0"':"")+
   (key==="issuer"?"":" required")+'>';
 }
 return '<div class="dialog-field"><label for="'+id+'">'+esc(label)+'</label>'+input+'</div>';
}
function openForm(kind,preset={}){
 const d=descriptors[kind];if(!d)return;
 const mounted=mountModalShell({
  backdropId:"record-form-modal",dialogId:"record-form",closeId:"close-modal",
  title:d.title,titleId:"record-form-heading",
  description:"Enter the details below. Your existing records remain unchanged until you save.",
  descriptionId:"record-form-description",dialogTag:"form",
  dialogClass:"quick-action-dialog",density:"standard",
  body:modalFields(d.fields.map(fieldHtml).join("")),
  footer:'<p class="form-error" id="form-error" role="alert" aria-live="polite"></p><button type="submit" class="primary-button block">Save record</button>'
 });
 mounted.onRequestClose=()=>mounted.close();
 const form=mounted.dialog;
 const transactionType=form.querySelector('[name="type"]');
 const transactionCategory=form.querySelector('[name="categoryId"]');
 const destinationAccount=form.querySelector('[name="destinationAccountId"]');
 const paymentMethod=form.querySelector('[name="paymentMethod"]');
 if(transactionType&&transactionCategory){
  const updateCategoryOptions=()=>{
   const transfer=transactionType.value==="transfer";
   if(transactionCategory.closest("label"))transactionCategory.closest("label").hidden=transfer;
   if(paymentMethod?.closest("label"))paymentMethod.closest("label").hidden=transfer;
   if(transfer&&paymentMethod){paymentMethod.value="";paymentMethod.dispatchEvent(new Event("change",{bubbles:true}));}
   if(destinationAccount?.closest("label"))destinationAccount.closest("label").hidden=!transfer;
   const choices=transactionType.value==="income"?INCOME_CATEGORIES:EXPENSE_CATEGORIES;
   transactionCategory.innerHTML='<option value="">Seleccionar categoria</option>'+choices.map(([id,label])=>'<option value="'+esc(id)+'">'+esc(label)+'</option>').join("");
   transactionCategory.value="";
   transactionCategory.dispatchEvent(new Event("change",{bubbles:true}));
  };
  transactionType.addEventListener("change",updateCategoryOptions);
  updateCategoryOptions();
 }
 for(const [key,value] of Object.entries(preset??{})){
  const control=form.elements.namedItem(key);
  if(!control||value==null)continue;
  control.value=String(value);
  control.dispatchEvent(new Event("change",{bubbles:true}));
 }
 form.onsubmit=event=>{
  event.preventDefault();
  try{
   const values=Object.fromEntries(new FormData(form).entries());
   const cents=key=>toCents(values[key]??"0");
   let next=state;
   switch(d.kind||kind){
    case "transaction":next=addTransaction(state,{type:values.type,status:values.status,description:values.description,categoryId:values.categoryId||null,paymentMethod:values.paymentMethod||null,amountCents:cents("amount"),date:values.date,accountId:values.accountId,destinationAccountId:values.type==="transfer"?values.destinationAccountId:null});break;
    case "incomeOccurrence":next=addIncomeForecast(state,{sourceId:values.sourceId,expectedDate:values.expectedDate,amountCents:cents("amount")});break;
    case "incomeSource":next=addIncomeSource(state,{name:values.name,kind:values.kind,frequency:values.frequency,expectedAmountCents:cents("expectedAmount"),expectedDay:values.expectedDay?Number(values.expectedDay):null});break;
    case "protection":next=addProtectionPlan(state,{name:values.name,targetCents:cents("target"),reserveAccountId:values.reserveAccountId,monthlyEssentialCents:cents("monthlyEssential")});break;
    case "budget":next=addBudget(state,{name:values.name,categoryId:values.categoryId,limitCents:cents("limit"),month:values.month});break;
    case "commitment":next=addCommitment(state,{name:values.name,amountCents:cents("amount"),dueDate:values.dueDate,categoryId:values.categoryId,accountId:values.accountId});break;
    case "recurrence":next=addRecurrence(state,{name:values.name,type:values.type,amountCents:cents("amount"),accountId:values.accountId,frequency:values.frequency,startDate:values.startDate});break;
    case "shopping":next=addShoppingList(state,{name:values.name,items:values.itemName?[{name:values.itemName,quantity:Number(values.quantity)||1,estimatedUnitCents:cents("unitPrice")}]:[]});break;
    case "account":next={...state,accounts:[...state.accounts,createAccount({name:values.name,type:values.type,openingBalanceCents:cents("balance"),currency:activeCurrency})]};break;
    case "goal":next=addGoal(state,{name:values.name,targetCents:cents("target"),reserveAccountId:values.reserveAccountId,deadline:values.deadline||null});break;
    case "card":next=addCreditCard(state,{name:values.name,issuer:values.issuer,purpose:values.purpose,isPrimary:values.isPrimary==="true",limitCents:cents("limit"),closingDay:Number(values.closingDay),dueDay:Number(values.dueDay),revolvingMonthlyPercent:Number(values.revolvingMonthlyPercent||0),minimumPaymentCents:cents("minimumPayment"),lateFeeCents:cents("lateFee")});break;
    case "asset":next=acquireAsset(state,{name:values.name,kind:values.kind,acquiredAt:values.acquiredAt,acquisitionValueCents:cents("acquisitionValue"),currentValueCents:cents("currentValue"),accountId:values.accountId});break;
    case "project":next=addProject(state,{name:values.name,budgetCents:cents("budget"),startDate:values.startDate,targetDate:values.targetDate||null});break;
   }
   state=next;save();mounted.close();render();
  }catch(error){form.querySelector("#form-error").textContent=error.message;}
 };
}function renderMorePage(){
 const groups=[
  {title:"Bem-estar financeiro",description:"Entenda sua situação e proteja o que importa.",items:[
   ["intelligence","Análises financeiras","Tendências, revisões e decisões financeiras.","◫"],
   ["financial-protection","Proteção financeira","Coberturas, proteções e planejamento de riscos.","◇"]
  ]},
  {title:"Negócios e comércio",description:"Mantenha registros comerciais disponíveis sem sobrecarregar a área bancária pessoal.",items:[
   ["shopping","Compras e abastecimento","Listas de compras, estoque e registros de aquisição.","▤"],
   ["administration","Administração","Integridade dos dados, diagnósticos e registros do sistema.","⚙"]
  ]}
 ];
 const groupMarkup=groups.map(group=>'<section class="moneta-more-group"><header><h2>'+esc(group.title)+'</h2><p>'+esc(group.description)+'</p></header><div class="moneta-more-links">'+group.items.map(item=>'<button type="button" class="moneta-more-link" data-more-module="'+esc(item[0])+'"><span class="moneta-more-icon" aria-hidden="true">'+item[3]+'</span><span><strong>'+esc(item[1])+'</strong><small>'+esc(item[2])+'</small></span><b aria-hidden="true">↗</b></button>').join("")+'</div></section>').join("");
 return '<section class="moneta-more-page"><div class="moneta-more-intro"><p class="bank-eyebrow">YOUR MONETA</p><h2>More tools, settings and support.</h2><p>Your banking destinations stay focused. Preferences, security, learning and supporting tools live here.</p><button type="button" class="moneta-more-intro-action" data-open-settings>⚙ Settings and preferences <span aria-hidden="true">↗</span></button></div>'+groupMarkup+
  '<section class="moneta-more-group"><header><h2>Preferências e suporte</h2><p>Configure o Moneta como preferir.</p></header><div class="moneta-more-links">'+
  '<button type="button" class="moneta-more-link" data-open-settings><span class="moneta-more-icon" aria-hidden="true">⚙</span><span><strong>Configurações e preferências</strong><small>Idioma, moeda, aparência, privacidade e cópias de segurança.</small></span><b aria-hidden="true">↗</b></button>'+
  '<button type="button" class="moneta-more-link" data-open-learning><span class="moneta-more-icon" aria-hidden="true">◇</span><span><strong>Ajuda e aprendizagem</strong><small>Guias e explicações práticas sobre o Moneta.</small></span><b aria-hidden="true">↗</b></button>'+
  '</div></section></section>';
}
function moduleContent(id){
 const asOf=currentLocalISODate();
 const needsIntelligence=["overview","intelligence","financial-protection"].includes(id);
 const intelligence=needsIntelligence?buildFinancialIntelligence(state,{asOf,month,forecastMonths:state.financialWorkspace?.settings?.forecastMonths??6}):null;
 const snapshot=intelligence?.snapshot??null;
 const profileLedger=selectFinancialProfileLedger(state);
 const bal=snapshot?.balances??calculateBalances(profileLedger.accounts,profileLedger.transactions,asOf);
 const total=snapshot?.totalBalanceCents??Object.values(bal).reduce((sum,value)=>sum+value,0);
 if(id==="overview"){
  const displayHomeMoney=cents=>balanceHidden?"••••••":money(cents??0);
  const monthly=snapshot.monthly;
  const visibleAccounts=(profileLedger.accounts??[]).filter(account=>!account.archivedAt);
  const openCommitments=(state.commitments??[])
   .filter(item=>!["paid","cancelled"].includes(item.status)&&isISODate(item.dueDate)&&item.dueDate>=asOf)
   .sort((a,b)=>String(a.dueDate||"9999-12-31").localeCompare(String(b.dueDate||"9999-12-31")));
  const recentTransactions=(profileLedger.transactions??[])
   .filter(item=>item.status==="confirmed")
   .slice().sort((a,b)=>String(b.date||"").localeCompare(String(a.date||"")))
   .slice(0,4);
  const accountKind=type=>({bank:"Bank account",cash:"Cash",savings:"Savings",reserve:"Reserve",other:"Account"})[type]||"Account";
  const accountIcons=type=>({bank:"▤",cash:"◈",savings:"▥",reserve:"⬡",other:"▣"})[type]||"▣";
  const accountRows=visibleAccounts.slice(0,3).map(account=>{
   const amount=bal[account.id]??0;
   return '<article class="bank-account-row">'+
    '<span class="bank-account-symbol" aria-hidden="true">'+accountIcons(account.type)+'</span>'+
    '<span class="bank-account-copy"><strong>'+esc(account.name)+'</strong><small>'+accountKind(account.type)+'</small></span>'+
    '<span class="bank-account-balance">'+displayHomeMoney(amount)+'</span></article>';
  }).join("");
  const activityRows=recentTransactions.map(item=>{
   const category=TRANSACTION_CATEGORIES.find(([key])=>key===item.categoryId)?.[1];
   const label=item.description||category||(item.type==="transfer"?"Account transfer":"Financial entry");
   const date=item.date?new Date(item.date+"T12:00:00").toLocaleDateString(getInterfaceLanguage(),{day:"2-digit",month:"short"}):"Date not recorded";
   const tone=item.type==="income"?"is-income":item.type==="expense"?"is-expense":"is-transfer";
   const prefix=item.type==="income"?"+":item.type==="expense"?"−":"";
   const kind=item.type==="income"?"Money in":item.type==="expense"?"Money out":"Transfer";
   return '<article class="bank-activity-row"><span class="bank-activity-symbol '+tone+'" aria-hidden="true">'+(item.type==="income"?"↙":item.type==="expense"?"↗":"⇄")+'</span>'+
    '<span class="bank-activity-copy"><strong>'+esc(label)+'</strong><small>'+esc(kind)+' · '+esc(date)+'</small></span>'+
    '<strong class="bank-activity-amount '+tone+'">'+prefix+displayHomeMoney(item.amountCents??0)+'</strong></article>';
  }).join("");
  const commitmentRows=openCommitments.slice(0,3).map(item=>{
   const due=item.dueDate?new Date(item.dueDate+"T12:00:00"):null;
   const date=due&&!Number.isNaN(due.getTime())?due.toLocaleDateString(getInterfaceLanguage(),{day:"2-digit",month:"short"}):"Date not set";
   return '<article class="bank-schedule-row"><span class="bank-schedule-date"><strong>'+esc(date)+'</strong></span>'+
    '<span class="bank-schedule-copy"><strong>'+esc(item.name)+'</strong><small>Upcoming payment</small></span>'+
    '<strong class="bank-schedule-amount">'+displayHomeMoney(item.amountCents??0)+'</strong></article>';
  }).join("");
  const activeCards=(state.creditCards??[]).filter(card=>card.active!==false);
  const availableCredit=activeCards.reduce((sum,card)=>sum+cardAvailableLimit(card,state.transactions),0);
  const budgetRows=[...(intelligence.budgets??[]),...(intelligence.envelopes??[])].slice(0,3).map(item=>{
   const limit=item.limitCents??item.allocatedCents??0;
   const used=Math.max(0,Math.min(100,Number(item.utilisationPercent??(limit>0?((item.spentCents??0)/limit)*100:0))));
   return '<article class="bank-budget-row"><div><span><strong>'+esc(item.name||item.categoryId||item.category)+'</strong><small>'+displayHomeMoney(item.spentCents??0)+' of '+displayHomeMoney(limit)+'</small></span><b>'+Math.round(used)+'%</b></div>'+
    '<i aria-hidden="true"><b style="width:'+used+'%"></b></i></article>';
  }).join("");
  const hasBudget=(state.budgets??[]).length>0||(state.financialWorkspace?.envelopes??[]).length>0;
  const activeGoals=(state.goals??[]).filter(goal=>!["completed","archived"].includes(goal.status));
  const reserveAccounts=visibleAccounts.filter(account=>["reserve","savings"].includes(account.type));
  const goalRows=activeGoals.slice(0,2).map(goal=>{
   const progress=goalProgress(goal,profileLedger.transactions??[]);
   const percent=Math.round(progress.ratio*100);
   return '<article class="bank-goal-row"><div><span><strong>'+esc(goal.name)+'</strong><small>'+displayHomeMoney(progress.contributedCents)+' of '+displayHomeMoney(goal.targetCents)+'</small></span><b>'+percent+'%</b></div><i aria-hidden="true"><b style="width:'+percent+'%"></b></i></article>';
  }).join("");
  const reserveRows=reserveAccounts.slice(0,2).map(account=>
   '<article class="bank-reserve-row"><span><strong>'+esc(account.name)+'</strong><small>'+(account.type==="savings"?"Conta poupança":"Conta de reserva")+'</small></span><b>'+displayHomeMoney(bal[account.id]??0)+'</b></article>'
  ).join("");
  const goalsAndReserves=activeGoals.length||reserveAccounts.length
   ? '<section class="bank-overview-group bank-goals-reserves"><header class="bank-section-heading"><div><p class="bank-eyebrow">DINHEIRO DE LONGO PRAZO</p><h2>Metas e reservas</h2></div><button type="button" data-overview-module="goals-projects">Ver planejamento <span aria-hidden="true">↗</span></button></header>'+goalRows+reserveRows+'</section>'
   : "";
  const actions=[
   ...(visibleAccounts.length>1?['<button type="button" class="bank-primary-action tone-blue" data-overview-module="cashflow"><span class="bank-action-icon">↗</span><strong>Transfer</strong><small>Move money between accounts</small></button>']:[]),
   '<button type="button" class="bank-primary-action tone-green" data-overview-module="income-work"><span class="bank-action-icon">＋</span><strong>Income</strong><small>Sources and forecasts</small></button>',
   '<button type="button" class="bank-primary-action tone-violet" data-overview-module="commitments"><span class="bank-action-icon">▤</span><strong>Payments</strong><small>Bills and recurring costs</small></button>',
   '<button type="button" class="bank-primary-action tone-orange" data-overview-module="goals-projects"><span class="bank-action-icon">✳</span><strong>Savings</strong><small>Goals and reserves</small></button>',
   '<button type="button" class="bank-primary-action tone-neutral" data-overview-module="credit-assets"><span class="bank-action-icon">▣</span><strong>Cards</strong><small>Statements and instalments</small></button>',
   '<button type="button" class="bank-primary-action tone-blue" data-overview-module="intelligence"><span class="bank-action-icon">⌁</span><strong>Insights</strong><small>Trends and forecasts</small></button>',
   '<button type="button" class="bank-primary-action tone-green" data-overview-module="cashflow"><span class="bank-action-icon">↙</span><strong>Activity</strong><small>Transfers and transactions</small></button>'
  ].join("");
  const recentWindowStart=new Date();
  recentWindowStart.setDate(recentWindowStart.getDate()-90);
  const recentWindowKey=currentLocalISODate(recentWindowStart);
  const recentConfirmed=(profileLedger.transactions??[]).filter(item=>
   item.status==="confirmed"&&item.type!=="transfer"&&isISODate(item.date)&&item.date>=recentWindowKey&&item.date<=asOf
  );
  const confirmedExpenses=recentConfirmed.filter(item=>item.type==="expense");
  const confirmedTransactions=recentConfirmed;
  const usage=readModuleUsage();
  const recentModules=readStoredArray(MODULE_RECENT_KEY);
  const recentlyVisited=(id,days=30)=>recentModules.some(item=>{
   if(!item||item.id!==id)return false;
   const visitedAt=Date.parse(item.visitedAt);
   const elapsed=Date.now()-visitedAt;
   return Number.isFinite(visitedAt)&&elapsed>=0&&elapsed<=days*86400000;
  });
  const dismissed=readStoredArray(HOME_RECOMMENDATIONS_DISMISSED_KEY);
  const recommendationCandidates=[
   {
    id:"budget-from-activity",
    eligible:confirmedExpenses.length>=3&&Number(usage.cashflow??0)>=2&&recentlyVisited("cashflow")&&!hasBudget&&Number(usage.budget??0)===0,
    title:"Turn your activity into a spending plan",
    body:"You have been keeping track of expenses. A budget can help you organise categories and see what remains available.",
    action:"budget",actionType:"module",label:"Explore budgets"
   },
   {
    id:"first-savings-goal",
    eligible:visibleAccounts.length>0&&confirmedTransactions.length>=3&&(recentlyVisited("cashflow")||recentlyVisited("vault"))&&(Number(usage.cashflow??0)>=2||Number(usage.vault??0)>=1)&&!(state.goals??[]).length&&Number(usage["goals-projects"]??0)===0,
    title:"Give your next goal a clear target",
    body:"Set a savings target and deadline, then track contributions against the account you choose.",
    action:"goals-projects",actionType:"module",label:"Explore savings goals"
   },
   {
    id:"organise-recurring-payments",
    eligible:openCommitments.length>=2&&recentlyVisited("commitments")&&Number(usage.commitments??0)>=1&&!(state.recurrenceRules??[]).length&&Number(usage.routines??0)===0,
    title:"Bring recurring payments into one place",
    body:"You have several open commitments. Review recurring payments to organise the ones that repeat.",
    action:"routines",actionType:"module",label:"Explore recurring payments"
   }
  ];
  const recommendation=recommendationCandidates.find(item=>item.eligible&&!dismissed.includes(item.id));
  const recommendationMarkup=recommendation
   ? '<section class="bank-recommendation" aria-labelledby="bank-recommendation-title" data-recommendation-id="'+esc(recommendation.id)+'">'+
      '<div class="bank-recommendation-art" aria-hidden="true"><span>✳</span><i></i><b></b></div>'+
      '<div class="bank-recommendation-copy"><p class="bank-eyebrow">A SUGESTÃO DO MONETA</p><h2 id="bank-recommendation-title">'+esc(recommendation.title)+'</h2><p>'+esc(recommendation.body)+'</p>'+
      '<button type="button" class="bank-recommendation-action" '+(recommendation.actionType==="add"?'data-recommendation-add="'+esc(recommendation.action)+'"':'data-recommendation-module="'+esc(recommendation.action)+'"')+'>'+esc(recommendation.label)+' <span aria-hidden="true">↗</span></button></div>'+
      '<button type="button" class="bank-recommendation-dismiss" data-recommendation-dismiss="'+esc(recommendation.id)+'" aria-label="Dispensar recomendação">×</button></section>'
   : "";
  const accountEmpty=visibleAccounts.length===0;
  const activityEmpty=recentTransactions.length===0;
  const commitmentsEmpty=openCommitments.length===0;
  const cardSummary=activeCards.length
   ? '<section class="bank-overview-group bank-compact-summary"><header class="bank-section-heading"><div><p class="bank-eyebrow">CREDIT</p><h2>Cards & credit</h2></div></header><div class="bank-inline-summary"><strong>'+activeCards.length+'</strong><span>active cards</span><b>'+displayHomeMoney(availableCredit)+'</b><small>available credit</small></div></section>'
   : "";
  const hour=new Date().getHours();
  const greeting=hour<12?"Good morning":hour<18?"Good afternoon":"Good evening";
  return '<section class="bank-overview">'+
   '<section class="bank-home-welcome"><div><p class="bank-eyebrow">YOUR PERSONAL BANK</p><h1>'+greeting+',</h1><p>Everything you need to manage your money, in one place.</p></div><span class="bank-home-monogram" aria-hidden="true">M</span></section>'+
   '<section class="bank-balance-card"><div class="bank-balance-top"><div><p class="bank-eyebrow">SALDO TOTAL CONFIRMADO</p><span class="bank-account-context">'+visibleAccounts.length+' '+(getInterfaceLanguage()==="pt-BR"?(visibleAccounts.length===1?"conta":"contas"):(visibleAccounts.length===1?"account":"accounts"))+' · '+esc(asOf)+'</span></div>'+
    '<button type="button" class="bank-balance-visibility" data-toggle-balance aria-label="'+(balanceHidden?"Show balance":"Hide balance")+'" aria-pressed="'+(balanceHidden?"true":"false")+'"><span aria-hidden="true">'+(balanceHidden?"◉":"◎")+'</span></button></div>'+
    '<strong class="bank-total-balance">'+displayHomeMoney(total)+'</strong>'+
    '<div class="bank-balance-bottom"><span><i aria-hidden="true"></i> Saldos confirmados das suas contas activas</span><button type="button" data-module="credit-assets">Ver contas <span aria-hidden="true">↗</span></button></div></section>'+
   '<section class="bank-quick-access" aria-labelledby="bank-quick-access-title"><header class="bank-section-heading"><div><p class="bank-eyebrow">EVERYDAY BANKING</p><h2 id="bank-quick-access-title">Your shortcuts</h2></div></header><div class="bank-primary-actions">'+actions+'</div></section>'+
   '<section class="moneta-promo-strip" aria-label="Featured tools">'+
    '<button type="button" class="moneta-promo-card moneta-promo-transfer" data-overview-module="cashflow"><span class="moneta-promo-art">↗</span><span><small>MOVE MONEY</small><strong>Send money with a clearer view.</strong><em>Make a transfer →</em></span></button>'+
    '<button type="button" class="moneta-promo-card moneta-promo-savings" data-overview-module="goals-projects"><span class="moneta-promo-art">✳</span><span><small>BUILD YOUR RESERVE</small><strong>Give your next goal a place to grow.</strong><em>Explore savings →</em></span></button>'+
   '</section>'+
   '<section class="bank-overview-columns">'+
    '<div class="bank-overview-column"><section class="bank-overview-group"><header class="bank-section-heading"><div><p class="bank-eyebrow">YOUR MONEY</p><h2>Accounts</h2></div><button type="button" data-overview-module="vault">View all <span aria-hidden="true">↗</span></button></header>'+
     (accountEmpty?'<div class="bank-empty-state bank-empty-compact"><strong>No accounts yet</strong><p>Add an account to organise your confirmed balances.</p></div>':accountRows)+
    '</section><section class="bank-overview-group"><header class="bank-section-heading"><div><p class="bank-eyebrow">COMING UP</p><h2>Upcoming payments</h2></div><button type="button" data-overview-module="commitments">View all <span aria-hidden="true">↗</span></button></header>'+
     (commitmentsEmpty?'<div class="bank-empty-state bank-empty-compact"><strong>No upcoming payments</strong><p>Commitments you add will appear here.</p></div>':commitmentRows)+
    '</section>'+cardSummary+'</div>'+
    '<div class="bank-overview-column"><section class="bank-overview-group"><header class="bank-section-heading"><div><p class="bank-eyebrow">LATEST CONFIRMED ENTRIES</p><h2>Recent activity</h2></div><button type="button" data-hub-destination="cashflow" data-hub-tab-target="statement">Statement <span aria-hidden="true">↗</span></button></header>'+
     (activityEmpty?'<div class="bank-empty-state bank-empty-compact"><strong>No activity yet</strong><p>Confirmed transactions will appear here.</p></div>':activityRows)+
    '</section>'+
    (hasBudget?'<section class="bank-overview-group bank-budget-group"><header class="bank-section-heading"><div><p class="bank-eyebrow">SPENDING PLAN</p><h2>Budget progress</h2></div></header>'+budgetRows+'</section>':"")+
    '</div></section>'+goalsAndReserves+recommendationMarkup+'</section>';
 }
  if(id==="budget"){
  const transactions=profileLedger.transactions??[];
  const budgets=(state.budgets??[]).filter(item=>!item.archivedAt);
  const commitments=(state.commitments??[]).filter(item=>!["paid","cancelled"].includes(item.status)).sort((a,b)=>String(a.dueDate||"9999-12-31").localeCompare(String(b.dueDate||"9999-12-31")));
  const recurring=(state.recurrenceRules??[]).filter(item=>item.active!==false);
  const goals=(state.goals??[]).filter(item=>!["completed","archived"].includes(item.status));
  const income=(state.incomeOccurrences??[]).filter(item=>!["received","cancelled"].includes(item.status)).sort((a,b)=>String(a.expectedDate||"9999-12-31").localeCompare(String(b.expectedDate||"9999-12-31")));
  const dueTotal=commitments.reduce((sum,item)=>sum+(item.amountCents??0),0);
  const forecastTotal=income.reduce((sum,item)=>sum+(item.amountCents??0),0);
  const budgetRows=budgets.slice(0,showAllBudgets?budgets.length:3).map(item=>{
   const spent=transactions.filter(tx=>tx.status==="confirmed"&&tx.type==="expense"&&tx.date?.startsWith(item.month||month)&&tx.categoryId===item.categoryId).reduce((sum,tx)=>sum+(tx.amountCents??0),0);
   const limit=item.limitCents??0;
   const percent=limit>0?Math.min(100,Math.round(spent/limit*100)):0;
   return '<article class="planning-budget-row"><div><span><strong>'+esc(item.name||item.categoryId||"Budget")+'</strong><small>'+money(spent)+' of '+money(limit)+'</small></span><b>'+percent+'%</b></div><i><b style="width:'+percent+'%"></b></i></article>';
  }).join("");
  const paymentRows=commitments.slice(0,3).map(item=>{
   const date=isISODate(item.dueDate)?new Date(item.dueDate+"T12:00:00").toLocaleDateString(getInterfaceLanguage(),{day:"2-digit",month:"short"}):"Date not set";
   return '<article class="planning-list-row"><span class="planning-date-mark">'+esc(date)+'</span><span><strong>'+esc(item.name)+'</strong><small>'+esc(item.status||"Upcoming payment")+'</small></span><b>'+money(item.amountCents??0)+'</b></article>';
  }).join("");
  const goalRows=goals.slice(0,2).map(goal=>{
   const progress=goalProgress(goal,transactions);
   const pct=Math.round(progress.ratio*100);
   return '<article class="planning-goal-row"><div><span><strong>'+esc(goal.name)+'</strong><small>'+money(progress.contributedCents)+' saved of '+money(goal.targetCents)+'</small></span><b>'+pct+'%</b></div><i><b style="width:'+pct+'%"></b></i></article>';
  }).join("");
  const dueLabel=commitments.length?money(dueTotal):"—";
  const nextPayment=commitments[0];
  const nextDate=nextPayment&&isISODate(nextPayment.dueDate)?new Date(nextPayment.dueDate+"T12:00:00").toLocaleDateString(getInterfaceLanguage(),{day:"numeric",month:"short"}):"No date set";
  return '<section class="moneta-planning-hub">'+
   '<header class="moneta-planning-cover"><div class="moneta-cover-copy"><p class="bank-eyebrow">PLANNING / FINANCIAL CONTROL</p><h2>Make a plan. Stay in control.</h2><p>Budgets, upcoming payments, recurring expenses and savings goals, without the clutter.</p><div class="moneta-cover-actions"><button type="button" data-add="budget">＋ Create budget</button><button type="button" data-module="calendar">Open calendar ↗</button></div></div></header>'+
   '<nav class="moneta-hub-tabs" aria-label="Planning views"><button type="button" data-hub-tab="overview" class="'+(hubTab==="overview"?"is-active":"")+'">Overview</button><button type="button" data-hub-tab="records" class="'+(hubTab==="records"?"is-active":"")+'">All records</button></nav>'+
   '<div class="planning-kpi-row"><article><span>ACTIVE BUDGETS</span><strong>'+budgets.length+'</strong><small>Spending limits</small></article><article><span>UPCOMING PAYMENTS</span><strong>'+dueLabel+'</strong><small>'+commitments.length+' open commitments</small></article><article><span>SAVINGS GOALS</span><strong>'+goals.length+'</strong><small>Active targets</small></article><article><span>EXPECTED INCOME</span><strong>'+money(forecastTotal)+'</strong><small>Forecast only, not balance</small></article></div>'+
   '<div class="planning-dashboard-grid"><section class="planning-dashboard-panel planning-budget-panel"><header><div><p class="bank-eyebrow">SPENDING PLAN</p><h3>Budget progress</h3><p>Keep monthly spending within clear limits.</p></div><button type="button" data-add="budget">＋ Add</button></header>'+
    (budgetRows||'<div class="planning-empty"><strong>No budgets yet</strong><span>Create a limit for any spending category.</span><button type="button" data-add="budget">Create a budget ↗</button></div>')+
    (budgets.length>3?'<button type="button" class="planning-text-link" data-expand-budgets>'+(showAllBudgets?'Show fewer budgets ↑':'Show all '+budgets.length+' budgets ↓')+'</button>':"")+'</section>'+
   '<section class="planning-dashboard-panel planning-payments-panel"><header><div><p class="bank-eyebrow">COMING UP</p><h3>Next payments</h3><p>'+(nextPayment?esc(nextPayment.name)+" · "+esc(nextDate):"Your upcoming commitments")+'</p></div><button type="button" data-add="commitments">＋ Add</button></header>'+
    (paymentRows||'<div class="planning-empty"><strong>Nothing due is recorded</strong><span>Registered commitments will appear here.</span><button type="button" data-add="commitments">Add a payment ↗</button></div>')+
    '<button type="button" class="planning-text-link" data-module="commitments">View payment schedule ↗</button></section>'+
   '<section class="planning-dashboard-panel planning-goals-panel"><header><div><p class="bank-eyebrow">LONG-TERM MONEY</p><h3>Savings goals</h3><p>Give important plans a measurable destination.</p></div><button type="button" data-add="goals-projects">＋ Add</button></header>'+
    (goalRows||'<div class="planning-empty"><strong>No active goals</strong><span>Set a target and follow each contribution.</span><button type="button" data-add="goals-projects">Create a goal ↗</button></div>')+
    '<button type="button" class="planning-text-link" data-module="goals-projects">Explore goals and projects ↗</button></section>'+
   '<section class="planning-dashboard-panel planning-routines-panel"><header><div><p class="bank-eyebrow">RECURRING ACTIVITY</p><h3>Regular payments</h3><p>Bring predictable movements into one place.</p></div><button type="button" data-add="routines">＋ Add</button></header>'+
    (recurring.slice(0,3).map(item=>'<article class="planning-list-row"><span class="planning-recurring-mark">↻</span><span><strong>'+esc(item.name)+'</strong><small>'+(item.type==="income"?"Recurring income":"Recurring expense")+' · '+esc(item.frequency)+'</small></span><b>'+money(item.amountCents??0)+'</b></article>').join("")||'<div class="planning-empty"><strong>No recurring rules</strong><span>Add regular income or expenses to simplify forecasting.</span><button type="button" data-add="routines">Add recurring item ↗</button></div>')+
    '<button type="button" class="planning-text-link" data-module="routines">Manage recurring activity ↗</button></section></div>'+
   '<div class="planning-story-row"><button type="button" class="planning-story planning-story-goals" data-module="goals-projects"><span><small>BUILD SOMETHING THAT LASTS</small><strong>Turn a distant goal into a practical plan.</strong><em>Explore savings goals ↗</em></span></button><button type="button" class="planning-story planning-story-insights" data-module="intelligence"><span><small>SEE THE BIGGER PICTURE</small><strong>Understand where your money is heading.</strong><em>Review financial insights ↗</em></span></button></div>'+
   '<nav class="planning-tool-rail" aria-label="More planning tools"><button type="button" data-module="occasional-income"><span>↗</span><b>Income forecasts</b></button><button type="button" data-module="income-work"><span>◉</span><b>Income sources</b></button><button type="button" data-module="financial-protection"><span>◇</span><b>Protection</b></button><button type="button" data-module="shopping"><span>▤</span><b>Purchases & stock</b></button><button type="button" data-module="administration"><span>⚙</span><b>Records & backups</b></button><button type="button" data-hub-destination="vault" data-hub-tab-target="assets"><span>◇</span><b>Assets & property</b></button></nav>'+
  '</section>';
 }
return "";
}

function metric(label,value,note){return '<article class="metric-card moneta-metric"><span>'+label+'</span><strong>'+value+'</strong><small>'+note+'</small></article>';}

function openQuickAction(kind,id){
 const accounts=state.accounts.filter(account=>account.type!=="credit");
 const goal=(kind==="goal"||kind==="goal-withdraw")?state.goals.find(item=>item.id===id):null;
  const subscription=kind==="subscription-payment"?(state.financialWorkspace?.subscriptions??[]).find(item=>item.id===id):null;
  if(kind==="subscription-payment"&&(!subscription||subscription.status!=="active"))throw new Error("Assinatura activa não encontrada.");
 if((kind==="goal"||kind==="goal-withdraw")&&!goal)throw new Error("Meta não encontrada.");
 const accountChoices=kind==="goal-withdraw"?accounts.filter(account=>account.id!==goal.reserveAccountId):accounts;
 const options=accountChoices.map(account=>'<option value="'+esc(account.id)+'">'+esc(account.name)+'</option>').join("");
 let fields='<label>Data<input name="date" type="date" value="'+currentLocalISODate()+'" required></label>';
 if(["commitment","income","shopping","goal","card-payment","subscription-payment"].includes(kind))fields='<label>Conta<select name="accountId" required>'+options+'</select></label>'+fields;
 if(kind==="goal-withdraw")fields='<label>Conta de destino<select name="accountId" required>'+options+'</select></label>'+fields;
 if(kind==="card-payment"){
  const card=state.creditCards.find(item=>item.id===id);
  const statements=card?getCardCycleStatements(card,state.transactions):[];
  fields+='<label>Factura a liquidar<select name="statementCycleId"><option value="">Mais antiga primeiro (FIFO)</option>'+statements.filter(item=>item.remainingCents>0).map(item=>'<option value="'+esc(item.id)+'">Fecho '+esc(item.closingDate)+' · em aberto '+money(item.remainingCents)+'</option>').join("")+'</select></label>';
 }
 if(["goal","goal-withdraw","card-payment"].includes(kind))fields+='<label>Valor (R$)<input name="amount" inputmode="decimal" required></label>';
 if(kind==="subscription-payment")fields+='<label>Valor (R$)<input name="amount" inputmode="decimal" value="'+((Number(subscription.amountCents)||0)/100).toFixed(2)+'" required></label>';
 if(kind==="card-purchase")fields+='<label>Valor (R$)<input name="amount" inputmode="decimal" required></label><label>Descrição<input name="description" required></label>';
 const title=kind==="goal-withdraw"?"Resgatar da meta":kind==="subscription-payment"?"Registar pagamento da assinatura":"Confirmar operação";
 const mounted=mountModalShell({
  backdropId:"quick-modal",dialogId:"quick-form",closeId:"quick-close",
  title,titleId:"quick-heading",dialogTag:"form",dialogClass:"quick-action-dialog",
  density:modalDensity((fields.match(/<label\b/g)||[]).length),
  body:modalFields(fields),
  footer:'<p class="form-error" id="quick-error" role="alert" aria-live="assertive" tabindex="-1"></p><button type="submit" class="primary-button block">Confirmar</button>'
 });
 const form=mounted.dialog;
 form.onsubmit=event=>{
  event.preventDefault();
  try{
   const values=Object.fromEntries(new FormData(form).entries());
   if(kind==="commitment")state=payCommitment(state,id,{accountId:values.accountId,date:values.date});
   if(kind==="income")state=confirmIncomeOccurrence(state,id,{accountId:values.accountId,date:values.date});
   if(kind==="recurrence")state=generateRecurringTransaction(state,id,values.date);
   if(kind==="shopping"){const pair=id.split("|");state=purchaseShoppingItem(state,pair[0],pair[1],{accountId:values.accountId,date:values.date});}
   if(kind==="goal")state=contributeToGoal(state,id,{fromAccountId:values.accountId,amountCents:toCents(values.amount),date:values.date});
   if(kind==="goal-withdraw")state=withdrawFromGoal(state,id,{toAccountId:values.accountId,amountCents:toCents(values.amount),date:values.date});
   if(kind==="card-payment")state=payCreditCard(state,id,{fromAccountId:values.accountId,amountCents:toCents(values.amount),date:values.date,statementCycleId:values.statementCycleId||null});
    if(kind==="subscription-payment")state=recordSubscriptionPayment(state,id,{accountId:values.accountId,amountCents:toCents(values.amount),date:values.date});
   if(kind==="card-purchase")state=purchaseOnCreditCard(state,id,{amountCents:toCents(values.amount),date:values.date,description:values.description});
   mounted.close();save();render();
  }catch(error){form.querySelector("#quick-error").textContent=error.message;form.querySelector("#quick-error").focus({preventScroll:true});}
 };
}function createViewportPopover(anchor,popup,controls=[],options={}){
 const marker=document.createComment("spantial-popover-anchor");
 const originalParent=popup.parentNode;
 if(!originalParent)throw new Error("O controlo flutuante precisa de um elemento de origem.");
 originalParent.insertBefore(marker,popup);
 const expandedTargets=[anchor,...controls].filter(Boolean);
 const gap=Number.isFinite(options.gap)?options.gap:7;
 let opened=false,disposed=false,cleanupListeners=()=>{},anchorObserver=null;
 const setExpanded=value=>expandedTargets.forEach(element=>element?.setAttribute?.("aria-expanded",String(value)));
 const clearPosition=()=>{
  ["position","left","top","right","bottom","width","max-width","max-height","overflow-x","overflow-y","overscroll-behavior","z-index","margin","transform","box-sizing"].forEach(name=>popup.style.removeProperty(name));
  popup.removeAttribute("data-viewport-popover");
 };
 const reposition=()=>{
  if(!opened||!anchor.isConnected||!popup.isConnected)return;
  const rect=anchor.getBoundingClientRect(),visual=window.visualViewport;
  const viewportLeft=visual?.offsetLeft??0,viewportTop=visual?.offsetTop??0;
  const viewportWidth=visual?.width||document.documentElement.clientWidth||window.innerWidth;
  const viewportHeight=visual?.height||window.innerHeight,margin=8;
  const availableWidth=Math.max(120,viewportWidth-margin*2);
  const requestedWidth=options.matchAnchor===false?Math.max(rect.width,Number(options.minWidth)||248):rect.width;
  const width=Math.min(requestedWidth,Number(options.maxWidth)||420,availableWidth);
  const maxHeight=Math.max(112,Math.min(Number(options.maxHeight)||380,viewportHeight-margin*2));
  Object.assign(popup.style,{
   position:"fixed",boxSizing:"border-box",width:width+"px",maxWidth:availableWidth+"px",
   maxHeight:maxHeight+"px",overflowX:"hidden",overflowY:"auto",overscrollBehavior:"contain",
   zIndex:"2200",margin:"0",transform:"none",left:"0px",top:"0px"
  });
  const popupHeight=Math.min(Math.max(popup.scrollHeight,80),maxHeight);
  const below=viewportTop+viewportHeight-rect.bottom-margin,above=rect.top-viewportTop-margin;
  const placeAbove=below<Math.min(popupHeight,150)&&above>below;
  let top=placeAbove?rect.top-popupHeight-gap:rect.bottom+gap;
  top=Math.max(viewportTop+margin,Math.min(top,viewportTop+viewportHeight-popupHeight-margin));
  const left=Math.max(viewportLeft+margin,Math.min(rect.left,viewportLeft+viewportWidth-width-margin));
  popup.style.left=left+"px";popup.style.top=top+"px";
 };
 const stopTracking=()=>{
  cleanupListeners();cleanupListeners=()=>{};
  anchorObserver?.disconnect();anchorObserver=null;
 };
 const close=()=>{
  if(!opened)return;
  opened=false;stopTracking();popup.hidden=true;setExpanded(false);clearPosition();
  if(marker.parentNode)marker.parentNode.insertBefore(popup,marker);
  else popup.remove();
 };
 const dispose=()=>{
  if(disposed)return;
  disposed=true;opened=false;stopTracking();popup.remove();marker.remove();
 };
 const open=()=>{
  if(disposed||!anchor.isConnected)return;
  if(opened){reposition();return;}
  opened=true;document.body.append(popup);popup.hidden=false;
  popup.dataset.viewportPopover="true";setExpanded(true);
  const outside=event=>{if(!anchor.contains(event.target)&&!popup.contains(event.target))close();};
  const update=()=>reposition();
  document.addEventListener("pointerdown",outside,true);
  document.addEventListener("scroll",update,true);
  window.addEventListener("resize",update,{passive:true});
  window.visualViewport?.addEventListener("resize",update,{passive:true});
  window.visualViewport?.addEventListener("scroll",update,{passive:true});
  cleanupListeners=()=>{
   document.removeEventListener("pointerdown",outside,true);
   document.removeEventListener("scroll",update,true);
   window.removeEventListener("resize",update);
   window.visualViewport?.removeEventListener("resize",update);
   window.visualViewport?.removeEventListener("scroll",update);
  };
  anchorObserver=new MutationObserver(()=>{if(!anchor.isConnected)dispose();else reposition();});
  anchorObserver.observe(document.body,{childList:true,subtree:true});
  requestAnimationFrame(reposition);
 };
 return Object.freeze({open,close,toggle:()=>opened?close():open,reposition,get isOpen(){return opened;}});
}

function enhanceDateInputs(root=document){
 root.querySelectorAll('input[type="date"]:not([data-calendar-ready])').forEach(input=>{
  input.dataset.calendarReady="true";
  const wrapper=document.createElement("div");
  wrapper.className="custom-date-field";
  input.parentNode.insertBefore(wrapper,input);
  wrapper.append(input);

  const wasRequired=input.required;
  const display=document.createElement("button");
  display.type="button";
  display.className="custom-date-display";
  display.id=input.id?input.id+"-display":"custom-date-display-"+Math.random().toString(36).slice(2);
  display.setAttribute("aria-label","Choose a date");
  display.setAttribute("aria-haspopup","dialog");
  if(wasRequired)display.setAttribute("aria-required","true");

  const dateLabel=input.id?document.querySelector('label[for="'+CSS.escape(input.id)+'"]'):input.closest("label");
  if(dateLabel){
   if(!dateLabel.id)dateLabel.id=display.id+"-label";
   dateLabel.htmlFor=display.id;
   display.setAttribute("aria-labelledby",dateLabel.id);
  }

  const popup=document.createElement("div");
  popup.className="custom-calendar";
  popup.hidden=true;
  const error=document.createElement("span");
  error.className="custom-date-error";
  error.setAttribute("role","alert");
  error.textContent="Choose a date to continue.";
  error.hidden=true;

  input.type="hidden";
  input.required=false;
  input.tabIndex=-1;
  input.setAttribute("aria-hidden","true");
  wrapper.append(display,popup,error);

  let attempted=false;
  const sync=()=>{
   display.textContent=input.value?new Date(input.value+"T12:00:00").toLocaleDateString(getInterfaceLanguage()):"Select a date";
   const invalid=attempted&&wasRequired&&!input.value;
   wrapper.classList.toggle("is-invalid",invalid);
   display.setAttribute("aria-invalid",String(invalid));
   error.hidden=!invalid;
  };
  sync();

  const popover=createViewportPopover(display,popup,[display],{matchAnchor:false,minWidth:270,maxWidth:340,maxHeight:400});
  let shown=new Date(input.value?input.value+"T12:00:00":Date.now());
  shown.setDate(1);
  const paint=()=>{
   const year=shown.getFullYear(),month=shown.getMonth();
   const first=new Date(year,month,1),offset=(first.getDay()+6)%7,days=new Date(year,month+1,0).getDate();
   const today=new Date(),selected=input.value;
   const cells=Array.from({length:offset},()=>'<span class="calendar-blank"></span>');
   for(let day=1;day<=days;day++){
    const key=year+"-"+String(month+1).padStart(2,"0")+"-"+String(day).padStart(2,"0");
    const cls=[key===selected?"is-selected":"",year===today.getFullYear()&&month===today.getMonth()&&day===today.getDate()?"is-today":""].filter(Boolean).join(" ");
    cells.push('<button type="button" class="calendar-day '+cls+'" data-date="'+key+'">'+day+"</button>");
   }
   popup.innerHTML='<div class="calendar-head"><button type="button" data-calendar-step="-1" aria-label="Previous month">‹</button><strong>'+shown.toLocaleDateString(getInterfaceLanguage(),{month:"long",year:"numeric"})+'</strong><button type="button" data-calendar-step="1" aria-label="Next month">›</button></div><div class="calendar-weekdays"><span>MON</span><span>TUE</span><span>WED</span><span>THU</span><span>FRI</span><span>SAT</span><span>SUN</span></div><div class="calendar-days">'+cells.join("")+'</div><div class="calendar-foot"><button type="button" data-calendar-today>Today</button><button type="button" data-calendar-clear>Clear</button></div>';
  };
  const open=()=>{shown=new Date(input.value?input.value+"T12:00:00":Date.now());shown.setDate(1);paint();popover.open();};
  display.addEventListener("click",()=>popover.isOpen?popover.close():open());
  display.addEventListener("keydown",event=>{if(event.key==="Escape"&&popover.isOpen){event.preventDefault();event.stopPropagation();popover.close();display.focus({preventScroll:true});}});
  popup.addEventListener("keydown",event=>{
   if(event.key==="Escape"){event.preventDefault();event.stopPropagation();popover.close();display.focus({preventScroll:true});}
  });
  popup.addEventListener("click",event=>{
   const step=event.target.closest("[data-calendar-step]");
   if(step){shown.setMonth(shown.getMonth()+Number(step.dataset.calendarStep));paint();return;}
   const day=event.target.closest("[data-date]");
   if(day){
    input.value=day.dataset.date;attempted=false;sync();
    input.dispatchEvent(new Event("input",{bubbles:true}));
    input.dispatchEvent(new Event("change",{bubbles:true}));
    popover.close();display.focus({preventScroll:true});return;
   }
   if(event.target.closest("[data-calendar-today]")){
    const d=new Date();input.value=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");
    attempted=false;sync();input.dispatchEvent(new Event("change",{bubbles:true}));
    popover.close();display.focus({preventScroll:true});return;
   }
   if(event.target.closest("[data-calendar-clear]")){
    input.value="";sync();input.dispatchEvent(new Event("change",{bubbles:true}));
    popover.close();display.focus({preventScroll:true});
   }
  });
  input.addEventListener("change",sync);
  const form=input.closest("form");
  if(form&&wasRequired)form.addEventListener("submit",event=>{
   attempted=true;sync();
   if(!input.value){event.preventDefault();event.stopImmediatePropagation();display.focus({preventScroll:true});}
  },true);
 });
}


function enhanceSelectInputs(root=document){
 root.querySelectorAll('select:not([data-select-ready])').forEach(select=>{
  select.dataset.selectReady="true";
  const wrapper=document.createElement("div");wrapper.className="custom-select-field";
  select.parentNode.insertBefore(wrapper,select);wrapper.append(select);
  const trigger=document.createElement("button");trigger.type="button";trigger.className="custom-select-trigger";trigger.setAttribute("aria-haspopup","listbox");trigger.setAttribute("aria-expanded","false");
  const popup=document.createElement("div");popup.className="custom-select-menu";popup.setAttribute("role","listbox");popup.hidden=true;
  if(select.id)trigger.setAttribute("aria-controls",select.id+"-options");
  popup.id=(select.id||("select-"+Math.random().toString(36).slice(2)))+"-options";
  const sync=()=>{const option=select.selectedOptions[0];trigger.innerHTML='<span>'+((option?.textContent||"Seleccionar").trim())+'</span><span class="custom-select-chevron" aria-hidden="true">⌄</span>';popup.querySelectorAll("[role=option]").forEach(item=>{const active=item.dataset.value===select.value;item.classList.toggle("is-selected",active);item.setAttribute("aria-selected",String(active));});};
  const wasRequired=select.required;select.required=false;select.classList.add("native-select-source");
  select.tabIndex=-1;select.setAttribute("aria-hidden","true");select.hidden=true;
  const fieldLabel=select.id
   ? document.querySelector('label[for="'+CSS.escape(select.id)+'"]')
   : select.closest("label");
  if(fieldLabel){
   if(!fieldLabel.id)fieldLabel.id=(select.id||"field-select")+"-label";
   fieldLabel.removeAttribute("for");
   trigger.setAttribute("aria-labelledby",fieldLabel.id);
  }else{
   trigger.setAttribute("aria-label",select.getAttribute("aria-label")||select.name||"Seleccionar opção");
  }
  if(select.id)trigger.id=select.id+"-trigger";
  const error=document.createElement("span");error.className="custom-select-error";error.textContent="Seleccione uma opção.";
  wrapper.append(trigger,popup,error);
  const popover=createViewportPopover(trigger,popup,[trigger],{matchAnchor:true,maxWidth:420,maxHeight:360});
  const paint=()=>{popup.innerHTML=[...select.options].map((option,index)=>'<button type="button" role="option" aria-selected="'+(option.selected?"true":"false")+'" class="custom-select-option '+(option.selected?"is-selected":"")+'" data-value="'+esc(option.value)+'" '+(option.disabled?"disabled":"")+'><span>'+esc(option.textContent.trim())+'</span>'+(option.selected?'<span class="custom-option-check" aria-hidden="true">✓</span>':"")+'</button>').join("");};
  const open=()=>{paint();popover.open();};
  const close=()=>popover.close();
  trigger.addEventListener("click",()=>{if(popover.isOpen){close();return;}open();});
  popup.addEventListener("click",event=>{const option=event.target.closest("[data-value]");if(!option)return;select.value=option.dataset.value;wrapper.classList.remove("is-invalid");select.dispatchEvent(new Event("input",{bubbles:true}));select.dispatchEvent(new Event("change",{bubbles:true}));sync();close();trigger.focus();});
  trigger.addEventListener("keydown",event=>{if(event.key==="Escape"){event.preventDefault();event.stopPropagation();close();trigger.focus({preventScroll:true});return;}if(event.key==="ArrowDown"||event.key==="Enter"||event.key===" "){event.preventDefault();if(popup.hidden)open();popup.querySelector('[role="option"]:not(:disabled)')?.focus();}});
  popup.addEventListener("keydown",event=>{const items=[...popup.querySelectorAll('[role="option"]:not(:disabled)')],index=items.indexOf(document.activeElement);if(event.key==="Escape"){event.preventDefault();event.stopPropagation();close();trigger.focus();}else if(event.key==="ArrowDown"){event.preventDefault();items[Math.min(items.length-1,index+1)]?.focus();}else if(event.key==="ArrowUp"){event.preventDefault();(items[Math.max(0,index-1)]||trigger).focus();}else if(event.key==="Enter"||event.key===" "){event.preventDefault();document.activeElement?.click();}});
  select.addEventListener("change",()=>{sync();if(select.value)wrapper.classList.remove("is-invalid");if(!popup.hidden)paint();});
  const form=select.closest("form");if(form&&wasRequired)form.addEventListener("submit",event=>{if(!select.value){event.preventDefault();event.stopImmediatePropagation();wrapper.classList.add("is-invalid");trigger.focus();}},true);
  sync();
 });
}

function enhanceMonthInputs(root=document){
 root.querySelectorAll('input[type="month"]:not([data-month-ready])').forEach(input=>{
  input.dataset.monthReady="true";
  const wasRequired=input.required;
  input.required=false;
  const wrapper=document.createElement("div");
  wrapper.className="custom-month-field";
  input.parentNode.insertBefore(wrapper,input);
  wrapper.append(input);

  const display=document.createElement("button");
  display.type="button";
  display.className="custom-month-display";
  display.id=input.id?input.id+"-display":"custom-month-display-"+Math.random().toString(36).slice(2);
  display.setAttribute("aria-label","Choose a reference month");
  display.setAttribute("aria-haspopup","dialog");
  if(wasRequired)display.setAttribute("aria-required","true");

  const monthLabel=input.id
    ? document.querySelector('label[for="'+CSS.escape(input.id)+'"]')
    : input.closest("label");
  if(monthLabel){
   if(!monthLabel.id)monthLabel.id=display.id+"-label";
   monthLabel.htmlFor=display.id;
   display.setAttribute("aria-labelledby",monthLabel.id);
  }

  const popup=document.createElement("div");
  popup.className="custom-calendar custom-month-calendar";
  popup.hidden=true;
  const error=document.createElement("span");
  error.className="custom-date-error custom-month-error";
  error.setAttribute("role","alert");
  error.textContent="Choose a month to continue.";
  error.hidden=true;

  input.type="hidden";
  input.tabIndex=-1;
  input.setAttribute("aria-hidden","true");
  wrapper.append(display,popup,error);

  let attempted=false;
  let year=Number((input.value||new Date().toISOString().slice(0,7)).slice(0,4));
  const names=["January","February","March","April","May","June","July","August","September","October","November","December"];
  const sync=()=>{
   const parts=input.value.split("-");
   display.textContent=parts.length===2?names[Number(parts[1])-1]+" "+parts[0]:"Choose a time frame";
   const invalid=attempted&&wasRequired&&!input.value;
   wrapper.classList.toggle("is-invalid",invalid);
   display.setAttribute("aria-invalid",String(invalid));
   error.hidden=!invalid;
  };
  const paint=()=>{
   const selected=input.value;
   popup.innerHTML='<div class="calendar-head"><button type="button" data-year="-1" aria-label="Previous year">‹</button><strong>'+year+'</strong><button type="button" data-year="1" aria-label="Next year">›</button></div><div class="month-grid">'+names.map((name,index)=>{const value=year+"-"+String(index+1).padStart(2,"0");return '<button type="button" class="calendar-month '+(value===selected?"is-selected":"")+'" data-month="'+value+'">'+name.slice(0,3)+'</button>';}).join("")+'</div><div class="calendar-foot"><button type="button" data-current-month>Current month</button></div>';
  };
  const popover=createViewportPopover(display,popup,[display],{matchAnchor:false,minWidth:270,maxWidth:320,maxHeight:350});
  display.addEventListener("keydown",event=>{if(event.key==="Escape"&&popover.isOpen){event.preventDefault();event.stopPropagation();popover.close();display.focus({preventScroll:true});}});
  display.addEventListener("click",()=>{
   if(popover.isOpen){popover.close();return;}
   year=Number((input.value||new Date().toISOString().slice(0,7)).slice(0,4));
   paint();popover.open();popup.querySelector("[data-month]")?.focus({preventScroll:true});
  });
  popup.addEventListener("keydown",event=>{
   if(event.key==="Escape"){event.preventDefault();event.stopPropagation();popover.close();display.focus({preventScroll:true});}
  });
  popup.addEventListener("click",event=>{
   const step=event.target.closest("[data-year]");
   if(step){year+=Number(step.dataset.year);paint();return;}
   const month=event.target.closest("[data-month]");
   if(month){
    input.value=month.dataset.month;attempted=false;sync();
    input.dispatchEvent(new Event("input",{bubbles:true}));
    input.dispatchEvent(new Event("change",{bubbles:true}));
    popover.close();display.focus({preventScroll:true});return;
   }
   if(event.target.closest("[data-current-month]")){
    input.value=new Date().toISOString().slice(0,7);attempted=false;sync();
    input.dispatchEvent(new Event("change",{bubbles:true}));
    popover.close();display.focus({preventScroll:true});
   }
  });
  input.addEventListener("change",sync);
  const form=input.closest("form");
  if(form&&wasRequired)form.addEventListener("submit",event=>{
   attempted=true;sync();
   if(!input.value){event.preventDefault();event.stopImmediatePropagation();display.focus({preventScroll:true});}
  },true);
  sync();
 });
}

const dateObserver=new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(node=>{if(node.nodeType===1){if(node.matches?.("select"))enhanceSelectInputs(node.parentNode);if(node.matches?.('input[type="date"]'))enhanceDateInputs(node.parentNode);if(node.matches?.('input[type="month"]'))enhanceMonthInputs(node.parentNode);enhanceSelectInputs(node);enhanceDateInputs(node);enhanceMonthInputs(node);}})));
dateObserver.observe(document.body,{childList:true,subtree:true});
enhanceSelectInputs(document);
enhanceDateInputs(document);
enhanceMonthInputs(document);

const MODULE_USAGE_KEY="spantial.module-usage.v1";
const MODULE_RECENT_KEY="spantial.module-recent.v1";
const TUTORIAL_RECENT_KEY="spantial.tutorial-recent.v1";
const HOME_RECOMMENDATIONS_DISMISSED_KEY="spantial.home-recommendations.dismissed.v1";
const learningCatalog=getLearningCatalog();
let commandTutorial=null;
let tutorialFilter="tracks";
const MODULE_DESCRIPTIONS={
 overview:"O panorama, os indicadores e a actividade financeira.",
 intelligence:"Previsões, cenários, anomalias e análise de decisões.",
 cashflow:"O livro de receitas, despesas e transferências.",
 "occasional-income":"Recebimentos pontuais, reembolsos e entradas avulsas.",
 "income-work":"Empregos, salários, propostas e rendimentos autónomos.",
 "financial-protection":"Reservas de emergência e planos de protecção.",
 budget:"Limites, envelopes e distribuição do dinheiro.",
 commitments:"Contas, vencimentos e obrigações financeiras.",
 routines:"Assinaturas, recorrências e reposições programadas.",
 calendar:"Datas críticas, recebimentos e vencimentos.",
 shopping:"Listas, produtos, stock e comparação de compras.",
 vault:"Contas, reservas, aportes e levantamentos.",
 "goals-projects":"Metas, etapas, custos e projectos.",
 "credit-assets":"Cartões, empréstimos, activos e património.",
 administration:"Configurações, categorias, backups e integridade."
};
function readStoredArray(key){try{const value=JSON.parse(localStorage.getItem(key)||"[]");return Array.isArray(value)?value:[];}catch{return [];}}
function readModuleUsage(){try{const value=JSON.parse(localStorage.getItem(MODULE_USAGE_KEY)||"{}");return value&&typeof value==="object"?value:{};}catch{return {};}}
function registerModuleVisit(id){
 try{
  const usage=readModuleUsage();usage[id]=Math.min(1000000,Number(usage[id]||0)+1);localStorage.setItem(MODULE_USAGE_KEY,JSON.stringify(usage));
  const recent=readStoredArray(MODULE_RECENT_KEY).filter(item=>item.id!==id);
  recent.unshift({id,visitedAt:new Date().toISOString()});localStorage.setItem(MODULE_RECENT_KEY,JSON.stringify(recent.slice(0,8)));
 }catch{}
}
function rememberTutorial(tutorial){
 try{
  const recent=readStoredArray(TUTORIAL_RECENT_KEY).filter(item=>!(item.kind===tutorial.kind&&item.id===tutorial.id));
  recent.unshift({kind:tutorial.kind,id:tutorial.id,title:tutorial.title,moduleId:tutorial.moduleId,visitedAt:new Date().toISOString()});
  localStorage.setItem(TUTORIAL_RECENT_KEY,JSON.stringify(recent.slice(0,8)));
 }catch{}
}
function moduleById(id){return MODULES.find(module=>module.id===id);}
function moduleGroupName(id){
 return getModuleGroup(id)?.label||"MONETA";
}
function renderCompactModuleCard(module){
 const index=MODULES.findIndex(item=>item.id===module.id);
 const usage=readModuleUsage();
 const visits=Number(usage[module.id]||0);
 return '<button type="button" class="command-module-card command-module-card-compact" data-module="'+esc(module.id)+'" aria-label="'+esc(module.label+" · "+moduleGroupName(module.id))+'">'+
  '<span class="command-module-icon">'+navIcons[index]+'</span><span class="command-module-copy"><strong>'+esc(module.label)+'</strong><small>'+esc(moduleGroupName(module.id))+'</small></span>'+
  (visits>=3?'<span class="command-module-frequent" title="'+visits+' utilizações">★</span>':'')+'<span class="command-module-arrow" aria-hidden="true">↗</span></button>';
}
function renderModuleCard(module){return renderCompactModuleCard(module);}
function renderRecentActivity(item){
 if(item.type==="module"){
  const module=moduleById(item.id);if(!module)return "";
  const index=MODULES.findIndex(entry=>entry.id===module.id);
  return '<button type="button" class="command-recent-item" data-module="'+esc(module.id)+'" aria-label="Abrir módulo recente: '+esc(module.label)+'"><span aria-hidden="true">'+navIcons[index]+'</span><strong>'+esc(module.label)+'</strong><small>Módulo</small></button>';
 }
 const tutorial=getTutorial(item.kind,item.id);if(!tutorial)return "";
 const title=item.title||tutorial.title;
 const moduleLabel=moduleById(item.moduleId||tutorial.moduleId)?.label||"Tutorial";
 return '<button type="button" class="command-recent-item command-recent-tutorial-item" data-tutorial-kind="'+esc(item.kind)+'" data-tutorial-id="'+esc(item.id)+'" aria-label="Retomar tutorial: '+esc(title)+'"><span aria-hidden="true">✧</span><strong>'+esc(title)+'</strong><small>'+esc(moduleLabel)+'</small></button>';
}
function renderRecentActivities(){
 const modules=readStoredArray(MODULE_RECENT_KEY).map(item=>({type:"module",id:item.id,visitedAt:item.visitedAt}));
 const tutorials=readStoredArray(TUTORIAL_RECENT_KEY).map(item=>({type:"tutorial",kind:item.kind,id:item.id,title:item.title,moduleId:item.moduleId,visitedAt:item.visitedAt}));
 const recent=[...modules,...tutorials].sort((a,b)=>(Date.parse(b.visitedAt||"")||0)-(Date.parse(a.visitedAt||"")||0)).slice(0,6);
 const cards=recent.map(renderRecentActivity).join("");
 return '<section class="command-recent-strip" aria-label="Seis acessos recentes"><div class="command-section-title"><span>ACESSOS RECENTES</span><small>Últimos 6</small></div>'+
  (cards?'<div class="command-recent-grid">'+cards+'</div>':'<p class="command-empty">Os módulos e tutoriais utilizados aparecerão aqui.</p>')+'</section>';
}
function tutorialCard(kind,item){
 const module=moduleById(item.moduleId);
 const tag=kind==="module"?"GUIA DE MÓDULO":kind==="topic"?"TUTORIAL PRÁTICO":"GUIA DE ÁREA";
 const panels=kind==="module"?(item.panels??[]):[item.panel].filter(Boolean);
 const steps=2+panels.reduce((sum,panel)=>sum+1+(panel.fields?.length||0),0);
 return '<button type="button" class="command-tutorial-card" data-tutorial-kind="'+kind+'" data-tutorial-id="'+esc(item.id)+'" data-searchable="'+esc((item.title+" "+item.summary+" "+(module?.label||"")).toLocaleLowerCase("en-CA"))+'">'+
  '<span class="command-tutorial-card-top"><span class="command-tutorial-symbol">'+(kind==="module"?"▦":kind==="topic"?"✧":"⌁")+'</span><span class="command-tutorial-tag">'+tag+'</span><span class="command-tutorial-arrow">↗</span></span>'+
  '<strong>'+esc(item.title)+'</strong><small>'+esc(item.summary||"Percurso guiado para compreender esta parte do sistema.")+'</small>'+
  '<span class="command-tutorial-meta"><span>'+esc(module?.label||"SPANTIAL")+'</span><span>'+steps+' etapas</span></span></button>';
}
function renderTutorialCatalog(){
 let items=[];
 if(tutorialFilter==="tracks")items=learningCatalog.moduleGuides.map(item=>tutorialCard("module",item));
 else if(tutorialFilter==="topics")items=learningCatalog.topicGuides.map(item=>tutorialCard("topic",item));
 else if(tutorialFilter==="areas")items=learningCatalog.areaGuides.map(item=>tutorialCard("area",item));
 else items=[
  ...learningCatalog.moduleGuides.map(item=>tutorialCard("module",item)),
  ...learningCatalog.topicGuides.map(item=>tutorialCard("topic",item)),
  ...learningCatalog.areaGuides.map(item=>tutorialCard("area",item))
 ];
 const count=tutorialFilter==="tracks"?learningCatalog.moduleGuides.length:tutorialFilter==="topics"?learningCatalog.topicGuides.length:tutorialFilter==="areas"?learningCatalog.areaGuides.length:learningCatalog.moduleGuides.length+learningCatalog.topicGuides.length+learningCatalog.areaGuides.length;
 return '<section class="command-tutorial-hero"><div><p class="command-kicker">APRENDER FAZENDO</p><h3>Não fique só a ler instruções.</h3><p>Veja uma prévia semelhante à área real, percorra os campos e entenda o que preencher. Os exemplos são fictícios e nunca são guardados.</p></div></section>'+
  '<div class="command-tutorial-toolbar"><div class="command-tutorial-filters">'+
   '<button type="button" data-tutorial-filter="tracks" class="'+(tutorialFilter==="tracks"?"is-active":"")+'">Por módulo</button>'+
   '<button type="button" data-tutorial-filter="topics" class="'+(tutorialFilter==="topics"?"is-active":"")+'">Situações práticas</button>'+
   '<button type="button" data-tutorial-filter="areas" class="'+(tutorialFilter==="areas"?"is-active":"")+'">Todas as áreas</button>'+
   '<button type="button" data-tutorial-filter="all" class="'+(tutorialFilter==="all"?"is-active":"")+'">Tudo</button>'+
  '</div><label class="command-tutorial-search"><span>⌕</span><input id="command-tutorial-search" type="search" placeholder="Pesquisar por módulo, tarefa ou área…"></label></div>'+
  '<div class="command-results-caption"><span>'+count+' percursos disponíveis</span><span>PASSO A PASSO · DEMONSTRAÇÃO VISUAL</span></div>'+
  '<div class="command-tutorial-grid" id="command-tutorial-grid">'+items.join("")+'</div>'+
  '<p class="command-tutorial-note" id="command-tutorial-empty" hidden>Nenhum tutorial corresponde à pesquisa. Experimente outro termo.</p>';
}
function getTutorial(kind,id){
 if(kind==="module")return learningCatalog.moduleGuides.find(item=>item.id===id);
 if(kind==="topic")return learningCatalog.topicGuides.find(item=>item.id===id);
 return learningCatalog.areaGuides.find(item=>item.id===id);
}
function createTutorial(kind,id){
 const item=getTutorial(kind,id);if(!item)return null;
 const module=moduleById(item.moduleId);
 const panels=kind==="module"?(item.panels??[]):kind==="area"?[item.panel].filter(Boolean):[item.panel].filter(Boolean);
 return {
  kind,id:item.id,title:item.title,summary:item.summary||item.method||"",
  body:kind==="module"?item.method:kind==="topic"?item.body:(item.panel?.description||item.summary),
  moduleId:item.moduleId,moduleLabel:module?.label||"SPANTIAL",
  panels,panel:panels[0]??null,steps:null,index:0
 };
}
function startTutorial(kind,id){
 const tutorial=createTutorial(kind,id);if(!tutorial)return;
 rememberTutorial(tutorial);
 commandTutorial=tutorial;
 learningOpen=true;
 statementOpen=false;
 settingsOpen=false;
 bottomView="learn";
 render();
 $("#main-content").focus({preventScroll:true});
}
function tutorialSteps(tutorial){
 const panels=tutorial.panels??(tutorial.panel?[tutorial.panel]:[]);
 const steps=[{type:"intro",title:"Entenda o objectivo",body:tutorial.body||tutorial.summary,panel:panels[0]??null}];
 panels.forEach((panel,panelIndex)=>{
  steps.push({type:"panel",title:"Conheça: "+panel.title,body:(panel.description||"Esta secção organiza os registos desta área.")+" Use «Adicionar» para criar um registo, «Editar» para corrigir um existente e «Excluir» apenas depois de conferir que ele não é mais necessário. Seleccione as opções predefinidas sempre que estiverem disponíveis.",panel,panelIndex});
  (panel.fields??[]).forEach((field,index)=>steps.push({
   type:"field",title:field.label,body:fieldGuidance(field),field,index,panel,panelIndex
  }));
 });
 steps.push({type:"finish",title:"Aplique o que aprendeu",body:"Este percurso percorreu todas as secções e todos os campos definidos para esta área. Pode abrir o módulo real, rever cada formulário e preencher apenas o que se aplica à sua situação."});
 return steps;
}
function tutorialSample(field,index){
 const key=(String(field.key||"")+" "+String(field.label||"")).toLocaleLowerCase("en-CA");
 if(field.type==="money"||/amount|price|cost|balance|limit|target|value|income|expense|valor|preço|custo|renda|salário|saldo|limite|montante|despesa|receita/i.test(key))return "R$ "+(index%2?"1.250,00":"1.850,00");
 if(field.type==="date"||/data|prazo|vencimento/.test(key))return "18/12/2026";
 if(field.type==="month"||/mês/.test(key))return "Dezembro de 2026";
 if(field.type==="time"||/hora/.test(key))return index%2?"18:00":"08:00";
 if(field.type==="number"||/quantidade|horas|percentual|percentagem|meses|parcelas|dia/.test(key))return /hora/.test(key)?"30":"12";
 if(field.type==="checkbox")return "Marcado · exemplo";
 if(field.type==="select"||field.type==="category"||["category","categoryId","categoryName","expenseCategory"].includes(field.key))return field.options?.[0]?.[1]||TRANSACTION_CATEGORIES[0]?.[1]||"Categoria predefinida";
 if(field.type==="textarea")return "Exemplo ilustrativo. Registe os factos, critérios e elementos necessários."
 if(/empresa|cliente|origem|fonte/.test(key))return "Organização demonstrativa";
 if(/cargo|função|serviço|profissão/.test(key))return "Assistente administrativo";
 if(/nome|descrição|título|identificação|produto/.test(key))return "Exemplo de "+String(field.label||"registo").toLocaleLowerCase("en-CA");
 if(/benefício/.test(key))return "Transporte e alimentação (exemplo)";
 return "Texto demonstrativo";
}
function renderTutorialDemo(tutorial,step){
 const panel=step?.panel??tutorial.panel;
 if(!panel)return '<div class="tutorial-demo-empty"><span>✧</span><strong>Visão geral do módulo</strong><p>Este percurso apresenta os princípios, as decisões e a estrutura do módulo.</p></div>';
 const fields=panel.fields??[];
 const focusIndex=step?.type==="field"&&step.panel===panel?step.index:-1;
 return '<div class="tutorial-demo-window"><div class="tutorial-demo-windowbar"><span></span><span></span><span></span><small>SPANTIAL / '+esc(tutorial.moduleLabel)+'</small><b>PRÉVIA FICTÍCIA</b></div>'+
  '<div class="tutorial-demo-content"><div class="tutorial-demo-breadcrumb">ÁREA OPERACIONAL <i>›</i> '+esc(tutorial.moduleLabel)+' <i>›</i> '+esc(panel.group||panel.title)+'</div><div class="tutorial-demo-title"><div><p class="eyebrow">FORMULÁRIO DEMONSTRATIVO</p><h3>'+esc(panel.title)+'</h3><p>'+esc(panel.description)+'</p></div><span class="tutorial-demo-plus">＋</span></div>'+
  '<div class="tutorial-demo-fields">'+fields.map((field,index)=>{
   const sample=field.type==="checkbox"
    ?'<span class="tutorial-demo-check" aria-hidden="true">✓</span><span>Sim · exemplo</span>'
    :'<span>'+esc(tutorialSample(field,index))+'</span><b>'+(field.type==="select"||field.type==="category"||["category","categoryId","categoryName","expenseCategory"].includes(field.key)?"⌄":field.type==="date"||field.type==="month"?"◷":field.type==="time"?"◷":field.type==="money"?"R$":"")+'</b>';
   return '<div class="tutorial-demo-field '+(focusIndex===index?"is-focused":"")+'" data-demo-field="'+index+'"><span class="tutorial-demo-field-label">'+esc(field.label)+(field.required?'<i>Obrigatório</i>':'')+'</span><div class="tutorial-demo-input '+(field.type==="checkbox"?"is-checkbox":"")+'">'+sample+'</div>'+(focusIndex===index?'<small class="tutorial-demo-focus-label">CAMPO EM EXPLICAÇÃO</small>':'')+'</div>';
  }).join("")+'</div>'+
  '<div class="tutorial-demo-bottom"><span>Exemplo ilustrativo · não será guardado</span><span>RASCUNHO DE DEMONSTRAÇÃO</span></div></div></div>';
}
function renderTutorialModulePage(){
 if(commandTutorial){
  return '<section class="tutorial-module-page tutorial-module-player">'+renderTutorialPlayer()+'</section>';
 }
 return '<section class="tutorial-module-page"><header class="tutorial-module-heading"><div><p class="eyebrow">MÓDULO RESERVADO</p><h2>Centro de aprendizagem</h2><p>Escolha o tipo de tutorial, encontre uma área ou procure uma tarefa específica. O conteúdo e as demonstrações ficam nesta página, fora do menu principal.</p></div><button type="button" class="secondary-button" data-learning-action="dashboard">← Voltar ao painel</button></header>'+
  renderTutorialCatalog()+'</section>';
}
function renderTutorialPlayer(){
 const tutorial=commandTutorial;const steps=tutorialSteps(tutorial);const index=Math.max(0,Math.min(tutorial.index,steps.length-1));tutorial.index=index;
 const step=steps[index];const focus=step.type==="field"?step.index:-1;const progress=(index+1)/steps.length*100;
 const coachTitle=step.type==="field"?"O que preencher neste campo":step.type==="finish"?"Aplique o que aprendeu":step.type==="panel"?"Entenda esta secção":"Antes de começar";
 const sideContent=step.type==="field"?
  '<p>'+esc(step.body)+'</p><div class="tutorial-coach-example"><span>EXEMPLO FICTÍCIO</span><strong>'+esc(tutorialSample(step.field,step.index))+'</strong></div><p class="tutorial-coach-tip">O valor acima serve apenas para demonstrar o formato. Substitua-o por informação real quando estiver no módulo.</p>':
  '<p>'+esc(step.body)+'</p>'+(step.type==="finish"?'<ul class="tutorial-finish-list"><li>Todas as secções desta área foram percorridas.</li><li>Revise os campos e seleccione opções predefinidas sempre que existirem.</li><li>Use valores reais ou deixe o campo por preencher.</li></ul>':'<div class="tutorial-coach-tip">'+(step.type==="intro"?"O percurso cobre a área inteira: cada formulário, cada secção e cada campo. Avance para conhecer a estrutura e depois ver a explicação individual.":"Esta é uma secção operacional completa. A seguir, o tutorial explica individualmente cada campo e as opções disponíveis.")+'</div>');
 return '<div class="tutorial-player"><div class="tutorial-player-top"><button type="button" class="tutorial-back-link" data-command-action="tutorial-back">← Voltar aos tutoriais</button><span>'+esc(tutorial.moduleLabel)+' / PERCURSO GUIADO</span></div>'+
  '<div class="tutorial-progress-line"><span style="width:'+progress.toFixed(2)+'%"></span></div>'+
  '<div class="tutorial-player-heading"><div><p class="command-kicker">ETAPA '+String(index+1).padStart(2,"0")+' DE '+String(steps.length).padStart(2,"0")+'</p><h3>'+esc(tutorial.title)+'</h3><p>'+esc(tutorial.summary)+'</p></div><span class="tutorial-step-count">'+Math.round(progress)+'%</span></div>'+
  '<div class="tutorial-player-grid"><section class="tutorial-screen-column"><div class="tutorial-screen-caption"><span><i></i> COMO APARECE NO SISTEMA</span><b>PRÉ-VISUALIZAÇÃO</b></div>'+renderTutorialDemo(tutorial,step)+'</section>'+
  '<aside class="tutorial-coach"><span class="tutorial-coach-index">GUIA '+String(index+1).padStart(2,"0")+'</span><p class="eyebrow">'+esc(coachTitle)+'</p><h4>'+esc(step.title)+'</h4>'+sideContent+
  '<div class="tutorial-coach-controls">'+(index>0?'<button type="button" class="tutorial-prev" data-command-action="tutorial-prev">Anterior</button>':'<span></span>')+
  (index<steps.length-1?'<button type="button" class="tutorial-next" data-command-action="tutorial-next">Continuar <b>→</b></button>':'<button type="button" class="tutorial-next" data-command-action="tutorial-launch">Abrir área real <b>↗</b></button>')+'</div></aside></div>'+
  '<div class="tutorial-disclaimer"><span>ⓘ</span> Os dados apresentados são hipotéticos. Nada será adicionado, editado ou guardado durante este tutorial.</div></div>';
}
function openTutorialModule(){
 moreOpen=false;
 commandTutorial=null;
 settingsOpen=false;
 statementOpen=false;
 bottomView="learn";
 learningOpen=true;
 tutorialFilter="tracks";
 render();
 $("#main-content").focus({preventScroll:true});
}
function launchTutorialModule(){
 if(!commandTutorial)return;
 moreOpen=false;
 const tutorial=commandTutorial;
 const moduleId=tutorial.moduleId;
 const collection=tutorial.panel?.collection;
 active=moduleId||"overview";
 bottomView="start";
 statementOpen=false;
 learningOpen=false;
 settingsOpen=false;
 registerModuleVisit(active);
 commandTutorial=null;
 render();
 if(collection){
  hubTab="records";
  render();
  requestAnimationFrame(()=>{
   const opener=document.querySelector('#view [data-open-record-picker="'+moduleId+'"]');
   opener?.click();
   requestAnimationFrame(()=>{
    const option=document.querySelector('#record-picker-dialog [data-workspace-add="workspace.'+collection+'"]');
    option?.click();
   });
  });
 }
}
function filterTutorialCards(query){
 const term=String(query||"").trim().toLocaleLowerCase("en-CA");let visible=0;
 document.querySelectorAll("#command-tutorial-grid .command-tutorial-card").forEach(card=>{
  const show=!term||card.dataset.searchable.includes(term);card.hidden=!show;if(show)visible++;
 });
 const empty=$("#command-tutorial-empty");if(empty)empty.hidden=visible!==0;
}
function handleTutorialAction(action){
 if(action==="tutorial-back"){commandTutorial=null;render();return;}
 if(action==="tutorial-prev"&&commandTutorial){commandTutorial.index=Math.max(0,commandTutorial.index-1);render();return;}
 if(action==="tutorial-next"&&commandTutorial){commandTutorial.index=Math.min(tutorialSteps(commandTutorial).length-1,commandTutorial.index+1);render();return;}
 if(action==="tutorial-launch")launchTutorialModule();
}
function navigateToHubTab(moduleId,tab){
 if(!moduleById(moduleId))return;
 active=moduleId;
 hubTab=tab||getHubDefaultTab(moduleId);
 bottomView="start";
 statementOpen=false;
 learningOpen=false;
 settingsOpen=false;
 moreOpen=false;
 commandTutorial=null;
 registerModuleVisit(active);
 render();
}
function navigateToModule(moduleId){
 navigateToHubTab(moduleId,getHubDefaultTab(moduleId));
}
function openMorePage(){
 learningOpen=false;settingsOpen=false;statementOpen=false;commandTutorial=null;
 moreOpen=true;bottomView="start";render();
 $("#main-content").focus({preventScroll:true});
}
function handlePrimaryNavigationClick(event){
 const moreButton=event.target.closest("[data-open-more]");
 if(moreButton){openMorePage();return;}
 const moduleButton=event.target.closest("[data-module]");
 if(moduleButton)navigateToModule(moduleButton.dataset.module);
}
function openStatementPage(){
 moreOpen=false;
 learningOpen=false;
 settingsOpen=false;
 commandTutorial=null;
 statementOpen=true;
 bottomView="statement";
 render();
 $("#main-content").focus({preventScroll:true});
}
function handleBottomNavigationClick(event){
 const button=event.target.closest("[data-bottom-view]");
 if(!button)return;
 const destination=button.dataset.bottomView;
 if(destination==="start"){
  bottomView="start";statementOpen=false;learningOpen=false;settingsOpen=false;commandTutorial=null;
  render();$("#main-content").focus({preventScroll:true});return;
 }
 if(destination==="statement"){openStatementPage();return;}
 if(destination==="learn"){openTutorialModule();return;}
 if(destination==="settings"){openSettingsPage();return;}
}
function openSettingsPage(){
 moreOpen=false;
 learningOpen=false;statementOpen=false;commandTutorial=null;
 bottomView="settings";settingsOpen=true;render();
 $("#main-content").focus({preventScroll:true});
}
function closeSettingsPage(){
 moreOpen=false;
 settingsOpen=false;bottomView="start";render();
 $("#main-content").focus({preventScroll:true});
}
function handleLearningModuleClick(event){
 if(settingsOpen)return;
 const moreModule=event.target.closest("[data-more-module]");
 if(moreModule){navigateToModule(moreModule.dataset.moreModule);return;}
 const settingsAction=event.target.closest("[data-open-settings]");
 if(settingsAction){openSettingsPage();return;}
 const learningAction=event.target.closest("[data-open-learning]");
 if(learningAction){openTutorialModule();return;}
 const bottomAction=event.target.closest("[data-bottom-view]");
 if(bottomAction){handleBottomNavigationClick(event);return;}
 const hubDestination=event.target.closest("[data-hub-destination]");
 if(hubDestination){navigateToHubTab(hubDestination.dataset.hubDestination,hubDestination.dataset.hubTabTarget);return;}
 const moduleButton=event.target.closest("[data-module]");
 if(moduleButton){navigateToModule(moduleButton.dataset.module);return;}
 const overviewModule=event.target.closest("[data-overview-module]");
 if(overviewModule){navigateToModule(overviewModule.dataset.overviewModule);return;}
 const balanceToggle=event.target.closest("[data-toggle-balance]");
 if(balanceToggle){balanceHidden=!balanceHidden;render();return;}
 const area=event.target.closest("[data-workspace-module]");
 if(area){const nextId=area.dataset.workspaceModule;if(moduleById(nextId)){active=nextId;bottomView="start";statementOpen=false;learningOpen=false;settingsOpen=false;registerModuleVisit(active);render();}return;}
 const leave=event.target.closest("[data-learning-action]")?.dataset.learningAction;
 if(leave==="dashboard"){learningOpen=false;statementOpen=false;bottomView="start";commandTutorial=null;render();$("#main-content").focus({preventScroll:true});return;}
 if(leave==="catalog"){commandTutorial=null;render();return;}
 const filter=event.target.closest("[data-tutorial-filter]");
 if(filter){tutorialFilter=filter.dataset.tutorialFilter;render();return;}
 const card=event.target.closest("[data-tutorial-kind]");
 if(card){startTutorial(card.dataset.tutorialKind,card.dataset.tutorialId);return;}
 const action=event.target.closest("[data-command-action]")?.dataset.commandAction;
 if(action)handleTutorialAction(action);
}
function handleLearningModuleInput(event){
 if(event.target.id==="command-tutorial-search")filterTutorialCards(event.target.value);
}


function workspaceFieldCatalogContext(allFields=[],record={}){
 const parentOptions=nameOptionsFrom((state.financialWorkspace?.categories??[]).filter(item=>item.id!==record.id));
 return {
  hasUnit:allFields.some(item=>item?.key==="unit"),
  unitValue:record.unit,
  parentOptions,
  productOptions:nameOptionsFrom(state.financialWorkspace?.marketProducts??[]),
  incomeSourceOptions:nameOptionsFrom(state.incomeSources??[])
 };
}
function workspaceField(originalField,record={},allFields=[]){
 const field=resolveFieldControl(originalField,workspaceFieldCatalogContext(allFields,record));
 const value=record[field.key]??"";
 const legacyMultiSelection=field.type==="select"&&Array.isArray(value)&&value.length>1;
 const required=field.required||legacyMultiSelection?" required":"";
 const id="workspace-field-"+field.key;
 let control="";
 if(field.type==="category"){
  const options=field.options??TRANSACTION_CATEGORIES;
  const known=options.some(option=>String(option[0])===String(value));
  control='<select id="'+id+'" name="'+field.key+'"'+required+'><option value="">Seleccionar categoria</option>'+
   (!known&&value!==""?'<option value="'+esc(value)+'" selected>Valor anterior: '+esc(value)+'</option>':"")+
   options.map(option=>'<option value="'+esc(option[0])+'"'+(String(value)===String(option[0])?" selected":"")+'>'+esc(option[1])+'</option>').join("")+'</select>';
 }else if(field.type==="select"||field.type==="quantity"){
  const options=field.options??[];
  const selectedValue=Array.isArray(value)?(value.length===1?value[0]:""):value;
  const known=options.some(option=>String(option[0])===String(selectedValue));
  control='<select id="'+id+'" name="'+field.key+'"'+required+'><option value="">Seleccionar uma opção</option>'+
   (!known&&selectedValue!==""&&selectedValue!=null?'<option value="'+esc(selectedValue)+'" selected>Valor anterior: '+esc(selectedValue)+'</option>':"")+
   options.map(option=>'<option value="'+esc(option[0])+'"'+(String(selectedValue)===String(option[0])?" selected":"")+'>'+esc(option[1])+'</option>').join("")+'</select>';
 }else if(field.type==="checkbox"){
  return '<label class="workspace-field workspace-field-checkbox"><input id="'+id+'" name="'+field.key+'" type="checkbox" value="true"'+(value?" checked":"")+'><span>'+esc(field.label)+'</span></label>';
 }else if(field.type==="textarea"){
  control='<textarea id="'+id+'" name="'+field.key+'" rows="3"'+required+'>'+esc(value)+'</textarea>';
 }else{
  const type=field.type==="money"?"number":(["date","month","number","time","email","tel","url"].includes(field.type)?field.type:"text");
  const shown=field.type==="money"?(value===""?"":(Number(value)/100).toFixed(2)):value;
  control='<input id="'+id+'" name="'+field.key+'" type="'+type+'" value="'+esc(shown)+'"'+
   (field.type==="money"?' min="0" step="0.01" inputmode="decimal"':"")+
   (field.type==="number"?' step="'+(field.step??"any")+'"':"")+
   (Number.isFinite(field.min)?' min="'+field.min+'"':"")+
   (Number.isFinite(field.max)?' max="'+field.max+'"':"")+required+'>';
 }
 return '<div class="workspace-field"><label for="'+id+'">'+esc(field.label)+'</label>'+control+'</div>';
}
function openWorkspaceForm(collection,recordId=null){
 const spec=getWorkspacePanel(collection);if(!spec)throw new Error("Formulário operacional não encontrado.");
 const record=recordId?getWorkspaceItems(state,collection).find(item=>item.id===recordId):null;
 if(recordId&&!record)throw new Error("Registo não encontrado.");
 const heading=record?"Editar registo":"Novo registo";
 const mounted=mountModalShell({
  backdropId:"workspace-modal",dialogId:"workspace-form",closeId:"workspace-close",
  title:heading,titleId:"workspace-form-title",
  description:spec.title,descriptionId:"workspace-form-description",
  dialogTag:"form",dialogClass:"workspace-dialog",density:modalDensity(spec.fields.length),
  body:'<div class="workspace-form-grid">'+spec.fields.map(field=>workspaceField(field,record??{},spec.fields)).join("")+'</div>',
  footer:
   '<p class="form-error" id="workspace-error" role="alert" aria-live="polite"></p>'+
   '<div class="workspace-discard-confirm" id="workspace-discard-confirm" hidden><p>Existem alterações ainda não guardadas.</p><div class="action-row"><button type="button" class="secondary-button" id="workspace-keep-editing">Continuar a editar</button><button type="button" class="danger-button" id="workspace-discard-changes">Descartar alterações</button></div></div>'+
   '<button type="submit" class="primary-button block">Guardar registo</button>'
 });
 const modal=mounted.modal,form=mounted.dialog,discard=form.querySelector("#workspace-discard-confirm");
 const initialValues=()=>spec.fields.map(field=>{
  const input=form.elements.namedItem(field.key);
  if(field.type==="checkbox")return Boolean(input?.checked);
  return String(input?.value??"");
 });
 const initialSnapshot=JSON.stringify(initialValues());
 const hasChanges=()=>JSON.stringify(initialValues())!==initialSnapshot;
 const requestClose=()=>{
  if(hasChanges()){discard.hidden=false;form.querySelector("#workspace-keep-editing").focus({preventScroll:true});return;}
  mounted.close();
 };
 mounted.onRequestClose=requestClose;
 const unitInput=form.elements.namedItem("unit");
 if(unitInput){
  unitInput.addEventListener("change",()=>{
   for(const originalField of spec.fields){
    if(!["quantity","minimumQuantity"].includes(originalField.key))continue;
    const resolved=resolveFieldControl(originalField,{hasUnit:true,unitValue:unitInput.value});
    const oldInput=form.elements.namedItem(originalField.key);
    if(!oldInput)continue;
    const currentValue=oldInput.value;
    const nextMarkup=workspaceField(originalField,{...(record??{}),[originalField.key]:currentValue,unit:unitInput.value},spec.fields);
    const currentWrapper=oldInput.closest(".workspace-field");
    if(!currentWrapper)continue;
    currentWrapper.insertAdjacentHTML("beforebegin",nextMarkup);
    currentWrapper.remove();
   }
  });
 }
 form.querySelector("#workspace-keep-editing").onclick=()=>{discard.hidden=true;form.querySelector("#workspace-close").focus({preventScroll:true});};
 form.querySelector("#workspace-discard-changes").onclick=()=>mounted.close();
 form.onsubmit=event=>{
  event.preventDefault();
  try{
   validateFieldDefinitions(spec.fields);
   const fieldContext=workspaceFieldCatalogContext(spec.fields,record??{});
   fieldContext.unitValue=form.elements.namedItem("unit")?.value;
   const data={};
   for(const originalField of spec.fields){
    const field=resolveFieldControl(originalField,fieldContext);
    const input=form.elements.namedItem(field.key);if(!input)continue;
    const raw=field.type==="checkbox"?Boolean(input.checked):(input.value??"");
    data[field.key]=normalizeFieldValue(field,raw,{
     toCents,
     transactionCategories:TRANSACTION_CATEGORIES,
     parentOptions:fieldContext.parentOptions,
     productOptions:fieldContext.productOptions,
     incomeSourceOptions:fieldContext.incomeSourceOptions,
     existingValue:record?.[field.key],
     unitValue:fieldContext.unitValue,
     hasUnit:fieldContext.hasUnit
    });
   }
   const id=record?.id??crypto.randomUUID();
   const nextRecord={...(record??{}),...data,id,createdAt:record?.createdAt??new Date().toISOString(),updatedAt:new Date().toISOString()};
   const isWorkspace=collection.startsWith("workspace."),key=isWorkspace?collection.slice(10):collection;
   const list=isWorkspace?(state.financialWorkspace[key]??[]):(state[key]??[]);
   const nextList=record?list.map(item=>item.id===recordId?nextRecord:item):[...list,nextRecord];
   const nextState=isWorkspace?{...state,financialWorkspace:{...state.financialWorkspace,[key]:nextList}}:{...state,[key]:nextList};
   state=appendAudit(nextState,record?"workspace-record-updated":"workspace-record-created",collection,id,{fields:Object.keys(data)});
   mounted.close();save();render();
  }catch(error){form.querySelector("#workspace-error").textContent=error.message;form.querySelector("#workspace-error").focus?.({preventScroll:true});}
 };
}function openWorkspaceDelete(collection,recordId){
 const spec=getWorkspacePanel(collection);
 const item=getWorkspaceItems(state,collection).find(record=>record.id===recordId);
 if(!item)return;
 const mounted=mountModalShell({
  backdropId:"workspace-delete-modal",dialogId:"workspace-delete-dialog",closeId:"workspace-delete-close",
  title:"Excluir registo?",titleId:"workspace-delete-title",
  dialogTag:"section",dialogClass:"workspace-delete-dialog",density:"compact",
  body:'<p>O registo de <b>'+esc(spec?.title??"esta área")+'</b> será removido desta área. A acção ficará no histórico de auditoria.</p>',
  footer:'<div class="action-row"><button class="secondary-button" type="button" id="workspace-delete-cancel">Cancelar</button><button class="danger-button" type="button" id="workspace-delete-confirm">Excluir definitivamente</button></div>'
 });
 mounted.dialog.querySelector("#workspace-delete-cancel").onclick=()=>mounted.close();
 mounted.dialog.querySelector("#workspace-delete-confirm").onclick=()=>{
  const isWorkspace=collection.startsWith("workspace."),key=isWorkspace?collection.slice(10):collection;
  const list=isWorkspace?(state.financialWorkspace[key]??[]):(state[key]??[]);
  const nextList=list.filter(record=>record.id!==recordId);
  const nextState=isWorkspace?{...state,financialWorkspace:{...state.financialWorkspace,[key]:nextList}}:{...state,[key]:nextList};
  state=appendAudit(nextState,"workspace-record-deleted",collection,recordId,{title:item.name??item.title??item.course??item.provider??""});
  mounted.close();save();render();
 };
}function openProjectExpenseForm(projectId){
 const project=state.projects.find(item=>item.id===projectId);if(!project)return;
 const options=state.accounts.filter(account=>account.type!=="credit").map(account=>'<option value="'+esc(account.id)+'">'+esc(account.name)+'</option>').join("");
 const mounted=mountModalShell({
  backdropId:"project-expense-modal",dialogId:"project-expense-form",closeId:"project-expense-close",
  title:"Despesa do projecto",titleId:"project-expense-heading",
  description:project.name+" · orçamento "+money(project.budgetCents),
  dialogTag:"form",dialogClass:"project-expense-dialog",density:"standard",
  body:modalFields('<label>Valor (R$)<input name="amount" type="number" min="0.01" step="0.01" required></label><label>Conta<select name="accountId" required>'+options+'</select></label><label>Data<input name="date" type="date" value="'+currentLocalISODate()+'" required></label><label>Descrição<input name="description" value="'+esc(project.name)+'" required></label>'),
  footer:'<p class="form-error" id="project-expense-error" role="alert" aria-live="polite"></p><button type="submit" class="primary-button block">Registar despesa no livro</button>'
 });
 mounted.dialog.onsubmit=event=>{event.preventDefault();try{const v=Object.fromEntries(new FormData(mounted.dialog).entries());state=recordProjectExpense(state,projectId,{amountCents:toCents(v.amount),accountId:v.accountId,date:v.date,description:v.description});mounted.close();save();render();}catch(error){mounted.dialog.querySelector("#project-expense-error").textContent=error.message;}};
}function openAssetRevaluationForm(assetId){
 const asset=state.assets.find(item=>item.id===assetId);if(!asset)return;
 const mounted=mountModalShell({
  backdropId:"asset-revalue-modal",dialogId:"asset-revalue-form",closeId:"asset-revalue-close",
  title:"Reavaliar activo",titleId:"asset-revalue-heading",
  description:asset.name+" · valor actual "+money(asset.currentValueCents),
  dialogTag:"form",dialogClass:"asset-revaluation-dialog",density:"compact",
  body:modalFields('<label>Novo valor actual (R$)<input name="value" type="number" min="0" step="0.01" required></label><label>Data da avaliação<input name="date" type="date" value="'+currentLocalISODate()+'" required></label>'),
  footer:'<p class="form-error" id="asset-revalue-error" role="alert" aria-live="polite"></p><button type="submit" class="primary-button block">Guardar avaliação</button>'
 });
 mounted.dialog.onsubmit=event=>{event.preventDefault();try{const v=Object.fromEntries(new FormData(mounted.dialog).entries());state=revalueAsset(state,assetId,toCents(v.value),v.date);mounted.close();save();render();}catch(error){mounted.dialog.querySelector("#asset-revalue-error").textContent=error.message;}};
}function openUtilityPaymentForm(billId){
 const bill=(state.financialWorkspace?.utilityBills??[]).find(item=>item.id===billId);if(!bill)return;
 const paid=(bill.payments??[]).reduce((sum,item)=>sum+Number(item.amountCents||0),0);
 const total=Number(bill.actualAmountCents??bill.amountCents??0),remaining=Math.max(0,total-paid);
 if(!remaining){notify("Esta conta já está integralmente paga.");return;}
 const sources=[
  ...state.accounts.filter(account=>account.type!=="credit").map(account=>({value:"account:"+account.id,label:"Conta · "+account.name})),
  ...state.creditCards.filter(card=>card.active!==false).map(card=>({value:"card:"+card.id,label:"Cartão · "+card.name}))
 ];
 const options=sources.map(item=>'<option value="'+esc(item.value)+'">'+esc(item.label)+'</option>').join("");
 const mounted=mountModalShell({
  backdropId:"utility-payment-modal",dialogId:"utility-payment-form",closeId:"utility-payment-close",
  title:"Pagamento da conta doméstica",titleId:"utility-payment-heading",
  description:(bill.provider??bill.name??bill.utility??"Conta")+" · Total "+money(total)+" · Já pago "+money(paid)+" · Em aberto "+money(remaining),
  dialogTag:"form",dialogClass:"utility-payment-dialog",density:"compact",
  body:modalFields('<label>Valor a pagar (R$)<input name="amount" type="number" min="0.01" max="'+(remaining/100).toFixed(2)+'" step="0.01" value="'+(remaining/100).toFixed(2)+'" required></label><label>Forma de pagamento<select name="source" required>'+options+'</select></label><label>Data do pagamento<input name="date" type="date" value="'+currentLocalISODate()+'" required></label>'),
  footer:'<p class="form-error" id="utility-payment-error" role="alert" aria-live="polite"></p><button type="submit" class="primary-button block">Confirmar pagamento</button>'
 });
 mounted.dialog.onsubmit=event=>{event.preventDefault();try{const v=Object.fromEntries(new FormData(mounted.dialog).entries());const [kind,id]=v.source.split(":");state=recordUtilityBillPayment(state,billId,{amountCents:toCents(v.amount),date:v.date,accountId:kind==="account"?id:null,cardId:kind==="card"?id:null});mounted.close();save();render();}catch(error){mounted.dialog.querySelector("#utility-payment-error").textContent=error.message;}};
}function openMeterReadingForm(){
 const bills=state.financialWorkspace?.utilityBills??[];
 const billOptions='<option value="">Sem factura associada</option>'+bills.map(item=>'<option value="'+esc(item.id)+'">'+esc(item.provider??item.utility)+' · '+esc(item.referenceMonth??item.dueDate??"")+'</option>').join("");
 const fields=
  '<label>Serviço<select name="utility"><option value="water">Água</option><option value="electricity">Energia</option><option value="gas">Gás</option></select></label>'+
  '<label>Identificador do contador<input name="meterId" value="principal" required></label>'+
  '<label>Leitura actual<input name="readingValue" type="number" min="0" step="any" required></label>'+
  '<label>Data da leitura<input name="readingDate" type="date" value="'+currentLocalISODate()+'" required></label>'+
  '<label>Unidade<select name="unit" required>'+MEASUREMENT_UNIT_OPTIONS.filter(([value])=>["m³","kwh","l"].includes(value)).map(([value,label])=>'<option value="'+esc(value)+'"'+(value==="m³"?" selected":"")+'>'+esc(label)+'</option>').join("")+'</select></label>'+
  '<label>Preço por unidade (R$)<input name="unitPrice" type="number" min="0" step="0.0001"></label>'+
  '<label>Encargos fixos (R$)<input name="fixedCharges" type="number" min="0" step="0.01" value="0"></label>'+
  '<label>Factura associada<select name="billId">'+billOptions+'</select></label>'+
  '<label>Consumo facturado (opcional)<input name="billedConsumption" type="number" min="0" step="any"></label>';
 const mounted=mountModalShell({
  backdropId:"meter-modal",dialogId:"meter-form",closeId:"meter-close",
  title:"Registar leitura do contador",titleId:"meter-heading",
  dialogTag:"form",dialogClass:"meter-reading-dialog",density:"wide",
  body:modalFields(fields),
  footer:'<p class="form-error" id="meter-error" role="alert" aria-live="polite"></p><button type="submit" class="primary-button block">Guardar leitura</button>'
 });
 mounted.dialog.onsubmit=event=>{
  event.preventDefault();
  try{
   const v=Object.fromEntries(new FormData(mounted.dialog).entries());
   state=recordMeterReading(state,{utility:v.utility,meterId:v.meterId,readingValue:Number(v.readingValue),readingDate:v.readingDate,unit:v.unit,unitPriceCents:v.unitPrice===""?null:Math.round(Number(v.unitPrice)*100),fixedChargesCents:toCents(v.fixedCharges||"0"),billId:v.billId||null});
   const savedReading=state.result;
   if(v.billId){
    const bill=(state.financialWorkspace?.utilityBills??[]).find(item=>item.id===v.billId);
    state=reconcileUtilityBillToMeter(state,v.billId,savedReading.id,{billedConsumption:v.billedConsumption===""?null:Number(v.billedConsumption),billedAmountCents:Number(bill?.actualAmountCents??bill?.amountCents??0),toleranceCents:100});
   }
   delete state.result;mounted.close();save();render();
  }catch(error){mounted.dialog.querySelector("#meter-error").textContent=error.message;}
 };

}
function inventoryQuantityField(label,name,unit,options={}){
 const key=name==="minimum"?"minimumQuantity":"quantity";
 const required=options.required?" required":"";
 const value=options.value??"";
 const field=resolveFieldControl({key,label,type:"number"}, {hasUnit:true,unitValue:unit});
 const minimum=Number.isFinite(field.min)?field.min:(name==="minimum"?0:0.001);
 const step=field.step??"any";
 return '<label data-quantity-field="'+name+'">'+esc(label)+'<input name="'+name+'" type="number" min="'+minimum+'" step="'+step+'"'+
  (value!==""?' value="'+esc(value)+'"':"")+(options.required?" required":"")+'></label>';
}
function normaliseInventoryQuantity(raw,name,label,unit){
 const key=name==="minimum"?"minimumQuantity":"quantity";
 const field=resolveFieldControl({
  key,label,type:"number",required:name!=="minimum",
  ...(name==="minimum"?{min:0}:{})
 },{hasUnit:true,unitValue:unit});
 const normalizedRaw=name==="minimum"&&String(raw??"").trim()===""?"0":raw;
 return normalizeFieldValue(field,normalizedRaw,{hasUnit:true,unitValue:unit});
}
function bindInventoryUnitQuantities(form,products,fields,productKey="id"){
 const productInput=form.elements.namedItem("productId");
 if(!productInput)return;
 productInput.addEventListener("change",()=>{
  const product=products.find(item=>item[productKey]===productInput.value);
  if(!product)return;
  for(const field of fields){
   const wrapper=form.querySelector('[data-quantity-field="'+field.name+'"]');
   const input=form.elements.namedItem(field.name);
   if(!wrapper||!input)continue;
   const markup=inventoryQuantityField(field.label,field.name,product.unit??"unit",{
    required:field.required,
    value:input.value
   });
   wrapper.insertAdjacentHTML("beforebegin",markup);
   wrapper.remove();
  }
 });
}
function openInventoryBatchForm(){
 const products=state.financialWorkspace?.marketProducts??[];
 const accounts=state.accounts.filter(item=>item.type!=="credit");
 if(!products.length||!accounts.length){notify("Cadastre um produto e uma conta de pagamento antes de receber lotes.");return;}
 const productOptions=products.map(item=>'<option value="'+esc(item.id)+'">'+esc(item.name)+'</option>').join("");
 const accountOptions=accounts.map(item=>'<option value="'+esc(item.id)+'">'+esc(item.name)+'</option>').join("");
 const fields=
  '<label>Produto<select name="productId">'+productOptions+'</select></label>'+
  '<label>Código do lote<input name="batchCode" required></label>'+
  inventoryQuantityField("Quantidade recebida","quantity",products[0]?.unit??"unit",{required:true})+
  '<label>Data de recebimento<input name="receivedDate" type="date" value="'+currentLocalISODate()+'" required></label>'+
  '<label>Data de validade<input name="expiryDate" type="date" required></label>'+
  '<label>Custo unitário (R$)<input name="unitCost" type="number" min="0" step="0.01" required></label>'+
  '<label>Loja<input name="store"></label>'+
  inventoryQuantityField("Stock mínimo","minimum",products[0]?.unit??"unit",{value:"0"})+
  '<label>Conta de pagamento<select name="accountId">'+accountOptions+'</select></label>';
 const mounted=mountModalShell({
  backdropId:"batch-modal",dialogId:"batch-form",closeId:"batch-close",
  title:"Receber lote de inventário",titleId:"batch-heading",
  dialogTag:"form",dialogClass:"inventory-batch-dialog",density:"wide",
  body:modalFields(fields),
  footer:'<p class="form-error" id="batch-error" role="alert" aria-live="polite"></p><button type="submit" class="primary-button block">Guardar lote e despesa</button>'
 });
 bindInventoryUnitQuantities(mounted.dialog,products,[{name:"quantity",label:"Quantidade recebida",required:true},{name:"minimum",label:"Stock mínimo",required:false}]);
mounted.dialog.onsubmit=event=>{
  event.preventDefault();
  try{
   const v=Object.fromEntries(new FormData(mounted.dialog).entries());
   const product=products.find(item=>item.id===v.productId);
   if(!product)throw new Error("Seleccione um produto válido.");
   state=receiveInventoryBatch(state,{productId:product.id,productName:product.name,batchCode:v.batchCode,quantity:normaliseInventoryQuantity(v.quantity,"quantity","Quantidade recebida",product.unit??"unit"),unit:product.unit??"un",receivedDate:v.receivedDate,expiryDate:v.expiryDate,unitCostCents:toCents(v.unitCost),store:v.store,accountId:v.accountId,minimumQuantity:normaliseInventoryQuantity(v.minimum??"0","minimum","Stock mínimo",product.unit??"unit")});
   delete state.result;mounted.close();save();render();
  }catch(error){mounted.dialog.querySelector("#batch-error").textContent=error.message;}
 };
}function openInventoryConsumptionForm(){
 const products=[...new Map((state.financialWorkspace?.inventoryBatches??[]).filter(item=>item.quantityRemaining>0).map(item=>[item.productId,item])).values()];
 if(!products.length){notify("Não há lotes com stock disponível.");return;}
 const options=products.map(item=>'<option value="'+esc(item.productId)+'">'+esc(item.productName)+'</option>').join("");
 const mounted=mountModalShell({
  backdropId:"consume-modal",dialogId:"consume-form",closeId:"consume-close",
  title:"Consumir inventário",titleId:"consume-heading",
  dialogTag:"form",dialogClass:"inventory-consumption-dialog",density:"compact",
  body:modalFields(
   '<label>Produto<select name="productId">'+options+'</select></label>'+
   inventoryQuantityField("Quantidade a consumir","quantity",products[0]?.unit??"unit",{required:true})+
   '<label>Data de consumo<input name="date" type="date" value="'+currentLocalISODate()+'" required></label>'
  ),
  footer:'<p class="form-error" id="consume-error" role="alert" aria-live="polite"></p><button type="submit" class="primary-button block">Consumir pelo lote mais próximo da validade</button>'
 });
 bindInventoryUnitQuantities(mounted.dialog,products,[{name:"quantity",label:"Quantidade a consumir",required:true}],"productId");
mounted.dialog.onsubmit=event=>{event.preventDefault();try{const v=Object.fromEntries(new FormData(mounted.dialog).entries());state=consumeInventoryFEFO(state,{productId:v.productId,quantity:normaliseInventoryQuantity(v.quantity,"quantity","Quantidade a consumir",products.find(item=>item.productId===v.productId)?.unit??"unit"),date:v.date});delete state.result;mounted.close();save();render();}catch(error){mounted.dialog.querySelector("#consume-error").textContent=error.message;}};
}function openTransactionAuditForm(transactionId,mode){
 const tx=state.transactions.find(item=>item.id===transactionId);if(!tx)return;
 const editing=mode==="edit";
 const fields=(editing?'<label>Descrição<input name="description" value="'+esc(tx.description)+'" required></label><label>Valor (R$)<input name="amount" type="number" min="0.01" step="0.01" value="'+(tx.amountCents/100).toFixed(2)+'" required></label>':"")+
  '<label>Motivo obrigatório<textarea name="reason" minlength="3" required></textarea></label>';
 const mounted=mountModalShell({
  backdropId:"transaction-audit-modal",dialogId:"transaction-audit-form",closeId:"transaction-audit-close",
  title:editing?"Editar movimentação":"Reverter movimentação",titleId:"transaction-audit-heading",
  description:tx.description+" · "+money(tx.amountCents),
  dialogTag:"form",dialogClass:"transaction-audit-dialog",density:editing?"standard":"compact",
  body:modalFields((editing?"":'<p class="sp-modal-context">O registo será cancelado no saldo, mas permanecerá no histórico com a respectiva justificação.</p>')+fields),
  footer:'<p class="form-error" id="transaction-audit-error" role="alert" aria-live="polite"></p><button type="submit" class="primary-button block">'+(editing?"Guardar substituição auditada":"Confirmar reversão")+'</button>'
 });
 mounted.dialog.onsubmit=event=>{event.preventDefault();try{const v=Object.fromEntries(new FormData(mounted.dialog).entries());state=editing?editTransactionWithAudit(state,transactionId,{description:v.description,amountCents:toCents(v.amount)},v.reason):reverseTransactionWithAudit(state,transactionId,v.reason);mounted.close();save();render();}catch(error){mounted.dialog.querySelector("#transaction-audit-error").textContent=error.message;}};
}function openStockMovementForm(movement){
 const products=state.financialWorkspace.marketProducts??[];
 const accounts=state.accounts.filter(account=>account.type!=="credit");
 if(!products.length){notify("Cadastre primeiro um produto no Catálogo de produtos.");return;}
 const productOptions=products.map(product=>'<option value="'+esc(product.id)+'">'+esc(product.name)+'</option>').join("");
 const accountOptions=accounts.map(account=>'<option value="'+esc(account.id)+'">'+esc(account.name)+'</option>').join("");
 const purchase=movement==="purchase";
 const fields=
  '<label>Produto<select name="productId">'+productOptions+'</select></label>'+
  inventoryQuantityField("Quantidade","quantity",products[0]?.unit??"unit",{required:true})+
  inventoryQuantityField("Stock mínimo","minimum",products[0]?.unit??"unit",{value:"0"})+
  '<label>Data<input name="date" type="date" value="'+currentLocalISODate()+'" required></label>'+
  (purchase?'<label>Preço unitário (R$)<input name="price" type="number" min="0.01" step="0.01" required></label><label>Loja<input name="store"></label><label>Conta de pagamento<select name="accountId">'+accountOptions+'</select></label>':"");
 const mounted=mountModalShell({
  backdropId:"stock-modal",dialogId:"stock-form",closeId:"stock-close",
  title:purchase?"Registar abastecimento":"Registar consumo",titleId:"stock-heading",
  dialogTag:"form",dialogClass:"stock-movement-dialog",density:modalDensity(purchase?7:4),
  body:modalFields(fields),
  footer:'<p class="form-error" id="stock-error" role="alert" aria-live="polite"></p><button type="submit" class="primary-button block">Guardar movimento</button>'
 });
 bindInventoryUnitQuantities(mounted.dialog,products,[{name:"quantity",label:"Quantidade",required:true},{name:"minimum",label:"Stock mínimo",required:false}]);
mounted.dialog.onsubmit=event=>{event.preventDefault();try{const v=Object.fromEntries(new FormData(mounted.dialog).entries());const product=products.find(item=>item.id===v.productId);if(!product)throw new Error("Seleccione um produto válido.");state=recordStockMovement(state,{productId:product.id,productName:product.name,quantity:normaliseInventoryQuantity(v.quantity,"quantity","Quantidade",product.unit??"unit"),movement,minimumQuantity:normaliseInventoryQuantity(v.minimum??"0","minimum","Stock mínimo",product.unit??"unit"),unit:product.unit,date:v.date,unitPriceCents:purchase?toCents(v.price):null,store:v.store??"",accountId:v.accountId??null});mounted.close();save();render();}catch(error){mounted.dialog.querySelector("#stock-error").textContent=error.message;}};
}function openInstallmentPlanForm(cardId){
 const card=state.creditCards.find(item=>item.id===cardId);if(!card)return;
 const mounted=mountModalShell({
  backdropId:"installment-modal",dialogId:"installment-form",closeId:"installment-close",
  title:"Parcelar compra",titleId:"installment-heading",
  description:card.name+" · limite "+money(card.limitCents),
  dialogTag:"form",dialogClass:"installment-plan-dialog",density:"standard",
  body:modalFields('<label>Descrição<input name="description" required></label><label>Valor total (R$)<input name="total" type="number" min="0.01" step="0.01" required></label><label>Número de parcelas<input name="count" type="number" min="2" max="60" step="1" value="3" required></label><label>Juros simples ao mês (%)<input name="interest" type="number" min="0" max="100" step="0.01" value="0"></label><label>Vencimento da primeira parcela<input name="date" type="date" value="'+currentLocalISODate()+'" required></label>'),
  footer:'<p class="form-error" id="installment-error" role="alert" aria-live="polite"></p><button type="submit" class="primary-button block">Criar plano de parcelas</button>'
 });
 mounted.dialog.onsubmit=event=>{event.preventDefault();try{const v=Object.fromEntries(new FormData(mounted.dialog).entries());state=createInstallmentPlan(state,{cardId,description:v.description,totalCents:toCents(v.total),installmentCount:Number(v.count),monthlyInterestPercent:Number(v.interest),firstDueDate:v.date});mounted.close();save();render();}catch(error){mounted.dialog.querySelector("#installment-error").textContent=error.message;}};
}function runForecast(){
 const intelligence=buildFinancialIntelligence(state,{
  asOf:currentLocalISODate(),
  month,
  forecastMonths:Number($("#forecast-horizon")?.value??state.financialWorkspace?.settings?.forecastMonths??6),
  incomePercent:Number($("#forecast-income")?.value??0),
  expensePercent:Number($("#forecast-expense")?.value??0)
 });
 const result=intelligence.forecast;
 const rows=result.projection.map(row=>'<tr><td>'+esc(row.month)+'</td><td class="right">'+money(row.incomeCents)+'</td><td class="right">'+money(row.expenseCents)+'</td><td class="right">'+money(row.netCents)+'</td><td class="right">'+money(row.projectedBalanceCents)+'</td></tr>');
 const sourceLabels={"pending-transaction":"Pending ledger entry","income-occurrence":"Expected receipt","recurrence-rule":"Recurring rule","commitment":"Open commitment","income-source":"Regular income source","liability-minimum-payment":"Loan minimum payment","subscription":"Subscription"};
 const scheduled=result.scheduledEvents.slice(0,8).map(event=>'<div class="data-row"><span>'+esc(event.date)+' · '+esc(event.label)+'<small>'+esc(sourceLabels[event.source]??"Scheduled entry")+(event.overdue?' · overdue':'')+'</small></span><b>'+money(event.amountCents)+'</b></div>').join("");
 const sources=Object.entries(result.scheduleSourceCounts??{}).map(([source,count])=>count+' '+source).join(" · ");
 $("#forecast-result").innerHTML=
  '<div class="workspace-result-metrics"><span>Rendimento-base médio <b>'+money(result.averageIncomeCents)+'</b></span><span>Despesa-base média <b>'+money(result.averageExpenseCents)+'</b></span><span>Eventos programados <b>'+result.scheduledEventCount+'</b></span><span>Saldo final <b>'+money(result.finalBalanceCents)+'</b></span></div>'+
  '<div class="table-wrap"><table><thead><tr><th>Mês</th><th class="right">Entradas</th><th class="right">Saídas</th><th class="right">Resultado</th><th class="right">Saldo projectado</th></tr></thead><tbody>'+rows.join("")+'</tbody></table></div>'+
  '<small>Base de rendimento: '+(result.incomeBasis==="profile"?"referência do perfil":"histórico confirmado")+' · Confiança: '+(result.confidence==="moderate"?"moderada":result.confidence==="low"?"baixa":"insuficiente")+' · '+result.sampleMonths+' meses de referência. A previsão junta o histórico com lançamentos pendentes, ocorrências de rendimento, fontes regulares, recorrências e compromissos em aberto. Transferências internas não alteram a posição combinada.'+(sources?' Fontes programadas: '+esc(sources)+'.':'')+'</small>'+
  '<section class="forecast-known-events"><h3>Movimentos já conhecidos</h3>'+(scheduled||'<p class="muted">Não existem movimentos futuros registados para este horizonte.</p>')+'</section>';
}

function openRecordPicker(moduleId){
 const panels=WORKSPACE_PANELS[moduleId]??[];
 const coreActions={
  vault:[["Add account","vault"],["Add credit card","credit-assets"],["Add asset","asset"]],
  "credit-assets":[["Add credit card","credit-assets"],["Add asset","asset"]],
  cashflow:[["New transaction","cashflow"]],
  budget:[["Create budget","budget"]],
  commitments:[["Add payment","commitments"]],
  calendar:[["Add payment","commitments"],["Add expected income","occasional-income"]],
  "occasional-income":[["Record expected income","occasional-income"]],
  routines:[["Add recurring rule","routines"]],
  "goals-projects":[["Create savings goal","goals-projects"],["Create project","project"]],
  "income-work":[["Add income source","income-work"]],
  "financial-protection":[["Add protection plan","financial-protection"]],
  shopping:[["Create shopping list","shopping"]]
 }[moduleId]??[];
 if(!panels.length&&!coreActions.length){notify("No additional record types are available in this area.");return;}
 const coreMarkup=coreActions.map(([label,action])=>'<button type="button" class="record-picker-option" data-record-picker-action="'+esc(action)+'"><span><strong>'+esc(label)+'</strong><small>Primary financial record</small></span><b aria-hidden="true">＋</b></button>').join("");
 const options=panels.map(panel=>{
  const collection="workspace."+String(panel.collection||"").replace(/^workspace\./,"");
  return '<button type="button" class="record-picker-option" data-workspace-add="'+esc(collection)+'" data-record-picker-collection="'+esc(collection)+'"><span><strong>'+esc(panel.title)+'</strong><small>'+esc(panel.description||"")+'</small></span><b aria-hidden="true">＋</b></button>';
 }).join("");
 const mounted=mountModalShell({
  backdropId:"record-picker-modal",dialogId:"record-picker-dialog",closeId:"record-picker-close",
  title:"New record",titleId:"record-picker-title",
  description:"Choose the type of information you want to add.",
  descriptionId:"record-picker-description",dialogTag:"section",
  dialogClass:"workspace-dialog record-picker-dialog",density:"compact",
  body:(coreMarkup?'<div class="record-picker-options record-picker-core">'+coreMarkup+'</div><p class="record-picker-divider">Additional record types</p>':"")+'<label class="record-picker-search"><span>Find a record type</span><input type="search" data-writing-exempt="true" data-record-picker-search placeholder="Search accounts, goals, payments…"></label><div class="record-picker-options">'+options+'</div>'
 });
 const search=mounted.dialog.querySelector("[data-record-picker-search]");
 const choices=[...mounted.dialog.querySelectorAll(".record-picker-option")];
 search?.addEventListener("input",()=>{
  const query=search.value.trim().toLocaleLowerCase();
  choices.forEach(button=>{button.hidden=!button.textContent.toLocaleLowerCase().includes(query);});
 });
 mounted.dialog.querySelectorAll("[data-record-picker-action]").forEach(button=>button.addEventListener("click",()=>{
  const action=button.dataset.recordPickerAction;
  mounted.close();
  openForm(action);
 }));
 mounted.dialog.querySelectorAll("[data-record-picker-collection]").forEach(button=>button.addEventListener("click",()=>{
  const collection=button.dataset.recordPickerCollection;
  mounted.close();
  openWorkspaceForm(collection);
 }));
 search?.focus({preventScroll:true});
}

function wireWorkspaceActions(){
 view.querySelectorAll("[data-open-record-picker]").forEach(button=>button.addEventListener("click",()=>openRecordPicker(button.dataset.openRecordPicker)));
 view.querySelectorAll("[data-workspace-add]").forEach(button=>button.addEventListener("click",()=>openWorkspaceForm(button.dataset.workspaceAdd)));
 view.querySelectorAll("[data-workspace-edit]").forEach(button=>button.addEventListener("click",()=>openWorkspaceForm(button.dataset.workspaceEdit,button.dataset.recordId)));
 view.querySelectorAll("[data-workspace-delete]").forEach(button=>button.addEventListener("click",()=>openWorkspaceDelete(button.dataset.workspaceDelete,button.dataset.recordId)));
 view.querySelectorAll("[data-utility-pay]").forEach(button=>button.addEventListener("click",()=>openUtilityPaymentForm(button.dataset.utilityPay)));
 view.querySelector("[data-record-meter]")?.addEventListener("click",openMeterReadingForm);
 view.querySelector("[data-rollover-bills]")?.addEventListener("click",()=>{try{const result=rolloverOverdueUtilityBills(state,currentLocalISODate());state=result;delete state.result;save();render();}catch(error){$("#meter-action-result").textContent=error.message;}});
 view.querySelectorAll("[data-apply-card-charges]").forEach(button=>button.addEventListener("click",()=>{try{state=applyCardFinanceCharges(state,button.dataset.applyCardCharges,currentLocalISODate());delete state.result;save();render();}catch(error){notify(error.message);}}));
 view.querySelector("[data-receive-batch]")?.addEventListener("click",openInventoryBatchForm);
 view.querySelector("[data-consume-batch]")?.addEventListener("click",openInventoryConsumptionForm);
 view.querySelectorAll("[data-reverse-transaction]").forEach(button=>button.addEventListener("click",()=>openTransactionAuditForm(button.dataset.reverseTransaction,"reverse")));
 view.querySelectorAll("[data-edit-transaction]").forEach(button=>button.addEventListener("click",()=>openTransactionAuditForm(button.dataset.editTransaction,"edit")));
 view.querySelector("[data-calculate-forecast]")?.addEventListener("click",()=>{try{runForecast();}catch(error){$("#forecast-result").textContent=error.message;}});
 const scenarioSelect=$("#forecast-scenario");scenarioSelect?.addEventListener("change",()=>{const assumptions=state.financialWorkspace?.budgetScenarioAssumptions?.[scenarioSelect.value]??{incomePercent:0,variablePercent:0};$("#forecast-income").value=Number(assumptions.incomePercent??0);$("#forecast-expense").value=Number(assumptions.variablePercent??0);});
 view.querySelectorAll("[data-project-expense]").forEach(button=>button.addEventListener("click",()=>openProjectExpenseForm(button.dataset.projectExpense)));
 view.querySelectorAll("[data-revalue-asset]").forEach(button=>button.addEventListener("click",()=>openAssetRevaluationForm(button.dataset.revalueAsset)));
 view.querySelector("[data-generate-due-recurrences]")?.addEventListener("click",()=>{try{const throughDate=$("#recurrence-through-date").value;state=generateAllDueRecurrences(state,throughDate);save();$("#recurrence-generation-result").textContent=state.result.generated+" ocorrência(s) pendente(s) gerada(s).";}catch(error){$("#recurrence-generation-result").textContent=error.message;}});
 view.querySelector("[data-stock-purchase]")?.addEventListener("click",()=>openStockMovementForm("purchase"));
 view.querySelector("[data-stock-consumption]")?.addEventListener("click",()=>openStockMovementForm("consumption"));
 view.querySelector("[data-simulate-debt]")?.addEventListener("click",()=>{try{
  const extraRaw=$("#debt-extra-payment")?.value??"0";
  const debtPortfolio=buildFinancialIntelligence(state,{
   asOf:currentLocalISODate(),
   month,
   forecastMonths:state.financialWorkspace?.settings?.forecastMonths??6
  }).debtPortfolio;
  const result=simulateDebtAmortization(debtPortfolio,{extraMonthlyCents:toCents(extraRaw),strategy:$("#debt-strategy")?.value??"avalanche"});
  const debtRows=result.debts.map(debt=>'<tr><td><strong>'+esc(debt.name)+'</strong><small>'+esc(debt.typeLabel??"")+'</small></td><td class="right">'+money(debt.interestPaidCents)+'</td><td class="right">'+(debt.paidOffMonth??"Não quitada")+'</td></tr>').join("");
  $("#debt-simulation-result").innerHTML='<div class="workspace-result-metrics"><span>Prazo <b>'+result.months+' meses</b></span><span>Juros estimados <b>'+money(result.totalInterestCents)+'</b></span><span>Total pago <b>'+money(result.totalPaidCents)+'</b></span></div><div class="table-wrap"><table><thead><tr><th>Dívida</th><th class="right">Juros pagos</th><th class="right">Quitação</th></tr></thead><tbody>'+debtRows+'</tbody></table></div><small>'+(result.paidOff?'Todas as dívidas são quitadas dentro do horizonte.':'A simulação atingiu o limite de 600 meses ou não encontrou amortização líquida. Reveja as taxas e pagamentos mínimos.')+' Simulação informativa; os saldos reais não foram alterados.</small>';
 }catch(error){$("#debt-simulation-result").textContent=error.message;}});
 view.querySelectorAll("[data-installment-card]").forEach(button=>button.addEventListener("click",()=>openInstallmentPlanForm(button.dataset.installmentCard)));
 view.querySelectorAll("[data-toggle-card]").forEach(button=>button.addEventListener("click",()=>{try{state=setCreditCardActive(state,button.dataset.toggleCard,button.dataset.active==="true");save();render();}catch(error){notify(error.message);}}));

}

function renderEnvironmentSettings(){
 const language=getInterfaceLanguage();
 return '<section class="global-settings environment-settings"><header><p class="eyebrow">LANGUAGE & CURRENCY</p><h2>Your regional preferences</h2><p>Choose the interface language and financial profile independently. Currency profiles remain separate.</p></header><form id="environment-settings-form" class="global-settings-grid"><label>Interface language<select name="language"><option value="en-CA"'+(language==="en-CA"?" selected":"")+'>English (Canada)</option><option value="pt-BR"'+(language==="pt-BR"?" selected":"")+'>Português (Brasil)</option><option value="es-AR"'+(language==="es-AR"?" selected":"")+' >Español (Argentina)</option></select></label><label>Financial profile<select name="currency"><option value="BRL"'+(activeCurrency==="BRL"?" selected":"")+'>Brazilian real (BRL)</option><option value="CAD"'+(activeCurrency==="CAD"?" selected":"")+'>Canadian dollar (CAD)</option></select></label><div class="global-settings-actions"><p>Changing the language only changes the interface. Changing currency switches to a separate financial profile. Your records are never converted or merged.</p><button class="primary-button" type="submit">Apply and reload</button></div></form></section>';
}
function renderGlobalSettings(){
 const settings=readFinancialProfile(state);
 const currencySymbol=activeCurrency==="CAD"?"CA$":"R$";
 const options=(items,value)=>{const current=settings[value];const defined=current!==undefined&&current!==null&&current!=="";return (defined?"":'<option value="" selected>Não definido</option>')+items.map(([key,label])=>'<option value="'+key+'"'+(String(current??"")===key?" selected":"")+'>'+label+'</option>').join("");};
 return '<section class="global-settings"><header><p class="eyebrow">PERFIL FINANCEIRO GLOBAL</p><h2>Configuração central</h2><p>Estas premissas alimentam previsões, limites, alertas e planeamento nos restantes módulos. Altere-as quando a sua situação mudar.</p></header><form id="global-profile-form" class="global-settings-grid"><label>Situação actual<select name="employmentStatus">'+options([["employed","Empregado"],["self-employed","Trabalhador por conta própria"],["unemployed","Desempregado"],["student","Estudante"],["retired","Aposentado"],["mixed","Mais de uma situação"],["unknown","Ainda não definida"]],"employmentStatus")+'</select></label><label>Tipo de trabalho principal<select name="employmentType">'+options(EMPLOYMENT_TYPES,"employmentType")+'</select></label><label>Periodicidade de rendimento<select name="incomeFrequency">'+options([["weekly","Semanal"],["biweekly","Quinzenal"],["monthly","Mensal"],["variable","Variável"],["irregular","Irregular"]],"incomeFrequency")+'</select></label><label>Net monthly reference income ('+currencySymbol+')<input name="referenceNetIncome" type="number" min="0" step="0.01" inputmode="decimal" value="'+(settings.referenceNetIncomeCents==null?"":(Number(settings.referenceNetIncomeCents)/100).toFixed(2))+'" placeholder="0,00"></label><label>Estabilidade do rendimento<select name="incomeStability">'+options([["stable","Estável"],["variable","Variável"],["seasonal","Sazonal"],["uncertain","Incerta"],["none","Sem rendimento actualmente"]],"incomeStability")+'</select></label><label>Pessoas sustentadas pelo orçamento<select name="householdSize">'+options(Array.from({length:10},(_,i)=>[String(i+1),String(i+1)+(i===0?" pessoa":" pessoas")]),"householdSize")+'</select></label><label>Disciplina financeira<select name="discipline">'+options(DISCIPLINE_MODES,"discipline")+'</select></label><label>Modo de situação financeira<select name="financialMode">'+options([["normal","Normal"],["tight","Orçamento apertado"],["recovery","Recuperação de dívidas"],["emergency","Emergência / contenção"],["transition","Transição de trabalho ou renda"]],"financialMode")+'</select></label><label>Horizonte das previsões<select name="forecastMonths">'+options([["3","3 meses"],["6","6 meses"],["12","12 meses"],["18","18 meses"],["24","24 meses"]],"forecastMonths")+'</select></label><label>Meta inicial de reserva<select name="emergencyMonths">'+options([["1","1 mês"],["2","2 meses"],["3","3 meses"],["6","6 meses"],["9","9 meses"],["12","12 meses"]],"emergencyMonths")+'</select></label><div class="global-settings-actions"><p>Não precisa preencher tudo imediatamente. Valores desconhecidos devem permanecer indefinidos, não estimados pelo sistema.</p><button class="primary-button" type="submit">Guardar configuração global</button></div></form></section>';
}

function renderStatementPage(){
 const ledger=selectFinancialProfileLedger(state).transactions??[];
 const periodRows=ledger.filter(item=>String(item.date||"").startsWith(month));
 const confirmed=periodRows.filter(item=>item.status==="confirmed"&&item.type!=="transfer");
 const total=items=>items.reduce((sum,item)=>sum+(Number.isSafeInteger(item.amountCents)?item.amountCents:0),0);
 const income=total(confirmed.filter(item=>item.type==="income"));
 const expense=total(confirmed.filter(item=>item.type==="expense"));
 const filtered=periodRows.filter(item=>{
  if(statementFilter==="income")return item.type==="income";
  if(statementFilter==="expense")return item.type==="expense";
  if(statementFilter==="transfer")return item.type==="transfer";
  if(statementFilter==="pending")return item.status==="pending";
  return true;
 }).sort((left,right)=>String(right.date||"").localeCompare(String(left.date||""))||String(right.createdAt||"").localeCompare(String(left.createdAt||"")));
 const accountById=new Map((state.accounts??[]).map(account=>[account.id,account.name]));
 const rows=filtered.map(item=>{
  const category=TRANSACTION_CATEGORIES.find(([key])=>key===item.categoryId)?.[1];
  const label=item.description||category||(item.type==="transfer"?"Transferência entre contas":"Movimentação financeira");
  const date=isISODate(item.date)?new Date(item.date+"T12:00:00").toLocaleDateString(getInterfaceLanguage(),{day:"2-digit",month:"short",year:"numeric"}):"Data não informada";
  const type=item.type==="income"?"Receita":item.type==="expense"?"Despesa":"Transferência";
  const stateLabel=item.status==="confirmed"?"Confirmada":item.status==="pending"?"Pendente":item.status==="reversed"?"Revertida":String(item.status||"Sem estado");
  const sign=item.type==="income"?"+":item.type==="expense"?"−":"";
  const account=accountById.get(item.accountId)||"Conta não identificada";
  const tone=item.type==="income"?"is-income":item.type==="expense"?"is-expense":"is-transfer";
  const actions=item.status==="cancelled"||item.status==="reversed"?"":'<div class="bank-statement-actions">'+
   (item.status!=="reversed"?'<button type="button" data-edit-transaction="'+esc(item.id)+'">Edit</button>':"")+
   (item.status==="confirmed"?'<button type="button" class="is-danger" data-reverse-transaction="'+esc(item.id)+'">Reverse</button>':"")+
   '</div>';
  return '<article class="bank-statement-row">'+
   '<span class="bank-statement-kind '+tone+'" aria-hidden="true">'+(item.type==="income"?"↙":item.type==="expense"?"↗":"⇄")+'</span>'+
   '<span class="bank-statement-main"><strong>'+esc(label)+'</strong><small>'+esc(type)+' · '+esc(account)+' · '+esc(date)+'</small></span>'+
   '<span class="bank-statement-value"><strong class="'+tone+'">'+sign+money(item.amountCents??0)+'</strong><small>'+esc(stateLabel)+'</small></span>'+actions+'</article>';
 }).join("");
 const filters=[["all","Todas"],["income","Receitas"],["expense","Despesas"],["transfer","Transferências"],["pending","Pendentes"]];
 return '<section class="bank-statement-page" data-statement-page>'+
  '<header class="bank-statement-heading"><div><p class="bank-eyebrow">LIVRO FINANCEIRO</p><h2>Extrato</h2><p>Movimentações do período selecionado, separadas por estado e natureza.</p></div><button type="button" class="bank-statement-add" data-add="cashflow"><span aria-hidden="true">＋</span> Nova transação</button></header>'+
  '<nav class="moneta-context-links" aria-label="Activity tools"><button type="button" data-module="occasional-income">Income forecasts</button><button type="button" data-module="income-work">Income sources</button></nav>'+
  '<div class="bank-statement-summary"><div><span>Receitas confirmadas</span><strong class="is-income">'+money(income)+'</strong></div><div><span>Despesas confirmadas</span><strong class="is-expense">'+money(expense)+'</strong></div><div><span>Registos no período</span><strong>'+periodRows.length+'</strong></div></div>'+
  '<div class="bank-statement-toolbar"><span class="bank-eyebrow">MOVIMENTAÇÕES</span><nav aria-label="Filtrar extrato">'+filters.map(([key,label])=>'<button type="button" data-statement-filter="'+key+'" class="'+(statementFilter===key?"is-active":"")+'" aria-pressed="'+(statementFilter===key?"true":"false")+'">'+label+'</button>').join("")+'</nav></div>'+
  '<div class="bank-statement-list">'+(rows||'<div class="bank-statement-empty"><strong>Nenhuma movimentação neste filtro.</strong><span>Registos e previsões do período aparecerão aqui, sem alterar os saldos até serem confirmados.</span></div>')+'</div>'+
 '</section>';
}

function wireViewActions(){
 view.querySelectorAll("[data-add]").forEach(button=>button.onclick=()=>openForm(button.dataset.add,button.dataset.transactionType?{type:button.dataset.transactionType}:{}));
 view.querySelectorAll("[data-recommendation-add]").forEach(button=>button.onclick=()=>openForm(button.dataset.recommendationAdd));
 view.querySelectorAll("[data-recommendation-module]").forEach(button=>button.onclick=()=>navigateToModule(button.dataset.recommendationModule));
 view.querySelectorAll("[data-recommendation-dismiss]").forEach(button=>button.onclick=()=>{
  const dismissed=readStoredArray(HOME_RECOMMENDATIONS_DISMISSED_KEY);
  const id=button.dataset.recommendationDismiss;
  if(id&&!dismissed.includes(id)){dismissed.push(id);try{localStorage.setItem(HOME_RECOMMENDATIONS_DISMISSED_KEY,JSON.stringify(dismissed));}catch{}}
  render();
 });
 view.querySelectorAll("[data-quick]").forEach(button=>button.onclick=()=>openQuickAction(button.dataset.quick,button.dataset.id));
 view.querySelector("[data-add-asset]")?.addEventListener("click",()=>openForm("asset"));
 view.querySelector("[data-add-project]")?.addEventListener("click",()=>openForm("project"));
 view.querySelector("[data-expand-cards]")?.addEventListener("click",()=>{showAllCards=!showAllCards;render();});
 view.querySelector("[data-expand-accounts]")?.addEventListener("click",()=>{showAllAccounts=!showAllAccounts;render();});
 view.querySelector("[data-expand-budgets]")?.addEventListener("click",()=>{showAllBudgets=!showAllBudgets;render();});
 view.querySelectorAll("[data-hub-tab]").forEach(button=>button.addEventListener("click",()=>{hubTab=button.dataset.hubTab||"overview";render();}));
 view.querySelector("#export")?.addEventListener("click",exportFinancialBackup);
 view.querySelector("#import-file")?.addEventListener("change",importFile);
}
function updatePeriodLabel(){
 $("#month-filter").value=month;
 const monthLabel=$("#month-filter-label");
 if(monthLabel)monthLabel.textContent=new Date(month+"-01T12:00:00").toLocaleDateString(getInterfaceLanguage(),{month:"long",year:"numeric"});
}
function wireStatementActions(){
 view.querySelectorAll("[data-statement-filter]").forEach(button=>button.addEventListener("click",()=>{
  statementFilter=button.dataset.statementFilter||"all";
  render();
 }));
}

function render(){
 const displayName=state.profile?.displayName||state.profile?.name||state.settings?.profileName||"Your personal account";
 const headerGreeting=(()=>{const hour=new Date().getHours();return hour<12?"Good morning":hour<18?"Good afternoon":"Good evening";})();
 const headerName=$("#moneta-user-name");if(headerName)headerName.textContent=displayName;
 const headerGreetingNode=$("#moneta-user-greeting");if(headerGreetingNode)headerGreetingNode.textContent=headerGreeting+",";
 const notificationCount=(state.commitments??[]).filter(item=>!["paid","cancelled"].includes(item.status)&&isISODate(item.dueDate)&&item.dueDate>=currentLocalISODate()).length;
 const notificationDot=$("#moneta-notification-dot");if(notificationDot)notificationDot.hidden=notificationCount===0;
 document.body.classList.toggle("learning-mode",learningOpen);
 document.body.classList.toggle("settings-mode",settingsOpen);
 const showBankNavigation=bottomView==="start"&&!learningOpen&&!settingsOpen&&!statementOpen;
 const financeTabs=$("#moneta-finance-tabs");
 const activeBankingSection=getBankingSection(active);
 const activeFinanceSection=moreOpen?"more":(activeBankingSection?.id??"home");
 if(financeTabs)financeTabs.hidden=!showBankNavigation;
 const moreTrigger=$("[data-open-more]");
 moreTrigger?.classList.toggle("is-active",moreOpen||settingsOpen);
 financeTabs?.querySelectorAll("[data-finance-tab]").forEach(button=>{
  const selected=button.dataset.financeSection===activeFinanceSection;
  button.classList.toggle("is-active",selected);
  if(selected)button.setAttribute("aria-current","page");else button.removeAttribute("aria-current");
 });
 $("#mobile-bottom-navigation")?.querySelectorAll("[data-bottom-view]").forEach(button=>{
  const selected=button.dataset.bottomView===bottomView;
  button.classList.toggle("is-active",selected);
  if(selected)button.setAttribute("aria-current","page");else button.removeAttribute("aria-current");
 });
 const pageHeading=$(".moneta-page-heading");
 const pageKicker=$("#page-kicker");
 const pageTitle=$("#page-title");
 const pageSubtitle=$("#page-subtitle");
 const statementInHub=isBankingHubModule(active)&&active==="cashflow"&&hubTab==="statement";
 if(pageHeading)pageHeading.hidden=moreOpen||(!statementOpen&&!statementInHub&&!learningOpen&&!settingsOpen&&(active==="overview"||isBankingHubModule(active)));

 if(learningOpen){
  pageKicker.textContent="CENTRO DE APRENDIZAGEM";
  pageTitle.textContent=commandTutorial?"Tutorial guiado":"Aprender";
  pageSubtitle.textContent=commandTutorial?"Siga um percurso prático, uma etapa de cada vez.":"Guias, tutoriais e explicações para as áreas operacionais do MONETA.";
  view.innerHTML=renderTutorialModulePage();
  return;
 }
 if(settingsOpen){
  pageKicker.textContent="CONTROLES DO ESPAÇO";
  pageTitle.textContent="Configurações";
  pageSubtitle.textContent="Preferências de apresentação, idioma, moeda e perfil financeiro.";
  displayPreferences=readDisplayPreferences();
  view.innerHTML=renderSettingsPage({
   section:settingsSection,preferences:displayPreferences,
   environmentSettings:renderEnvironmentSettings(),financialProfile:renderGlobalSettings()
  });
  wireSettingsPageActions();wireSettingsForms();wireBackupActions();
  return;
 }
 if(moreOpen){
  pageKicker.textContent="YOUR MONETA";
  pageTitle.textContent="Mais";
  pageSubtitle.textContent="Ferramentas complementares, proteção e preferências do seu espaço financeiro.";
  view.innerHTML=renderMorePage();
  return;
 }
 if(statementOpen){
  pageKicker.textContent="LIVRO FINANCEIRO";
  pageTitle.textContent="Extrato";
  pageSubtitle.textContent="Consulte receitas, despesas, transferências e registos pendentes.";
  view.innerHTML=renderStatementPage();
  wireStatementActions();wireWorkspaceActions();wireViewActions();updatePeriodLabel();
  return;
 }

 pageKicker.textContent=recoveryBlocked?"RECUPERAÇÃO DO SISTEMA":(statementInHub?"FINANCIAL LEDGER":"BANCO PESSOAL");
 pageTitle.textContent=recoveryBlocked?"Recuperação":(statementInHub?"Statement":(["credit-assets","vault"].includes(active)?"Accounts":titles[active]));
 pageSubtitle.textContent=recoveryBlocked?"Os dados guardados não puderam ser validados.":(statementInHub?"Confirmed income, expenses and transfers for the selected reporting period.":(["credit-assets","vault"].includes(active)?"Bank accounts, cards, statements, transfers and recent activity, all in one place.":(MODULE_DESCRIPTIONS[active]||"O seu espaço financeiro.")));
 if(recoveryBlocked){
  view.innerHTML=panel("Recuperação necessária",'<p>'+esc(loaded.warning)+'</p><p>Importe uma cópia JSON válida para desbloquear gravações. O conteúdo original permanece no armazenamento.</p><label class="file-button">Seleccionar cópia<input id="recovery-file" type="file" accept="application/json,.json"></label>');
  $("#recovery-file").onchange=importFile;
  return;
 }
 const primaryDashboard=active==="overview"||isBankingHubModule(active);
 const recordsMode=isBankingHubModule(active)&&hubTab==="records";
 const profileLedger=selectFinancialProfileLedger(state);
 const hubContext={state,profileLedger,balances:calculateBalances(profileLedger.accounts,profileLedger.transactions,currentLocalISODate()),money,esc,month,currentDate:currentLocalISODate(),getInterfaceLanguage,cardAvailableLimit,cardStatement,cardCycleForDate,goalProgress,projectUsage,renderStatementPage,diagnoseState,buildFinancialIntelligence};
 const hubContent=recordsMode&&active==="vault"
  ? renderBankingHub(active,"records",hubContext)
  : (recordsMode
    ? renderFinancialRecords(active,{state,profileLedger,money,esc,title:titles[active]||active,getInterfaceLanguage})
    : (isBankingHubModule(active)&&active!=="budget"
      ? renderBankingHub(active,hubTab,hubContext)
      : moduleContent(active)));
 view.innerHTML=(primaryDashboard?"":renderBankingSectionNavigation(active,esc))+hubContent;
 for(const element of view.querySelectorAll("[placeholder],[aria-label],[title]")){
  for(const attribute of ["placeholder","aria-label","title"]){
   if(!element.hasAttribute(attribute))continue;
   let value=element.getAttribute(attribute);
   if(activeCurrency==="CAD")value=value.replace(/R\\$/g,"CA$");
   value=getInterfaceLanguage()==="pt-BR"?value.replace(/0\\.00/g,"0,00"):value.replace(/0,00/g,"0.00");
   element.setAttribute(attribute,value);
  }
 }
 wireWorkspaceActions();wireViewActions();if(active==="cashflow"|| (isBankingHubModule(active)&&hubTab==="statement"))wireStatementActions();updatePeriodLabel();
}
async function handleEnvironmentSettingsSubmit(event){
 event.preventDefault();
 const values=Object.fromEntries(new FormData(event.currentTarget).entries());
 const nextCurrency=values.currency==="CAD"?"CAD":"BRL";
 const nextLanguage=["pt-BR","es-AR","en-CA"].includes(values.language)?values.language:"en-CA";
 if(nextCurrency===activeCurrency&&nextLanguage===getInterfaceLanguage()){
  notify("Your settings are already up to date.");return;
 }
 await setInterfaceLanguage(nextLanguage,document);
 setActiveFinancialCurrency(nextCurrency);
 const loading=document.createElement("div");
 loading.id="profile-switch-loading";
 loading.setAttribute("role","status");
 loading.setAttribute("aria-live","polite");
 loading.innerHTML='<div class="profile-loading-spinner"></div><strong>Loading your financial workspace…</strong><span>Keeping your profiles separate.</span>';
 document.body.append(loading);
 window.setTimeout(()=>window.location.reload(),180);
}
function handleGlobalProfileSubmit(event){
 event.preventDefault();
 const values=Object.fromEntries(new FormData(event.currentTarget).entries());
 state=updateFinancialProfile(state,values);
 save();
 notify("Financial profile updated.");
 render();
}
function exportFinancialBackup(){
 const url=URL.createObjectURL(exportBackup(state));
 const anchor=document.createElement("a");
 anchor.href=url;anchor.download="moneta-financial-backup.json";anchor.click();
 URL.revokeObjectURL(url);
}
function wireSettingsForms(){
 $("#environment-settings-form")?.addEventListener("submit",handleEnvironmentSettingsSubmit);
 $("#global-profile-form")?.addEventListener("submit",handleGlobalProfileSubmit);
}
function wireSettingsPageActions(){
 view.querySelectorAll("[data-settings-section]").forEach(button=>button.addEventListener("click",()=>{
  settingsSection=button.dataset.settingsSection;render();
 }));
 view.querySelectorAll("[data-display-setting]").forEach(button=>button.addEventListener("click",()=>{
  displayPreferences=setDisplayPreference(button.dataset.displaySetting,button.dataset.displayValue,{root:document});
  render();
 }));
 view.querySelector("[data-settings-back]")?.addEventListener("click",closeSettingsPage);
}
function wireBackupActions(){
 $("#export")?.addEventListener("click",exportFinancialBackup);
 $("#import-file")?.addEventListener("change",importFile);
}
async function importFile(e){const file=e.target.files?.[0];if(!file)return;try{const raw=await file.text();const parsed=JSON.parse(raw);let restored;if([1,2,3,4].includes(parsed.schemaVersion))restored=restoreBackup(parsed);else{const preview=previewLegacyImport(parsed);restored=validateLegacyImport(preview);localStorage.setItem("financial-power.recovery-backup.v1",raw);saveState(restored);}activeCurrency=restored.settings?.currency==="CAD"?"CAD":"BRL";setActiveFinancialCurrency(activeCurrency);state=restored;recoveryBlocked=false;settingsOpen=false;save();active="administration";render();}catch(err){notify("Importação recusada: "+err.message);}}
observeWritingFields();
observeModalPageLock();
displayPreferences=readDisplayPreferences();
applyDisplayPreferences(document,displayPreferences);
$("[data-bottom-home]")?.addEventListener("click",event=>{event.preventDefault();active="overview";bottomView="start";statementOpen=false;learningOpen=false;settingsOpen=false;moreOpen=false;render();});
$("#moneta-finance-tabs").addEventListener("click",handlePrimaryNavigationClick);
$("[data-open-more]")?.addEventListener("click",openMorePage);
$("[data-open-notifications]")?.addEventListener("click",()=>navigateToHubTab("commitments","upcoming"));

$("#mobile-bottom-navigation")?.addEventListener("click",handleBottomNavigationClick);
view.addEventListener("click",handleLearningModuleClick);
view.addEventListener("input",handleLearningModuleInput);
document.addEventListener("keydown",event=>{
 if(event.key==="Escape"&&statementOpen){event.preventDefault();bottomView="start";statementOpen=false;render();$("#main-content").focus({preventScroll:true});}
});
$("#month-filter").value=month;
$("#month-filter").addEventListener("change",event=>{month=event.target.value||month;render();});
$("#today").textContent=new Intl.DateTimeFormat("en-CA",{dateStyle:"medium"}).format(new Date());
if(loaded.status==="legacy-imported"||loaded.status==="migrated")$("#storage-status").textContent="Dados migrados";
render();
