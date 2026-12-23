'use strict';
const root=document.getElementById('root');
let liveInfo=null,liveFetched=false,liveSize='mini',liveClosed=false,adminLive=null,liveShownUrl='',liveAdminMsg='';
let page='home',token='',data=null,error='',busy=false,tf='M5',histOp='all',histRange='today';
let nav=[];
let feed='copy',radarProf=null,radarTeam=[],radarAccount='',radarServer='';
const emptyData=()=>({online:false,received_at:null,state:null,deals:[]});
let followCandles=true,chartScrollLeft=0,lastCandleStale=false,chartZoom=1,chartYScale=1,chartYPan=0,chartExpanded=false,chartBoxW=0,chartBoxH=0,bbOn3=true,bbOn4=true;const BB_PERIOD=20;
const ico3d=(id,c='')=>`<svg class="icon icon-3d ${c}" aria-hidden="true" viewBox="0 0 32 32"><use href="#${id}"/></svg>`;
const readerNav=[['home','t3-home','Visão geral'],['market','t3-candles','Mercado'],['trades','t3-list','Operações'],['history','t3-clock','Histórico']];
let identity=null,authMode='reader',authBusy=false,adminUsers=[],adminMessage='',inviteResult=null,accessView='invite',copyData=null,copyMessage='';
let inviteCode=new URLSearchParams(location.hash.slice(1)).get('convite')||'';
let signupMode=new URLSearchParams(location.hash.slice(1)).get('cadastro')==='1';
let roomMode=false,copyGuide=null,copyGuideMsg='';
const isRoom=()=>roomMode||identity?.room===true;
let ssoTicket=new URLSearchParams(location.hash.slice(1)).get('sso')||'';const bootSso=!!ssoTicket;
if(ssoTicket){window.history.replaceState(null,'',location.pathname+location.search);}
// Cadastro pelo portal da Tokai (10/12/2026): com o endereço configurado (config.js), não há cadastro aqui.
const portalSignup=/^https:\/\/[^\s"'<>]+$/.test(window.TOKAI_PORTAL_SIGNUP_URL||'')?window.TOKAI_PORTAL_SIGNUP_URL:'';
if(portalSignup&&signupMode&&!inviteCode){location.replace(portalSignup);}
if(portalSignup)signupMode=false;
if(inviteCode){signupMode=false;window.history.replaceState(null,'',location.pathname+location.search);}
try{token=sessionStorage.getItem('tokai.session')||'';}catch{}
const campNav=['campeonato','crown','Campeonato'];
function updateNav(){if(identity?.role==='admin'){nav=[...readerNav,['users','users','Acessos'],campNav,isRoom()?['copyguide','t3-copy','Copy Monaxa']:['copy','t3-copy','Copy Trading'],['connect','t3-link','Conexão MT5']];return;}if(isRoom()){nav=[...readerNav,campNav,['copyguide','t3-copy','Copy Monaxa']];return;}const plan=identity?.plan_code||'signals';nav=[...(plan==='copy'?[]:readerNav),campNav,...(['copy','signals_copy'].includes(plan)?[['copy','t3-copy','Copy Trading']]:[])];}
updateNav();
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const planName=p=>p==='room'?'Trade Room':p==='copy'?'Copy':p==='signals_copy'?'Sinais + Copy':'Sinais';
const dateValue=v=>{const t=Number(v);return Number.isFinite(t)&&t>0?new Date(t).toISOString().slice(0,10):'';};
const defaultMembershipDate=()=>dateValue(Date.now()+30*24*3600000);
const membershipControls=u=>{const plan=['copy','signals_copy'].includes(u.plan_code)?u.plan_code:'signals',state=u.membership_status==='paused'?'paused':'active',until=dateValue(u.access_until),id=esc(u.id);return `<div class="membership-controls"><select id="member-plan-${id}" aria-label="Plano de ${esc(u.display_name)}" ${isRoom()?'hidden':''}>${isRoom()?'<option value="room" selected>Trade Room</option>':`<option value="signals" ${plan==='signals'?'selected':''}>Sinais</option><option value="copy" ${plan==='copy'?'selected':''}>Copy</option><option value="signals_copy" ${plan==='signals_copy'?'selected':''}>Sinais + Copy</option>`}</select><select id="member-status-${id}" aria-label="Situação da mensalidade de ${esc(u.display_name)}"><option value="active" ${state==='active'?'selected':''}>Liberado</option><option value="paused" ${state==='paused'?'selected':''}>Pausado</option></select><input id="member-until-${id}" type="date" value="${until}" aria-label="Acesso até"><div class="access-presets" aria-label="Período de acesso"><button type="button" data-access-duration="7" data-user="${id}">Teste 7d</button><button type="button" data-access-duration="30" data-user="${id}">30 dias</button><button type="button" data-access-duration="90" data-user="${id}">3 meses</button><button type="button" data-access-duration="180" data-user="${id}">6 meses</button><button type="button" data-access-duration="365" data-user="${id}">Anual</button><button type="button" data-access-duration="life" data-user="${id}">Vitalício</button></div><button class="btn membership-save" data-membership-save="${id}">Salvar</button><small>${u.plan_code?until?'Acesso até '+until:'Vitalício':'Acesso legado; escolha um período ao renovar.'}</small></div>`;};
const LOC=()=>globalThis.tokaiLang==='en'?'en-US':'pt-BR';
const num=v=>Number(v).toLocaleString(LOC(),{maximumFractionDigits:5});
const side=s=>s==='BUY'?'COMPRA':'VENDA';
const metricIco={'CONEXÃO MT5':['pulse'],'CONEXÃO':['pulse'],'STATUS':['pulse'],'XAUUSD (OURO)':['gold','k-gold'],'BID / ASK':['gold','k-gold'],'OPERAÇÕES ABERTAS':['t3-list'],'RESULTADO FLUTUANTE':['chart'],'CONTA MT5':['users'],'LIMITE DIÁRIO':['crown','k-gold'],'PERÍODO':['t3-clock']};
const metric=(t,v,s)=>{const m=metricIco[t];return `<section class="card"><h3${m?` class="k-label ${m[1]||''}"`:''}>${m?ico3d(m[0]):''}${t}</h3><div class="metric">${v}</div><div class="sub">${s}</div></section>`;};
const empty=t=>`<div class="empty">${t}</div>`;
async function api(path,body,access=token){
 const configured=/(^|\.)tokaiinvest\.jp$/.test(location.hostname)?'/api':(window.TOKAI_API_URL||'/api');
 const base=new URL(configured,window.location.origin);
 if(base.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(base.hostname))throw Error('Servidor precisa usar HTTPS.');
 const url=base.href.replace(/\/$/,'')+path;
 const result=await new Promise((resolve,reject)=>{
  const req=new XMLHttpRequest();req.open(body===undefined?'GET':'POST',url,true);req.timeout=15000;req.setRequestHeader('Content-Type','application/json');if(access)req.setRequestHeader('Authorization','Bearer '+access);
  req.onload=()=>{let payload={};try{payload=JSON.parse(req.responseText||'{}');}catch{reject(Error('Resposta inválida do servidor.'));return;}if(req.status<200||req.status>=300){const err=Error(payload.error||'Não foi possível concluir.');err.status=req.status;reject(err);return;}resolve(payload);};
  req.onerror=()=>reject(Error('Não foi possível conectar ao servidor. Verifique sua conexão e tente novamente.'));
  req.ontimeout=()=>reject(Error('O servidor demorou para responder. Tente novamente.'));
  req.send(body===undefined?null:JSON.stringify(body));
 });
 return result;
}
async function downloadCopyInstaller(agentId){
 const configured=/(^|\.)tokaiinvest\.jp$/.test(location.hostname)?'/api':(window.TOKAI_API_URL||'/api');
 const base=new URL(configured,window.location.origin);
 if(base.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(base.hostname))throw Error('Servidor precisa usar HTTPS.');
 const url=base.href.replace(/\/$/,'')+'/v1/admin/copy/installers';
 await new Promise((resolve,reject)=>{
  const req=new XMLHttpRequest();req.open('POST',url,true);req.responseType='blob';req.timeout=30000;req.setRequestHeader('Content-Type','application/json');req.setRequestHeader('Authorization','Bearer '+token);
  req.onload=async()=>{if(req.status>=200&&req.status<300){const disposition=req.getResponseHeader('Content-Disposition')||'',match=/filename="?([^";]+)"?/i.exec(disposition),name=match?.[1]||'tokai-copy-installer.zip',href=URL.createObjectURL(req.response),link=document.createElement('a');link.href=href;link.download=name;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(href),1000);resolve();return;}let message='Não foi possível gerar o pacote individual.';try{const body=JSON.parse(await req.response.text());message=body.error||message;}catch{}reject(Error(message));};
  req.onerror=()=>reject(Error('Não foi possível conectar ao servidor para gerar o pacote.'));
  req.ontimeout=()=>reject(Error('A geração do pacote demorou para responder. Tente novamente.'));
  req.send(JSON.stringify({agent_id:agentId}));
 });
}
async function downloadMonitorPackage(name,account){
 const configured=/(^|\.)tokaiinvest\.jp$/.test(location.hostname)?'/api':(window.TOKAI_API_URL||'/api');
 const base=new URL(configured,window.location.origin);
 if(base.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(base.hostname))throw Error('Servidor precisa usar HTTPS.');
 const url=base.href.replace(/\/$/,'')+'/v1/admin/monitors/package';
 await new Promise((resolve,reject)=>{
  const req=new XMLHttpRequest();req.open('POST',url,true);req.responseType='blob';req.timeout=30000;req.setRequestHeader('Content-Type','application/json');req.setRequestHeader('Authorization','Bearer '+token);
  req.onload=async()=>{if(req.status>=200&&req.status<300){const disposition=req.getResponseHeader('Content-Disposition')||'',match=/filename="?([^";]+)"?/i.exec(disposition),file=match?.[1]||'tokai-monitor.zip',href=URL.createObjectURL(req.response),link=document.createElement('a');link.href=href;link.download=file;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(href),1000);resolve();return;}let message='Não foi possível gerar o pacote do monitor.';try{message=JSON.parse(await req.response.text()).error||message;}catch{}reject(Error(message));};
  req.onerror=()=>reject(Error('Não foi possível conectar ao servidor.'));
  req.ontimeout=()=>reject(Error('A geração do pacote demorou para responder. Tente novamente.'));
  req.send(JSON.stringify({name,account}));
 });
}
const intBR=v=>new Intl.NumberFormat('pt-BR').format(Number(v)||0);
let arena={me:null,accounts:[],loaded:false,msg:'',demo:false};
window.__tokaiArenaToken=()=>token;
async function loadArena(){
 try{arena.msg='';arena.me=await api('/v1/arena/me');if(identity?.role==='admin')arena.accounts=(await api('/v1/admin/arena/accounts')).accounts;}
 catch(e){arena.msg=e.message;}
 arena.loaded=true;if(page==='campeonato')render();
}
async function downloadArenaPackage(){
 const configured=/(^|\.)tokaiinvest\.jp$/.test(location.hostname)?'/api':(window.TOKAI_API_URL||'/api');
 const base=new URL(configured,window.location.origin);
 if(base.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(base.hostname))throw Error('Servidor precisa usar HTTPS.');
 const url=base.href.replace(/\/$/,'')+'/v1/arena/package';
 await new Promise((resolve,reject)=>{
  const req=new XMLHttpRequest();req.open('POST',url,true);req.responseType='blob';req.timeout=30000;req.setRequestHeader('Content-Type','application/json');req.setRequestHeader('Authorization','Bearer '+token);
  req.onload=async()=>{if(req.status>=200&&req.status<300){const disposition=req.getResponseHeader('Content-Disposition')||'',match=/filename="?([^";]+)"?/i.exec(disposition),file=match?.[1]||'tokai-campeonato.zip',href=URL.createObjectURL(req.response),link=document.createElement('a');link.href=href;link.download=file;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(href),1000);resolve();return;}let message='Não foi possível gerar o seu pacote.';try{message=JSON.parse(await req.response.text()).error||message;}catch{}reject(Error(message));};
  req.onerror=()=>reject(Error('Não foi possível conectar ao servidor.'));
  req.ontimeout=()=>reject(Error('A geração do pacote demorou para responder. Tente novamente.'));
  req.send('{}');
 });
}
const arenaWhen=ms=>ms?new Date(Number(ms)).toLocaleString('pt-BR',{timeZone:'Asia/Tokyo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})+' JST':'—';
const arenaStatus={pending:['Em análise','gold'],approved:['Aprovado','green'],blocked:['Bloqueado','red']};
function arenaProblems(m,cfg){const out=[];if(m.trade_mode!==null&&m.trade_mode!==0)out.push('Conta REAL detectada. O campeonato aceita somente conta DEMO.');if(m.currency&&m.currency!=='USD')out.push('A moeda da conta é '+m.currency+'. O padrão é USD.');if(m.leverage&&cfg.leverage&&m.leverage!==cfg.leverage)out.push('Alavancagem 1:'+m.leverage+'. O padrão é 1:'+cfg.leverage+'.');return out;}
function campeonatoPage(){
 const adm=identity?.role==='admin',me=arena.me?.registration,cfg=arena.me?.config||{leverage:2000,balance:10000,min_ops:10,min_days:8};
 const big='font-size:17px;line-height:1.6;color:#f5f7fb';
 const rules=`<ul style="${big};margin:8px 0 0 18px;padding:0"><li>Conta <b>DEMO</b> em <b>dólar (USD)</b>, tipo de conta padrão, saldo inicial <b>US$ ${intBR(cfg.balance)}</b> e alavancagem <b>1:${intBR(cfg.leverage)}</b>.</li><li>Só o ativo <b>XAUUSD</b> conta para o ranking.</li><li>Mínimo de <b>${cfg.min_ops} operações</b> e <b>${cfg.min_days} dias operados</b> no mês.</li><li>Depósito ou saque na conta demo desclassifica. Conta real nunca é aceita.</li><li>O ranking é pelo <b>retorno percentual do mês</b>.</li></ul>`;
 let top='';
 if(arena.msg)top+=`<p role="alert" style="${big};color:#ffb3bd">${esc(arena.msg)}</p>`;
 if(!arena.loaded)top+=card('Campeonato do mês',`<p style="${big}">Carregando…</p>`);
 else if(adm){
  const rows=arena.accounts.map(a=>{const st=arenaStatus[a.status]||[a.status,''],prob=arenaProblems({trade_mode:a.trade_mode,currency:a.currency,leverage:a.leverage},cfg);
   return `<tr><td><b>${esc(a.nickname)}</b></td><td>${esc(a.student||'')}</td><td>${esc(a.account)}<br><small>${esc(a.server||'')}</small></td><td><span class="pill ${st[1]}">${st[0]}</span></td><td>${arenaWhen(a.last_seen)}</td><td>${prob.length?'<span style="color:#ffb3bd">'+prob.map(esc).join('<br>')+'</span>':(a.last_seen?'Demo · '+esc(a.currency||'')+' · 1:'+intBR(a.leverage):'—')}</td><td style="min-width:150px">${['approved','blocked','pending'].filter(x=>x!==a.status).map(x=>`<button class="btn" data-arena-decide="${esc(a.user_id)}|${x}" style="margin:2px">${{approved:'Aprovar',blocked:'Bloquear',pending:'Em análise'}[x]}</button>`).join('')}</td></tr>`;}).join('');
  top+=card('Cadastros do campeonato',(arena.accounts.length?`<div class="tablewrap"><table class="table"><thead><tr><th>APELIDO</th><th>ALUNO</th><th>CONTA MT5</th><th>STATUS</th><th>ÚLTIMO ENVIO</th><th>CONTA</th><th>AÇÃO</th></tr></thead><tbody>${rows}</tbody></table></div>`:`<p style="${big}">Nenhum aluno se cadastrou ainda.</p>`)+`<p class="sub" style="font-size:15px;margin-top:10px">O aluno só baixa o pacote depois de aprovado. Para testar como aluno, entre com um acesso de aluno.</p>`);
 }else if(!me){
  top+=card('Participe do campeonato do mês',`<p style="${big}">Cadastre a sua conta <b>DEMO</b> para aparecer no ranking.</p>${rules}<form id="arena-form" style="margin-top:14px;display:grid;gap:12px;max-width:520px"><div class="field"><label for="arena-nick" style="font-size:15px">Apelido no ranking (3 a 20 caracteres)</label><input id="arena-nick" maxlength="20" required autocomplete="off" style="font-size:18px"></div><div class="field"><label for="arena-account" style="font-size:15px">Número da conta DEMO do MT5</label><input id="arena-account" inputmode="numeric" pattern="[0-9]{3,12}" required autocomplete="off" style="font-size:18px"></div><div class="field"><label for="arena-server" style="font-size:15px">Servidor da conta (opcional)</label><input id="arena-server" maxlength="60" placeholder="Exness-MT5Trial3" style="font-size:18px"></div><label style="${big};display:flex;gap:10px;align-items:flex-start"><input type="checkbox" id="arena-consent" required style="width:22px;height:22px;margin-top:4px"> Autorizo aparecer no ranking com este apelido e que os professores vejam o resultado da minha conta demo.</label><button class="btn goldbtn" type="submit" style="font-size:18px;padding:14px">Enviar cadastro</button></form>`);
 }else if(me.status==='pending'){
  top+=card('Cadastro em análise',`<p style="${big}">Recebemos o seu cadastro. Assim que o professor aprovar, o botão para baixar o pacote aparece aqui.</p><p style="${big}">Apelido: <b>${esc(me.nickname)}</b> · Conta: <b>${esc(me.account)}</b></p>`);
 }else if(me.status==='blocked'){
  top+=card('Cadastro bloqueado',`<p style="${big};color:#ffb3bd">O seu cadastro no campeonato foi bloqueado. Fale com o professor.</p>`);
 }else{
  const prob=arenaProblems(me,cfg),conn=me.connected;
  top+=card('Seu campeonato',`<p style="${big}">Apelido: <b>${esc(me.nickname)}</b> · Conta DEMO: <b>${esc(me.account)}</b> <span class="pill ${conn?'green':'gold'}" style="font-size:14px">${conn?'MONITOR CONECTADO':me.last_seen?'SEM ENVIO RECENTE':'AGUARDANDO O 1º ENVIO'}</span></p>${prob.map(x=>`<p role="alert" style="${big};color:#ffb3bd">⚠ ${esc(x)}</p>`).join('')}${me.last_seen?`<p class="sub" style="font-size:15px">Último envio: ${arenaWhen(me.last_seen)}</p>`:''}<button class="btn goldbtn" id="arena-download" style="font-size:18px;padding:14px;margin:6px 0">Baixar o pacote do campeonato</button><p class="sub" style="font-size:15px">Baixar um novo pacote invalida o anterior. Não compartilhe o arquivo.</p><details open style="margin-top:10px"><summary style="${big};cursor:pointer"><b>Como instalar</b></summary><ol style="${big};margin:8px 0 0 20px;padding:0"><li>Abra o MetaTrader 5 <b>logado na sua conta demo ${esc(me.account)}</b>.</li><li>Arquivo &gt; Abrir Pasta de Dados &gt; MQL5 &gt; Experts. Copie o <b>TokaiArena.ex5</b> do pacote para essa pasta e reinicie o MT5.</li><li>Ferramentas &gt; Opções &gt; Expert Advisors: marque <b>Permitir WebRequest</b> e adicione <b>${esc(location.origin)}</b></li><li>Abra um gráfico <b>XAUUSD</b> e arraste o <b>TokaiArena</b> para ele. Na aba Inputs, clique em <b>Carregar</b> e escolha o <b>TokaiArena.set</b>.</li><li>Ative o botão <b>Algo Trading</b>. No canto do gráfico deve aparecer <b>Conectado</b>.</li></ol><p style="${big};margin-top:8px">O arquivo LEIA-ME.txt do pacote traz o passo a passo completo e as regras.</p></details>`);
 }
 const frame=`<iframe class="camp-frame" title="Placar do campeonato" src="${arena.demo?'campeonato.html':'campeonato.html?live=1'}"></iframe>`;
 return `<div class="camp-hero"><div class="emblem-plaque"><img src="brand/campeonato-emblema.jpg" alt="Campeonato do Mês · Trade Room"></div><div class="pagehead" style="margin:0"><div class="eyebrow">TRADE ROOM</div><h1>Campeonato do mês</h1><div class="sub" style="font-size:15px">Os 10 melhores do mês, ao vivo, em conta demo.</div></div>${adm?`<button class="btn${arena.demo?' goldbtn':''}" id="arena-demo" type="button" style="margin-left:auto;font-size:17px;padding:13px 18px">${arena.demo?'Voltar ao placar real':'Ver demonstração (modo aula)'}</button>`:''}</div>${'<div role="note" style="border:1px solid #856332;border-left:5px solid #ffd272;border-radius:12px;background:linear-gradient(150deg,#2a2112,#0a1427 70%);padding:14px 16px;margin:0 0 14px;font-size:17px;line-height:1.55;color:#f1f6ff"><b style="color:#ffe1a0">Foco na evolução, não na disputa.</b> O objetivo deste painel é acompanhar a <b>performance</b>, a <b>disciplina</b> e a <b>consistência</b> de cada aluno ao longo do mês. Não é uma competição: o ranking é só uma forma de ver o progresso.</div>'}${arena.demo?'<p role="status" style="font-size:17px;color:#ffe1a0;margin:0 0 6px">Modo demonstração: dados fictícios, só para explicar o campeonato em aula.</p>':''}`+top+frame;
}
async function downloadStudentCopyInstaller(){
 const configured=/(^|\.)tokaiinvest\.jp$/.test(location.hostname)?'/api':(window.TOKAI_API_URL||'/api');
 const base=new URL(configured,window.location.origin);
 if(base.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(base.hostname))throw Error('Servidor precisa usar HTTPS.');
 const url=base.href.replace(/\/$/,'')+'/v1/copy/installer';
 await new Promise((resolve,reject)=>{
  const req=new XMLHttpRequest();req.open('POST',url,true);req.responseType='blob';req.timeout=30000;req.setRequestHeader('Content-Type','application/json');req.setRequestHeader('Authorization','Bearer '+token);
  req.onload=async()=>{if(req.status>=200&&req.status<300){const disposition=req.getResponseHeader('Content-Disposition')||'',match=/filename="?([^";]+)"?/i.exec(disposition),name=match?.[1]||'tokai-copy-installer.zip',href=URL.createObjectURL(req.response),link=document.createElement('a');link.href=href;link.download=name;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(href),1000);resolve();return;}let message='Não foi possível baixar seu instalador.';try{const body=JSON.parse(await req.response.text());message=body.error||message;}catch{}reject(Error(message));};
  req.onerror=()=>reject(Error('Não foi possível conectar ao servidor para baixar o instalador.'));
  req.ontimeout=()=>reject(Error('A geração do instalador demorou para responder. Tente novamente.'));
  req.send('{}');
 });
}
function remember(){try{if(identity?.role==='reader')sessionStorage.setItem('tokai.session',token);else sessionStorage.removeItem('tokai.session');}catch{}}
function clearAccess(){feed='copy';radarProf=null;radarTeam=[];liveInfo=null;liveFetched=false;token='';identity=null;data=null;page='home';followCandles=true;chartScrollLeft=0;adminUsers=[];inviteResult=null;adminMessage='';remember();updateNav();syncLive();}
async function logout(){try{await window.tokaiPush?.disable(api);}catch{}const previous=token;clearAccess();error='';login();try{await api('/v1/auth/logout',{},previous);}catch{}}
function riskTerms(){
 return `<fieldset class="terms-box"><legend>Termo de Ciência de Riscos</legend><div class="terms-scroll">${isRoom()?'<p>Operações em mercados financeiros envolvem risco de perda de capital. Não há garantia de resultado, execução ou rentabilidade.</p><p>O copy trade é opcional e feito por você na corretora Monaxa, conforme as condições e a elegibilidade da corretora. Limites de perda configurados não garantem a contenção de perdas.</p><p>A Trade Room não solicita senha da corretora. Você é responsável por sua conta, limite, corretora e decisões de investimento.</p>':'<p>Operações financeiras e Copy Trading envolvem risco de perdas. Não há garantia de resultado, execução ou rentabilidade.</p><p>O Copy Trading só opera com o seu computador (ou VPS) ligado, o MetaTrader 5 aberto e logado e o robô ativo. Com o computador desligado, nenhuma operação é copiada e o encerramento automático por perda diária não funciona.</p><p>A TOKAI INVEST não solicita senha da corretora. Você é responsável por sua conta, limite, corretora e decisões de investimento.</p>'}<p>Leia o <a href="termos-de-risco.html" target="_blank" rel="noopener">Termo de Ciência de Riscos completo</a> antes de continuar.</p></div><label class="terms-check"><input id="terms-accepted" type="checkbox" required> Li, compreendi os riscos e concordo com o termo.</label></fieldset>`;
}
function login(){
 const activating=!!inviteCode,registering=signupMode&&!activating,admin=authMode==='admin'&&!activating&&!registering;
 const terms=(activating||registering)?riskTerms():'';
 const registerFields=registering?`<div class="field"><label for="registration-name">Nome completo</label><input id="registration-name" required maxlength="80" autocomplete="name"></div><div class="field"><label for="username">Nome de usuário</label><input id="username" required minlength="3" maxlength="48" pattern="[a-zA-Z0-9._-]{3,48}" autocomplete="username" autocapitalize="none" spellcheck="false" placeholder="Ex.: maria.silva"></div><div class="field"><label for="registration-plan">Plano de assinatura</label><select id="registration-plan" required>${isRoom()?'<option value="room" selected>Trade Room</option>':'<option value="signals">Sinais</option><option value="copy">Copy Trading</option><option value="signals_copy">Sinais + Copy Trading</option>'}</select></div><div class="field"><label for="registration-payment">Plano de pagamento</label><select id="registration-payment" required>${isRoom()?'':'<option value="trial">Teste grátis (7 dias)</option>'}<option value="monthly">Mensal</option>${isRoom()?'':'<option value="quarterly">Trimestral</option>'}<option value="semiannual">Semestral</option><option value="annual">Anual</option></select></div>${isRoom()?monaxaOpen():''}<div id="registration-copy-fields"><div class="field" style="border:1px solid #d8ad56;border-radius:10px;padding:12px 14px;background:#1d1a10"><b style="color:#f2cf7a">O Copy depende do seu computador ligado</b><p class="sub" style="margin:6px 0 0;color:#d9dfe8">As entradas só acontecem com o computador (ou VPS) ligado, o MetaTrader 5 aberto e logado na sua conta e o robô ativo. Com o computador desligado, nada é copiado.</p></div><div class="field" style="border:1px solid #2f86c8;border-radius:10px;padding:12px 14px;background:#0b1d34"><b style="color:#3db4ff">Ainda não tem conta na Exness?</b><p class="sub" style="margin:6px 0 10px">Para o Copy Trading, recomendamos abrir a conta pelo link de parceiro da Tokai e cadastrar aqui o número dessa conta.</p><a class="btn goldbtn" style="display:block;text-align:center;text-decoration:none" href="https://one.toexness.com/a/abzdsv280l" target="_blank" rel="noopener noreferrer">Abrir conta Exness (link de parceiro)</a></div><div class="field"><label for="registration-account">Número da conta MT5</label><input id="registration-account" inputmode="numeric" maxlength="20"></div><div class="field"><label for="registration-server">Servidor MT5 / corretora</label><input id="registration-server" maxlength="120" placeholder="Ex.: Exness-MT5Trial3"></div><p class="sub">Informe somente número da conta e servidor. Nunca envie senha, chave de investidor ou acesso da corretora.</p></div>`:'';
 const readerUsername=!registering&&!activating&&!admin?'<div class="field"><label for="username">Nome de usuário</label><input id="username" required minlength="3" maxlength="48" autocomplete="username" autocapitalize="none" spellcheck="false"></div>':'';
 const identityFields=activating?'':admin?'<div class="field"><label for="key">Senha administrativa ou chave inicial</label><input id="key" type="password" required autocomplete="current-password"></div>':registerFields+readerUsername+'<div class="field"><label for="password">Senha (exatamente 9 caracteres)</label><input id="password" type="password" required minlength="9" maxlength="9" autocomplete="'+(registering?'new-password':'current-password')+'"></div>'+(registering?'<div class="field"><label for="repeat">Repita a senha</label><input id="repeat" type="password" required minlength="9" maxlength="9" autocomplete="new-password"></div>':'');
 const activationPassword=activating?'<div class="field"><label for="password">Crie uma senha (exatamente 9 caracteres)</label><input id="password" type="password" required minlength="9" maxlength="9" autocomplete="new-password"></div><div class="field"><label for="repeat">Repita a senha</label><input id="repeat" type="password" required minlength="9" maxlength="9" autocomplete="new-password"></div>':'';
 const title=activating?'Ativar acesso':registering?'Cadastro de aluno':admin?'Acesso administrativo':'Acessar a plataforma';
 const subtitle=activating?'Crie sua senha para acompanhar os serviços.':registering?'Escolha seu plano e envie seus dados para validação da equipe Tokai.':admin?'Acesso exclusivo do administrador.':'Entre para acompanhar os sinais de XAUUSD.';
 const submit=activating?'Ativar meu acesso':registering?'Enviar cadastro':'Entrar';
 const footer=activating?'Seu convite é pessoal e só pode ser utilizado uma vez.':registering?'Seu acesso só será liberado após análise da equipe.':portalSignup?'Ainda não possui acesso? A assinatura é feita pelo portal da Tokai.':'Ainda não possui acesso? Faça seu cadastro para análise.';
 root.innerHTML=`<div class="loginwrap"><section class="loginbox"><img class="login-logo-img" src="brand/traderoom-logo.png" alt="TRADE ROOM — Tokai Invest"><h1>${title}</h1><p class="sub">${subtitle}</p>${error?`<p role="alert">${esc(error)}</p>`:''}<form id="login">${identityFields}${activationPassword}${terms}<button class="btn goldbtn full" ${authBusy?'disabled':''}>${submit}</button></form><p class="sub">${footer}</p>${!admin&&!activating&&!registering?(portalSignup?`<a class="btn goldbtn full" href="${esc(portalSignup)}">Assinar pela Tokai</a>`:'<button class="btn goldbtn full" id="open-registration">Fazer cadastro</button>'):''}<button class="btn full" id="auth-mode">${activating||registering?'Voltar ao login':admin?'Entrar como usuário':'Acesso administrativo'}</button></section></div>`;
 document.getElementById('open-registration')?.addEventListener('click',()=>{signupMode=true;authMode='reader';error='';login();});
 document.getElementById('auth-mode').onclick=()=>{inviteCode='';signupMode=false;authMode=admin?'reader':'admin';if(activating)authMode='reader';error='';login();};
 const plan=document.getElementById('registration-plan'),account=document.getElementById('registration-account'),server=document.getElementById('registration-server'),copyFields=document.getElementById('registration-copy-fields');
 const syncCopyFields=()=>{if(!plan||!account||!server||!copyFields)return;const needsCopy=['copy','signals_copy'].includes(plan.value);account.required=needsCopy;server.required=needsCopy;copyFields.hidden=!needsCopy;};
 plan?.addEventListener('change',syncCopyFields);syncCopyFields();
 document.getElementById('login').addEventListener('submit',async e=>{
  e.preventDefault();if(authBusy)return;authBusy=true;e.target.querySelector('button').disabled=true;
  try{
   if(admin){const key=document.getElementById('key').value;const result=await api('/v1/auth/admin-login',{password:key},'');token=result.token;identity=result.user;}
   else{
    const password=document.getElementById('password').value;
    if((activating||registering)&&password!==document.getElementById('repeat').value)throw Error('As senhas não coincidem.');
    if(registering){
     const selectedPlan=document.getElementById('registration-plan').value;
     const result=await api('/v1/auth/register',{name:document.getElementById('registration-name').value,username:document.getElementById('username').value,password,plan:selectedPlan,payment_plan:document.getElementById('registration-payment').value,mt5_account:document.getElementById('registration-account').value,broker_server:document.getElementById('registration-server').value,terms_accepted:document.getElementById('terms-accepted')?.checked===true,terms_version:'signals-copy-risk-v2'},'');
     signupMode=false;error=result.message||'Cadastro recebido para análise.';login();return;
    }
    const result=await api(activating?'/v1/auth/activate':'/v1/auth/login',activating?{invite:inviteCode,password,terms_accepted:document.getElementById('terms-accepted')?.checked===true,terms_version:'signals-copy-risk-v2'}:{username:document.getElementById('username').value,password},'');
    token=result.token;identity=result.user;inviteCode='';
   }
   remember();updateNav();error='';page='home';await window.tokaiPush?.restore(api).catch(()=>{});await refresh();
  }catch(e){error=e.message;login();}finally{authBusy=false;const button=document.querySelector('#login button');if(button)button.disabled=false;}
 });
}
function invitePanel(){if(!inviteResult)return '';const url=new URL(location.pathname,location.origin);url.hash='convite='+inviteResult.invite;return `<section class="card" style="margin-bottom:14px"><h3>Convite criado: ${esc(inviteResult.username)}</h3><p>Copie este link e envie individualmente. Ele aparece apenas nesta sessão, vale 72 horas e permite criar a senha uma única vez.</p><div class="field"><label for="invite-link">Link individual</label><input id="invite-link" readonly value="${esc(url.href)}"></div><button class="btn" id="copy-invite">Copiar link</button><p class="sub">Não publique o link em grupos. Guarde o nome de usuário para informar à pessoa.</p></section>`;}
function usersPage(){
 const tabs=`<div class="access-tabs" role="tablist"><button class="${accessView==='invite'?'active':''}" data-access-view="invite" role="tab">Novo convite</button><button class="${accessView==='students'?'active':''}" data-access-view="students" role="tab">Lista de alunos <span>${adminUsers.length}</span></button></div>`;
 const orderedUsers=[...adminUsers].sort((a,b)=>{const byName=String(a.display_name||a.username||'').localeCompare(String(b.display_name||b.username||''),LOC(),{sensitivity:'base'});return byName||String(a.username||'').localeCompare(String(b.username||''),LOC(),{sensitivity:'base'});});
 const admin=card('Sua senha administrativa','<form id="admin-password-form"><p class="sub">Crie uma senha administrativa com exatamente 9 caracteres. A chave inicial continua disponível para recuperação.</p><div class="field"><label for="admin-current">Senha atual (deixe vazio se entrou com a chave inicial)</label><input id="admin-current" type="password" autocomplete="current-password" maxlength="128"></div><div class="field"><label for="admin-new">Nova senha administrativa</label><input id="admin-new" type="password" autocomplete="new-password" minlength="9" maxlength="9" required></div><div class="field"><label for="admin-repeat">Repita a nova senha</label><input id="admin-repeat" type="password" autocomplete="new-password" required></div><button class="btn">Salvar senha administrativa</button></form>');
 const invite=card('Novo convite','<form id="invite-form"><div class="field"><label for="invite-name">Nome</label><input id="invite-name" required maxlength="80"></div><div class="field"><label for="invite-user">Nome de usuário</label><input id="invite-user" required minlength="3" maxlength="48" pattern="[a-zA-Z0-9._-]{3,48}" autocapitalize="none" placeholder="Ex.: maria.silva"></div><div class="field"'+(isRoom()?' hidden':'')+'><label for="invite-plan">Plano</label><select id="invite-plan">'+(isRoom()?'<option value="room" selected>Trade Room</option>':'<option value="signals">Sinais</option><option value="copy">Copy</option><option value="signals_copy">Sinais + Copy</option>')+'</select></div><div class="field"><label for="invite-until">Acesso até</label><input id="invite-until" type="date" required value="${defaultMembershipDate()}"><div class="access-presets invite-presets" aria-label="Período de acesso"><button type="button" data-invite-duration="7">Teste 7d</button><button type="button" data-invite-duration="30">30 dias</button><button type="button" data-invite-duration="90">3 meses</button><button type="button" data-invite-duration="180">6 meses</button><button type="button" data-invite-duration="365">Anual</button><button type="button" data-invite-duration="life">Vitalício</button></div></div><button class="btn goldbtn full">Gerar convite</button></form><p class="sub">A data define até quando o aluno terá acesso. O pagamento é confirmado manualmente nesta primeira etapa.</p>');
 const students=card('Lista de alunos',adminUsers.length?`<div class="tablewrap students-table"><table class="table"><thead><tr><th>USUÁRIO</th><th>STATUS</th><th>PLANO / MENSALIDADE</th><th>AÇÕES</th></tr></thead><tbody>${orderedUsers.map(u=>`<tr><td><b>${esc(u.display_name)}</b><br><small>${esc(u.username)}</small>${u.requested_mt5_account?'<br><small>MT5: '+esc(u.requested_mt5_account)+' · '+esc(u.requested_broker_server||'')+'</small>':''}${u.payment_plan?'<br><small>Pagamento: '+esc({trial:'Teste grátis (7 dias)',monthly:'Mensal',quarterly:'Trimestral',semiannual:'Semestral',annual:'Anual'}[u.payment_plan]||u.payment_plan)+'</small>':''}${u.is_tokai_student?'<br><small><b>★ Aluno Tokai</b></small>':''}${u.billing_state?'<br><small>Cobrança: '+esc({trialing:'Em teste',active:'Ativa',past_due:'Pagamento pendente',canceled:'Cancelada',unpaid:'Sem pagamento'}[u.billing_state]||u.billing_state)+'</small>':''}${u.terms_accepted_at?'<br><small>Termo de risco aceito</small>':''}</td><td>${{active:'Ativo',blocked:'Bloqueado',invited:'Convite pendente',pending:'Cadastro pendente'}[u.status]||'—'}</td><td>${membershipControls(u)}</td><td><div class="user-actions">${u.status==='pending'?`<button class="btn" data-approve="${esc(u.id)}">Aprovar (após pagamento)</button>`:''}${true?`<button class="btn" data-user="${esc(u.id)}" data-action="${u.status==='blocked'?'enable':'block'}">${u.status==='blocked'?'Liberar':'Bloquear'}</button>`:''}${['copy','signals_copy'].includes(u.plan_code)?`<button class="btn danger" data-user="${esc(u.id)}" data-close-all>Bloquear e encerrar Copy</button>`:''}<button class="btn" data-user="${esc(u.id)}" data-action="reset" title="Gera um convite para o aluno criar senha nova. A senha e as sessões atuais deixam de valer.">Redefinir senha</button><button class="btn danger" data-user="${esc(u.id)}" data-action="delete">Excluir</button></div></td></tr>${inviteResult?.username===u.username?`<tr class="invite-result-row"><td colspan="4">${invitePanel()}</td></tr>`:''}`).join('')}</tbody></table></div>`:empty('Nenhum aluno cadastrado.'));
 const when=t=>t?new Date(Number(t)).toLocaleString(LOC(),{timeZone:'Asia/Tokyo'}):'nunca';
 const activeMonitors=adminMonitors.filter(m=>!m.revoked_at),revokedCount=adminMonitors.length-activeMonitors.length;
 const isRadarMon=n=>n==='RADAR TRADER'||String(n).startsWith('RADAR TRADER · ');const radarRows=['RADAR TRADER'];const computerNames=['CONTA MÃE',...radarRows];const legacyMonitors=activeMonitors.filter(m=>!computerNames.includes(m.name));
 const monitors=card('Monitores das contas','<p class="sub"><b>CONTA MÃE</b> (Mirror Trader): baixe o pacote <b>uma vez</b> e instale o <b>mesmo ZIP</b> nos 4 computadores. A conta '+esc(masterAccount||'informada')+' já vai preenchida. <b>RADAR TRADER</b> (conta educativa'+(radarAccount?' '+esc(radarAccount):'')+(radarServer?' · servidor '+esc(radarServer):'')+'): baixe o pacote <b>uma vez</b> e envie o <b>mesmo ZIP</b> para todos os computadores que vão operar a conta (sem nome de professor). Gerar novo pacote ou revogar desativa a chave em todos eles.</p><div class="tablewrap"><table class="table"><thead><tr><th>MONITOR</th><th>SITUAÇÃO</th><th></th></tr></thead><tbody>'+computerNames.map(n=>{const m=activeMonitors.find(x=>x.name===n),live=m&&m.last_seen_at&&Date.now()-m.last_seen_at<120000;const pill=!m?'<span class="pill">Pacote ainda não gerado</span>':live?'<span class="pill green">● Ativo — instalado e enviando</span>':m.last_seen_at?'<span class="pill gold">Instalado · sem envio agora</span> <small>último: '+esc(when(m.last_seen_at))+'</small>':'<span class="pill gold">Aguardando instalação</span>';return '<tr><td>'+esc(n)+'</td><td>'+pill+'</td><td style="white-space:nowrap"><button class="btn" data-package="'+esc(n)+'" data-has-key="'+(m?'1':'0')+'">'+(m?'Gerar novo pacote':'Baixar pacote')+'</button> '+(m?'<button class="btn danger" data-monitor-revoke="'+esc(m.id)+'">Revogar</button>':'')+'</td></tr>';}).join('')+legacyMonitors.map(m=>'<tr><td>Chave antiga</td><td><span class="pill gold">Ainda ativa</span></td><td><button class="btn danger" data-monitor-revoke="'+esc(m.id)+'">Revogar</button></td></tr>').join('')+'</tbody></table></div>'+(masterAccount?'':'<div class="field" style="margin-top:14px"><label for="monitor-package-account">Login MT5 da conta-mãe</label><input id="monitor-package-account" required inputmode="numeric" pattern="[0-9]{3,12}" placeholder="Somente números"></div>')+(radarAccount?'':'<div class="field" style="margin-top:14px"><label for="monitor-package-account-radar">Login MT5 da conta do Radar Trader</label><input id="monitor-package-account-radar" inputmode="numeric" pattern="[0-9]{3,12}" placeholder="Somente números"></div>')+(revokedCount?'<p class="sub">'+revokedCount+' chave(s) revogada(s) não aparecem aqui.</p>':''));
 return heading('Acessos aos sinais','Cadastros públicos, convites e controle dos alunos. Dados de Copy informados pelo aluno chegam automaticamente nesta lista.')+admin+monitors+radarAdminCard()+liveAdminCard()+(adminMessage?`<div class="alert" role="status">${esc(adminMessage)}</div>`:'')+tabs+(accessView==='invite'?(invitePanel()+invite):students)+'<p class="sub">Bloquear encerra o acesso nas próximas consultas. Redefinir senha invalida a senha e as sessões atuais do aluno (gera um convite novo). Para só baixar o pacote do Copy de novo, use Copy Trading → Gerar link do pacote (24h).</p>';
}
let adminMonitors=[],monitorKeyResult=null,masterAccount='',adminTeamNames=[],monitorLinkResult=null;
let lastMonitorSig='';setInterval(async()=>{if(page!=='users'||!token||document.activeElement?.tagName==='INPUT')return;try{const r=await api('/v1/admin/monitors');const sig=JSON.stringify(r.monitors.map(m=>[m.id,m.last_seen_at,m.revoked_at,!!(m.last_seen_at&&Date.now()-m.last_seen_at<120000)]));if(sig!==lastMonitorSig){lastMonitorSig=sig;adminMonitors=r.monitors;render();}}catch{}},15000);
async function loadUsers(){try{adminUsers=(await api('/v1/admin/users')).users;try{adminLive=await api('/v1/live');}catch{}try{{const r=await api('/v1/admin/monitors');adminMonitors=r.monitors;masterAccount=r.master_account||'';radarServer=r.radar_server||'';radarAccount=r.radar_account||'';adminTeamNames=r.team_names||[];}}catch{}try{const rr=await api('/v1/radar/state');radarProf=rr.professor||null;radarTeam=rr.team||[];}catch{}if(page==='users')render();}catch(e){adminMessage=e.message;if(page==='users')render();}}
function bindAdmin(){
 bindLiveAdmin();
 document.querySelectorAll('[data-access-view]').forEach(b=>b.onclick=()=>{accessView=b.dataset.accessView;render();});
 document.getElementById('admin-password-form')?.addEventListener('submit',async e=>{e.preventDefault();const password=document.getElementById('admin-new').value;if(password!==document.getElementById('admin-repeat').value){adminMessage='As senhas não coincidem.';render();return;}e.target.querySelector('button').disabled=true;try{await api('/v1/admin/password',{password,current:document.getElementById('admin-current').value});clearAccess();authMode='admin';error='Senha salva. Entre com sua nova senha administrativa.';login();}catch(e){adminMessage=e.message;render();}});

 document.getElementById('copy-invite')?.addEventListener('click',async()=>{const field=document.getElementById('invite-link');try{await navigator.clipboard.writeText(field.value);document.getElementById('copy-invite').textContent='Copiado';}catch{field.select();}});
 document.querySelectorAll('[data-invite-duration]').forEach(b=>b.onclick=()=>{const input=document.getElementById('invite-until');if(!input)return;const duration=b.dataset.inviteDuration;if(duration==='life'){input.value='';input.required=false;}else{const date=new Date();date.setHours(12,0,0,0);date.setDate(date.getDate()+Number(duration));input.value=date.toISOString().slice(0,10);input.required=true;}document.querySelectorAll('[data-invite-duration]').forEach(x=>x.classList.toggle('active',x===b));});
document.getElementById('copy-guide-form')?.addEventListener('submit',async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;try{copyGuide=await api('/v1/admin/copy-guide',{title:document.getElementById('cg-title').value,link:document.getElementById('cg-link').value,text:document.getElementById('cg-text').value});copyGuideMsg='Passo a passo salvo.';}catch(err){copyGuideMsg=err.message;}render();});
document.getElementById('invite-form')?.addEventListener('submit',async e=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;try{inviteResult=await api('/v1/admin/invites',{name:document.getElementById('invite-name').value,username:document.getElementById('invite-user').value,plan:document.getElementById('invite-plan').value,access_until:document.getElementById('invite-until').value});adminMessage='Convite pronto para enviar individualmente.';await loadUsers();}catch(e){adminMessage=e.message;render();}});
 document.querySelectorAll('[data-access-duration]').forEach(b=>b.onclick=()=>{const id=b.dataset.user,input=document.getElementById('member-until-'+id),days=b.dataset.accessDuration;if(days==='life')input.value='';else{const date=new Date();date.setDate(date.getDate()+Number(days));input.value=date.toISOString().slice(0,10);}document.querySelectorAll('[data-access-duration][data-user="'+id+'"]').forEach(x=>x.classList.toggle('active',x===b));});
 document.querySelectorAll('[data-membership-save]').forEach(b=>b.onclick=async()=>{
  b.disabled=true;const id=b.dataset.membershipSave;
  try{await api('/v1/admin/memberships',{id,plan:document.getElementById('member-plan-'+id).value,status:document.getElementById('member-status-'+id).value,access_until:document.getElementById('member-until-'+id).value});adminMessage='Mensalidade atualizada. O aluno precisará entrar novamente.';await loadUsers();}catch(e){adminMessage=e.message;render();}
 });
 document.querySelectorAll('[data-link]').forEach(b=>b.onclick=async()=>{const n=b.dataset.link;if(b.dataset.hasKey==='1'&&!window.confirm('Quando o professor usar o novo link, a chave atual de '+n+' será desativada e o monitor instalado lá para de enviar até ser trocado. Continuar?'))return;b.disabled=true;try{const r=await api('/v1/admin/monitors/link',{name:n});monitorLinkResult={name:n,url:r.url,expires_at:r.expires_at};adminMessage='';render();}catch(x){adminMessage=x.message;render();}});
 document.getElementById('monitor-link-copy')?.addEventListener('click',async()=>{const f=document.getElementById('monitor-link-field');try{await navigator.clipboard.writeText(f.value);adminMessage='Link copiado.';}catch{f.select();adminMessage='Selecione e copie o link.';}render();});
 document.querySelectorAll('[data-package]').forEach(b=>b.onclick=async()=>{const n=b.dataset.package;if(b.dataset.hasKey==='1'&&!window.confirm('Gerar um novo pacote desativa a chave atual em todos os computadores até o novo pacote ser instalado. Continuar?'))return;b.disabled=true;try{const isRadar=n==='RADAR TRADER'||n.startsWith('RADAR TRADER · ');await downloadMonitorPackage(n,isRadar?(radarAccount?'':(document.getElementById('monitor-package-account-radar')?.value.trim()||'')):(masterAccount?'':(document.getElementById('monitor-package-account')?.value.trim()||'')));adminMessage=isRadar?'Pacote do Radar Trader gerado. Envie o mesmo ZIP a todos os computadores, com o MT5 logado na conta do Radar.':'Pacote da conta-mãe gerado. Instale o mesmo ZIP nos 4 computadores.';await loadUsers();}catch(x){adminMessage=x.message;render();}});
 document.getElementById('monitor-package-form')?.addEventListener('submit',async e=>{e.preventDefault();const btn=e.submitter;if(btn)btn.disabled=true;try{const accountValue=document.getElementById('monitor-package-account')?.value.trim()||'';await downloadMonitorPackage(document.getElementById('monitor-package-name').value.trim(),accountValue);if(accountValue)try{localStorage.setItem('tokai-master-login',accountValue);}catch{}adminMessage='Pacote gerado com chave nova. Instale-o no computador indicado.';await loadUsers();}catch(x){adminMessage=x.message;render();}});
 document.querySelectorAll('[data-monitor-revoke]').forEach(b=>b.onclick=async()=>{if(!window.confirm('Revogar esta chave? Os monitores que usam este pacote deixam de enviar dados.'))return;b.disabled=true;try{await api('/v1/admin/monitors/revoke',{id:b.dataset.monitorRevoke});monitorKeyResult=null;adminMessage='Chave revogada.';await loadUsers();}catch(x){adminMessage=x.message;render();}});
 document.querySelectorAll('[data-close-all]').forEach(b=>b.onclick=async()=>{
  if(!window.confirm('Bloquear este aluno E mandar o robô dele FECHAR AGORA todas as posições do Copy? Use só em emergência.'))return;
  b.disabled=true;try{await api('/v1/admin/access',{id:b.dataset.user,action:'block'});try{await api('/v1/admin/copy/close-all',{user_id:b.dataset.user});adminMessage='Aluno bloqueado. O robô fechará as posições no próximo ciclo (poucos segundos).';}catch{adminMessage='Aluno bloqueado, mas ele não tem agente Copy cadastrado.';}await loadUsers();}catch(e){adminMessage=e.message;render();}
 });
 document.querySelectorAll('[data-approve]').forEach(b=>b.onclick=async()=>{
  if(!window.confirm('Confirmar o pagamento (ou o teste grátis) e liberar este aluno?'))return;
  b.disabled=true;try{const r=await api('/v1/admin/approve',{id:b.dataset.approve});adminMessage='Aluno aprovado. Acesso liberado conforme o plano de pagamento.';await loadUsers();}catch(e){adminMessage=e.message;render();}
 });
 document.querySelectorAll('[data-action]').forEach(b=>b.onclick=async()=>{
  if(b.dataset.action==='delete'&&!window.confirm('Excluir definitivamente este usuário e encerrar seu acesso e notificações?'))return;
  if(b.dataset.action==='reset'&&!window.confirm('Gerar novo convite e invalidar a senha e as sessões atuais deste usuário?'))return;
  b.disabled=true;try{const r=await api('/v1/admin/access',{id:b.dataset.user,action:b.dataset.action});if(r.invite)inviteResult=r;if(b.dataset.action==='delete')inviteResult=null;adminMessage=b.dataset.action==='delete'?'Usuário excluído.':'Acesso atualizado.';await loadUsers();}catch(e){adminMessage=e.message;render();}
 });
}
function positions(){const a=data?.state?.positions||[];return a.length?`<div class="tablewrap"><table class="table"><thead><tr><th>POSIÇÃO</th><th>TIPO</th><th>LOTE</th><th>ENTRADA</th><th>SL</th><th>TP</th><th>RESULTADO FLUTUANTE</th></tr></thead><tbody>${a.map(p=>`<tr><td>${esc(p.id)}</td><td>${side(p.side)}</td><td>${num(p.volume)}</td><td>${num(p.price)}</td><td>${p.sl?num(p.sl):'—'}</td><td>${p.tp?num(p.tp):'—'}</td><td>${num(p.profit)} ${esc(data.state.currency)}</td></tr>`).join('')}</tbody></table></div>`:empty('Nenhuma posição recebida em aberto.');}
const recentDeals=()=>[...(data?.deals||[])].sort((a,b)=>Number(b.time)-Number(a.time));
const dealNet=d=>Number(d.profit||0)+Number(d.commission||0)+Number(d.swap||0)+Number(d.fee||0);
const japanDayStart=()=>{
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
 const date=Object.fromEntries(parts.map(p=>[p.type,p.value]));
 return Math.floor((Date.UTC(Number(date.year),Number(date.month)-1,Number(date.day))-9*60*60*1000)/1000);
};
const isExitDeal=d=>[1,2,3].includes(Number(d.entry));
const operatorName=()=>'CONTA MÃE';
const byOperator=deals=>{const m=new Map();for(const d of deals){const k=operatorName(d),r=m.get(k)||{name:k,entries:0,closed:0,realized:0};if(Number(d.entry)===0)r.entries++;if(isExitDeal(d)){r.closed++;r.realized+=dealNet(d);}m.set(k,r);}return [...m.values()].sort((a,b)=>a.name.localeCompare(b.name));};
const signed=(v,cur)=>`${v>=0?'+':''}${num(v)} ${cur}`;
const operatorTable=(rows,cur,floatingName,floating)=>rows.length?`<div class="tablewrap"><table class="table"><thead><tr><th>COMPUTADOR</th><th>ENTRADAS</th><th>SAÍDAS</th><th>RESULTADO</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.name)}</td><td>${r.entries}</td><td>${r.closed}</td><td style="color:${r.realized>=0?'#10d7a0':'#ff4c64'}"><b>${esc(signed(r.realized,cur))}</b></td></tr>`).join('')}</tbody></table></div>`:'';
const dailySummary=()=>{
 const today=recentDeals().filter(d=>Number(d.time)>=japanDayStart());
 const exits=today.filter(isExitDeal);
 const entries=today.filter(d=>Number(d.entry)===0);
 const realized=exits.reduce((sum,d)=>sum+dealNet(d),0);
 const floating=(data?.state?.positions||[]).reduce((sum,p)=>sum+Number(p.profit||0),0);
 return {entries:entries.length,closed:exits.length,realized,floating,total:realized+floating};
};
const dailyResult=()=>{
 const d=dailySummary(),currency=esc(data?.state?.currency||''),positive=d.total>=0;
 const amount=`${positive?'+':''}${num(d.total)} ${currency}`;
 const realized=`${d.realized>=0?'+':''}${num(d.realized)} ${currency}`,floating=`${d.floating>=0?'+':''}${num(d.floating)} ${currency}`;
 return card(feed==='radar'?'Resultado diário · Radar Trader · em tempo real':'Resultado diário · em tempo real',`<div style="display:flex;gap:18px;align-items:baseline;flex-wrap:wrap"><b style="font-size:1.45rem;color:${positive?'#10d7a0':'#ff4c64'}">${amount}</b><span class="pill ${positive?'green':'red'}">${positive?'POSITIVO':'NEGATIVO'}</span></div><p class="sub daily-summary-short">Realizado: <b>${realized}</b> · Flutuante: <b>${floating}</b></p><p class="sub daily-summary-detail">${d.closed} saída${d.closed===1?'':'s'} · ${d.entries} entrada${d.entries===1?'':'s'} desde 00:00 no Japão. Atualiza a cada sincronização do MT5.</p>`,'daily-result-card');
};
function histRangeStart(){const day=japanDayStart();return histRange==='today'?day:histRange==='7d'?day-6*86400:histRange==='30d'?day-29*86400:0;}
function tradeHistory(){const cur=esc(data?.state?.currency||''),inRange=recentDeals().filter(d=>Number(d.time)>=histRangeStart()),filtered=inRange,ds=filtered.slice(0,200);
 const controls=`<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px"><div class="field" style="min-width:160px"><label for="hist-range">Período</label><select id="hist-range">${[['today','Hoje'],['7d','Últimos 7 dias'],['30d','Últimos 30 dias'],['all','Tudo']].map(([v,l])=>`<option value="${v}"${histRange===v?' selected':''}>${l}</option>`).join('')}</select></div></div>`;
 const summary=byOperator(inRange)[0],summaryHtml=summary?`<p class="sub"><b>Resultado realizado no período · ${feed==='radar'?'Radar Trader':'conta-mãe'}:</b> ${esc(signed(summary.realized,cur))} · ${summary.entries} entrada${summary.entries===1?'':'s'} · ${summary.closed} saída${summary.closed===1?'':'s'}</p>`:'';
 return controls+summaryHtml+`<p class="sub" style="margin-top:14px">Execuções individuais, incluindo saídas parciais. Horários informados pelo servidor da corretora. Até 200 execuções mais recentes do período.</p>`+(ds.length?`<div class="tablewrap execution-scroll execution-fit-wrap" style="max-height:460px;overflow:auto;border:1px solid #223348;border-radius:10px"><table class="table execution-fit"><thead style="position:sticky;top:0;z-index:2;background:#0b1b2d"><tr><th class="execution-id">EXECUÇÃO</th><th class="execution-mobile-time">HORA</th><th class="execution-event">EVENTO</th><th>LADO DA EXECUÇÃO</th><th>LOTE</th><th class="execution-price">PREÇO</th><th class="execution-broker-time">HORÁRIO CORRETORA</th><th>RESULTADO + CUSTOS</th></tr></thead><tbody>${ds.map(d=>`<tr><td class="execution-id">${esc(d.id)}</td><td class="execution-mobile-time">${new Date(d.time*1000).toISOString().slice(11,19)}</td><td class="execution-event">${['Entrada','Saída','Reversão','Saída por posição oposta'][d.entry]}</td><td>${side(d.side)}</td><td>${num(d.volume)}</td><td class="execution-price">${num(d.price)}</td><td class="execution-broker-time">${new Date(d.time*1000).toISOString().slice(0,19).replace('T',' ')}</td><td>${num(dealNet(d))} ${cur}</td></tr>`).join('')}</tbody></table></div>`:empty('Nenhuma execução neste filtro.'));}
const card=(title,body,className='')=>`<section class="card ${className}"><h3>${title}</h3>${body}</section>`;
const heading=(title,subtitle)=>`<div class="pagehead"><div class="eyebrow">TRADE ROOM</div><h1>${title}</h1><div class="sub">${subtitle}</div></div>`;
const link=(id,label)=>`<button class="btn goldbtn full" data-page="${id}">${label}</button>`;
const waiting='Aguardando conexão com o MT5';

function liveBars(){
 const st=data?.state,src=st?.candles?.[tf];
 if(!src?.length)return [];
 const bid=Number(st.bid);
 if(!data.online||!(bid>0))return src;
 const sec={M1:60,M5:300,M15:900}[tf],out=src.slice(),last={...out.at(-1)};
 const arrived=data.localArrival||Date.now(),brokerNow=Number.isFinite(Number(st.broker_time))&&Number(st.broker_time)>0?Number(st.broker_time)+(Date.now()-arrived)/1000:null;
 if(brokerNow!==null&&brokerNow>=last.time+sec){const t=last.time+Math.floor((brokerNow-last.time)/sec)*sec;out.push({time:t,open:Number(last.close),high:Math.max(Number(last.close),bid),low:Math.min(Number(last.close),bid),close:bid});return out;}
 last.close=bid;last.high=Math.max(Number(last.high),bid);last.low=Math.min(Number(last.low),bid);out[out.length-1]=last;return out;
}
function cdText(){const st=data?.state,bars=liveBars();if(!st||!bars.length)return '--:--';const sec={M1:60,M5:300,M15:900}[tf],arrived=data.localArrival||Date.now(),bn=Number(st.broker_time)>0?Number(st.broker_time)+(Date.now()-arrived)/1000:null;if(bn===null)return '--:--';const left=Math.max(0,Math.floor(bars.at(-1).time+sec-bn)),m=String(Math.floor(left/60)).padStart(2,'0'),r=String(left%60).padStart(2,'0');return m+':'+r;}
setInterval(()=>{const e=document.getElementById('cdv');if(!e||page!=='market')return;const t=cdText();e.textContent=t;e.style.color=t!=='--:--'&&t<'00:11'?'#1e5ae6':'#fff';},1000);
function candleView(){
 const bars=liveBars();
 if(!bars.length)return `<div class="empty" role="status" style="min-height:360px;display:grid;align-content:center"><b>Gráfico XAUUSD · ${tf}</b><p>${data?.online?'Aguardando velas do monitor MT5':'Aguardando dados de candles'}</p><p class="sub">O gráfico aparecerá após o recebimento das velas da conta principal.</p></div>`;
 const boxW=chartBoxW||915,H=chartBoxH||360,L=10,T=22,B=30,W=Math.max(Math.round(boxW*chartZoom),Math.ceil(bars.length*7)+L),w=W-L-6,h=H-T-B;
 let low=Math.min(...bars.map(b=>b.low)),high=Math.max(...bars.map(b=>b.high));
 const pad=Math.max((high-low)*.08,.01);low-=pad;high+=pad;
 const baseRange=high-low,visibleRange=baseRange/chartYScale,middle=(high+low)/2+chartYPan*baseRange;low=middle-visibleRange/2;high=middle+visibleRange/2;
 const y=v=>T+(high-v)/(high-low)*h,step=w/bars.length,x=i=>L+(i+.5)*step,bw=Math.max(3,Math.min(step*.72,18));const UP='#00e68a',DOWN='#ff3355';
 const clock=t=>new Date(t*1000).toISOString().slice(11,16);
 const date=t=>new Date(t*1000).toISOString().slice(0,16).replace('T',' ');
 const levels=Array.from({length:6},(_,i)=>{const v=high-(high-low)*i/5;return {v,yy:y(v)};});
 const grid=levels.map(({yy})=>`<line x1="${L}" x2="${W}" y1="${yy}" y2="${yy}" stroke="#161c24" shape-rendering="crispEdges"/>`).join('');
 const axisRow=({v,yy})=>`<line x1="0" x2="85" y1="${yy}" y2="${yy}" stroke="#223348"/><text x="8" y="${yy+4}" fill="#b9c8da" font-size="12">${num(v)}</text>`;let axis=levels.map(axisRow).join('');
 const tickCount=Math.max(3,Math.floor(W/120)),ticks=Array.from({length:tickCount},(_,i)=>{const n=Math.round((bars.length-1)*i/(tickCount-1));return `<text x="${Math.min(W-24,Math.max(24,x(n)))}" y="${H-10}" fill="#b9c8da" font-size="12" text-anchor="middle">${clock(bars[n].time)}</text>`;}).join('');
 const climaxAt=bars.map((b,k)=>{if(k<11||!(Number(b.volume)>=0)||bars[k].volume===undefined)return 0;let sum=0,n=0,maxVr=0;for(let q=1;q<=10;q++){const p=bars[k-q];if(!p||p.volume===undefined)continue;sum+=Number(p.volume);n++;maxVr=Math.max(maxVr,Number(p.volume)*(p.high-p.low));}const avgV=n?sum/n:0,vr=Number(b.volume)*(b.high-b.low);return ((avgV>0&&Number(b.volume)>=avgV*2)||vr>maxVr)&&maxVr>0?(b.close>=b.open?1:-1):0;});
 const BULL_LINE='#00ff00',BEAR_LINE='#ff0000',CLX_BUY='#00ff5a',CLX_SELL='#ff1923';
 const bodies=bars.map((b,i)=>{const cl=climaxAt[i],bull=b.close>=b.open,line=cl?(cl>0?CLX_BUY:CLX_SELL):bull?BULL_LINE:BEAR_LINE,fill=cl?line:bull?'#000':'#fff';const yt=y(Math.max(b.open,b.close)),yb=y(Math.min(b.open,b.close));const arrow=cl>0?`<polygon points="${x(i)},${y(b.low)+5} ${x(i)-5},${y(b.low)+15} ${x(i)+5},${y(b.low)+15}" fill="${CLX_BUY}"/>`:cl<0?`<polygon points="${x(i)},${y(b.high)-5} ${x(i)-5},${y(b.high)-15} ${x(i)+5},${y(b.high)-15}" fill="${CLX_SELL}"/>`:'';return `<g><title>${date(b.time)} | A ${b.open} · Máx ${b.high} · Mín ${b.low} · F ${b.close}${b.volume!==undefined?' · Vol '+b.volume:''}${cl?' · VOLUMÃO':''}</title><line x1="${x(i)}" x2="${x(i)}" y1="${y(b.high)}" y2="${y(b.low)}" stroke="${line}" stroke-width="1.4" shape-rendering="crispEdges"/><rect x="${x(i)-bw/2}" y="${yt}" width="${bw}" height="${Math.max(1.5,yb-yt)}" fill="${fill}" stroke="${!cl&&!bull?'#fff':line}" stroke-width="1.2" shape-rendering="crispEdges"/>${arrow}</g>`;}).join('');
 const seconds={M1:60,M5:300,M15:900}[tf];
 const marks=(data.deals||[]).map(d=>{const i=bars.findIndex(b=>d.time>=b.time&&d.time<b.time+seconds);if(i<0||d.price<low||d.price>high)return '';const label=d.entry===0?side(d.side):d.entry===2?'REVERSÃO':'SAÍDA';const color=d.entry===0?(d.side==='BUY'?UP:DOWN):'#ffc233';const direction=d.entry!==0?'exit':d.side==='BUY'?'buy':'sell';const shape=direction==='buy'?'M0 0 L-6 9 H-2 V16 H2 V9 H6 Z':direction==='sell'?'M0 0 L-6 -9 H-2 V-16 H2 V-9 H6 Z':'M0 0 L-9 -6 V-2 H-16 V2 H-9 V6 Z';return `<g data-marker="${direction}" transform="translate(${x(i)} ${y(d.price)}) scale(1.25)"><title>${label} · ${esc(d.id)} · ${date(d.time)} · ${num(d.price)}</title><path d="${shape}" fill="${color}" stroke="#04101c" stroke-width="1.2"/></g>`;}).join('');

 let bbLines='',bbLabel='';
 const bbSets=[{dev:3,on:bbOn3,color:'#ff2a2a',name:'vermelha',key:'3'},{dev:4,on:bbOn4,color:'#ffe600',name:'amarela',key:'4'}].filter(b=>b.on);
 if(bbSets.length&&bars.length>=BB_PERIOD){
  const stats=[];
  for(let i=BB_PERIOD-1;i<bars.length;i++){let sum=0;for(let k=i-BB_PERIOD+1;k<=i;k++)sum+=Number(bars[k].close);const ma=sum/BB_PERIOD;let v=0;for(let k=i-BB_PERIOD+1;k<=i;k++)v+=(Number(bars[k].close)-ma)**2;stats.push({i,ma,sd:Math.sqrt(v/BB_PERIOD)});}
  const pts=a=>a.map(q=>q[0].toFixed(1)+','+q[1].toFixed(1)).join(' ');
  const labels=[];
  if(bbOn3)bbLines+=`<polyline data-sma20 points="${pts(stats.map(t=>[x(t.i),y(t.ma)]))}" fill="none" stroke="#6e737d" stroke-width="1" stroke-dasharray="2 3"/>`;
  for(const b of bbSets){
   const up=stats.map(t=>[x(t.i),y(t.ma+b.dev*t.sd)]),lo=stats.map(t=>[x(t.i),y(t.ma-b.dev*t.sd)]),last=stats.at(-1);
   bbLines+=`<polyline data-bb-upper-${b.key} points="${pts(up)}" fill="none" stroke="${b.color}" stroke-width="${b.dev===3?2:1}" stroke-linejoin="round"/><polyline data-bb-lower-${b.key} points="${pts(lo)}" fill="none" stroke="${b.color}" stroke-width="${b.dev===3?2:1}" stroke-linejoin="round"/>`;
   labels.push(`<span style="color:${b.color}">BB ${BB_PERIOD}/${b.dev}${boxW>=600?` ${num(last.ma+b.dev*last.sd)} · ${num(last.ma-b.dev*last.sd)}`:''}</span>`);
  }
  bbLabel=`<div data-bb-label style="position:absolute;left:10px;top:4px;font-size:11px;font-weight:600;pointer-events:none;white-space:nowrap">${labels.join(' &nbsp; ')}</div>`;
 }
 const cur=esc(data?.state?.currency||'');
 const openPos=(data?.state?.positions||[]).filter(p=>Number.isFinite(Number(p.price))&&Number(p.price)>0);
 const clampY=v=>Math.min(H-B-2,Math.max(T+2,y(v)));
 let posLines='',posAxis='',posBadges='';const lastBid=Number(data?.state?.bid);if(Number.isFinite(lastBid)&&lastBid>0&&!openPos.length){const yb=clampY(lastBid);posLines+=`<line x1="${L}" x2="${W}" y1="${yb}" y2="${yb}" stroke="#8fa6bf" stroke-width="1" stroke-dasharray="2 4"/>`;posAxis+=`<g><rect x="0" y="${yb-9}" width="85" height="18" fill="#8fa6bf"/><text x="6" y="${yb+4}" fill="#071321" font-size="11" font-weight="700">${num(lastBid)}</text></g>`;}
 const items=openPos.map(p=>{const buy=p.side==='BUY',entry=Number(p.price),profit=Number(p.profit||0);return {p,buy,entry,profit,color:profit>=0?UP:DOWN,ye:clampY(entry)};});
 const spread=(arr,gap,lo,hi)=>{arr.sort((a,b)=>a.ye-b.ye);const g=arr.length>1?Math.min(gap,Math.max(10,(hi-lo)/(arr.length-1))):gap;let prev=lo-g;arr.forEach(it=>{it.ly=Math.max(it.ye,prev+g);prev=it.ly;});let next=hi+g;for(let i=arr.length-1;i>=0;i--){arr[i].ly=Math.min(arr[i].ly,next-g);next=arr[i].ly;}};
 const tagYs=[];
 ['BUY','SELL'].forEach(side=>{
  const grp=items.filter(it=>(it.buy?'BUY':'SELL')===side);if(!grp.length)return;
  const buy=side==='BUY',mkt=Number(buy?data.state.bid:data.state.ask);if(!(Number.isFinite(mkt)&&mkt>0))return;
  const vol=grp.reduce((s,it)=>s+Number(it.p.volume||0),0),avg=vol>0?grp.reduce((s,it)=>s+it.entry*Number(it.p.volume||0),0)/vol:grp[0].entry,total=grp.reduce((s,it)=>s+it.profit,0),color=total>=0?UP:DOWN,ya=clampY(avg),ym=clampY(mkt);
  posLines+=`<rect data-position-band x="${L}" width="${w}" y="${Math.min(ya,ym)}" height="${Math.abs(ya-ym)}" fill="${color}" opacity=".10"/>`;
  posLines+=`<line data-position-live x1="${L}" x2="${W}" y1="${ym}" y2="${ym}" stroke="${color}" stroke-width="1.4" vector-effect="non-scaling-stroke"/>`;
  tagYs.push(ym);
  posAxis+=`<g data-axis-live><rect x="0" y="${ym-9}" width="85" height="18" fill="${color}"/><text x="6" y="${ym+4}" fill="#071321" font-size="11" font-weight="700">${num(mkt)}</text></g>`;
  if(grp.length>1){tagYs.push(ya);posLines+=`<line data-position-avg x1="${L}" x2="${W}" y1="${ya}" y2="${ya}" stroke="#f4bf48" stroke-width="1.2" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"><title>Preço médio ${buy?'das compras':'das vendas'} · ${num(avg)}</title></line>`;posAxis+=`<g data-axis-avg><rect x="0" y="${ya-9}" width="85" height="18" fill="#f4bf48"/><text x="6" y="${ya+4}" fill="#071321" font-size="11" font-weight="700">${num(avg)}</text></g>`;}
 });
 items.forEach(it=>{
  posLines+=`<line data-position-entry x1="${L}" x2="${W}" y1="${it.ye}" y2="${it.ye}" stroke="#7aa7ff" stroke-width="1" stroke-dasharray="6 4" vector-effect="non-scaling-stroke"><title>Entrada ${it.buy?'compra':'venda'} · ${num(it.entry)}</title></line>`;
 });
 items.forEach(it=>{[['sl','SL','Stop Loss','#ff5a6a'],['tp','TP','Take Profit','#19d27a']].forEach(([k,lb,nm,c])=>{const v=Number(it.p[k]);if(!(Number.isFinite(v)&&v>0))return;const yy=clampY(v);tagYs.push(yy);posLines+=`<line data-position-${k} x1="${L}" x2="${W}" y1="${yy}" y2="${yy}" stroke="${c}" stroke-width="1.3" stroke-dasharray="3 3" vector-effect="non-scaling-stroke"><title>${nm} · ${num(v)}</title></line>`;posAxis+=`<g data-axis-${k}><rect x="0" y="${yy-9}" width="85" height="18" fill="${c}"/><text x="6" y="${yy+4}" fill="#071321" font-size="11" font-weight="700">${lb} ${num(v)}</text></g>`;});});
 axis=levels.filter(({yy})=>!tagYs.some(t=>Math.abs(t-yy)<12)).map(axisRow).join('');
 const bd=items.map(it=>({...it}));spread(bd,24,T+11,H-B-13);
 bd.forEach(it=>{
  posBadges+=`<div data-position-badge style="position:absolute;left:10px;top:${Math.round(Math.max(2,it.ly-11))}px;background:#000;border:1px solid ${it.color};color:${it.color};border-radius:8px;padding:2px 9px;font-size:12px;font-weight:700;white-space:nowrap;pointer-events:none"><span style="color:#cfe0f2">${it.buy?'COMPRA':'VENDA'} ${num(it.p.volume)}</span> <span style="color:#7aa7ff">@ ${num(it.entry)}</span> · ${it.profit>=0?'+':''}${num(it.profit)} ${cur}</div>`;
 });

 return `<div class="candle-stage" style="position:relative;height:360px;overflow:hidden;background:#000"><div id="candle-scroll" title="Arraste o gráfico para cima ou para baixo para reposicionar as velas" style="position:absolute;inset:0 85px 0 0;overflow-x:auto;overflow-y:hidden;overflow-anchor:none;cursor:grab"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMinYMin meet" role="img" aria-label="Candles reais de ${esc(data.state.symbol)} em ${tf}, horário da corretora" style="display:block;width:${W}px;max-width:none;height:${H}px">${grid}${ticks}${bbLines}${bodies}${posLines}${marks}</svg></div><svg viewBox="0 0 85 ${H}" aria-label="Régua de preços" style="position:absolute;right:0;top:0;width:85px;height:${H}px;background:#000;border-left:1px solid #1d2630">${axis}${posAxis}<rect data-price-axis x="0" y="0" width="85" height="${H-B}" fill="transparent" style="cursor:ns-resize;touch-action:none"><title>Arraste para cima ou para baixo para ajustar a escala vertical. Duplo clique restaura.</title></rect></svg>${posBadges}${bbLabel}${chartExpanded?`<div id="px-fs" class="px-fs">${pxCompact()}</div>`:''}<div data-tf-timer style="position:absolute;right:98px;top:3px;display:flex;gap:10px;align-items:baseline;pointer-events:none"><b style="color:#1e5ae6;font:900 13px 'Arial Black',Arial,sans-serif">${tf}</b><span id="cdv" style="color:#fff;font:600 13px Consolas,Menlo,monospace">${cdText()}</span></div><div data-tokai-logo style="position:absolute;left:10px;bottom:28px;pointer-events:none"><img src="brand/traderoom-logo.png" alt="TRADE ROOM · TOKAI INVEST" style="display:block;height:44px;width:auto;max-width:180px;mix-blend-mode:screen"></div></div>`;
}
function chart(){const bars=liveBars();const stale=bars.length&&(!data.state.candles_received_at||Date.now()-data.state.candles_received_at>30000);const m1=(()=>{const open=data?.state?.positions||[],floating=open.reduce((sum,p)=>sum+Number(p.profit||0),0),lot=open.reduce((sum,p)=>sum+Number(p.volume||0),0),from=bars[0]?.time||0,to=(bars.at(-1)?.time||0)+({M1:60,M5:300,M15:900}[tf]||60),entries=(data?.deals||[]).filter(d=>Number(d.entry)===0&&Number(d.time)>=from&&Number(d.time)<to).length,currency=esc(data?.state?.currency||''),color=floating>=0?'#10d7a0':'#ff4c64';return `<div class="grid g3 chart-mini-stats" style="margin:14px 0"><div style="padding:12px;border:1px solid #223348;border-radius:10px"><small class="sub">RESULTADO FLUTUANTE</small><b style="display:block;margin-top:4px;color:${color}">${floating>=0?'+':''}${num(floating)} ${currency}</b><small class="sub">Posições abertas agora</small></div><div style="padding:12px;border:1px solid #223348;border-radius:10px"><small class="sub">ENTRADAS NO ${tf}</small><b style="display:block;margin-top:4px">${entries}</b><small class="sub">No intervalo exibido</small></div><div style="padding:12px;border:1px solid #223348;border-radius:10px"><small class="sub">LOTE EM POSIÇÃO</small><b style="display:block;margin-top:4px">${num(lot)}</b><small class="sub">${open.length} posiç${open.length===1?'ão':'ões'} aberta${open.length===1?'':'s'}</small></div></div>`;})();return card('Gráfico de candles',`<div class="chart-top"><div class="row chart-toolbar"><div class="tools chart-timeframes">${['M1','M5','M15'].map(t=>`<button data-tf="${t}" class="${tf===t?'active':''}">${t}</button>`).join('')}</div><div class="chart-status"><span class="pill gold">${bars.length?(stale?'Velas desatualizadas':bars.length+' velas recebidas'):'Aguardando dados'}</span><button class="btn chart-expand-desktop" id="toggle-chart-expanded" type="button" aria-pressed="${chartExpanded}">${chartExpanded?'✕ Voltar ao modo normal':'Ampliar gráfico'}</button></div></div>${m1}<div class="row chart-controls" style="margin:14px 0"><button class="btn" id="zoom-out" type="button" ${chartZoom<=1?'disabled':''}>− Zoom</button><span class="pill">Zoom horizontal ${Math.round(chartZoom*100)}%</span><button class="btn" id="zoom-in" type="button" ${chartZoom>=4?'disabled':''}>+ Zoom</button><button class="btn chart-expand-mobile" id="toggle-chart-expanded-mobile" type="button" aria-pressed="${chartExpanded}">${chartExpanded?'Fechar':'↗ Ampliar'}</button><button class="btn" id="follow-candles" type="button" aria-pressed="true">Acompanhando última vela</button></div></div><div class="chartbox" style="height:360px;max-height:360px;overflow:hidden;background:#000">${candleView()}</div><div class="legend"><span><b aria-hidden="true" style="color:#10d7a0">↑</b> Alta / compra</span><span><b aria-hidden="true" style="color:#ff4c64">↓</b> Baixa / venda</span><span><b aria-hidden="true" style="color:#f4bf48">→</b> Saída / reversão</span>${bbOn3?`<span><b aria-hidden="true" style="color:#ff2a2a">━</b> Bollinger 20/3</span>`:''}${bbOn4?`<span><b aria-hidden="true" style="color:#ffe600">━</b> Bollinger 20/4</span>`:''}</div><p class="sub"><b>Escala vertical ${Math.round(chartYScale*100)}%:</b> arraste a régua de preços à direita para esticar ou comprimir as velas. Arraste o centro do gráfico para cima ou para baixo para reposicioná-las. Dê duplo clique na régua para restaurar escala e posição. Use + Zoom e − Zoom para a largura das velas e deslize horizontalmente. Horário da corretora; a última vela pode estar em formação.</p>`,chartExpanded?'chart-panel chart-expanded':'chart-panel');}
let px={mark:null,point:null,action:null},pxSig='',pxSent='',pxTimer=0,pxActTimer=0;
const pxLbl=v=>(v.side==='buy'?'Compra':'Venda')+' '+v.n+'x',pxActLbl={close_positive:'Fechar só positivos',close_negative:'Fechar só negativos',close_all:'Fechar tudo'};
function pxInner(){const adm=identity?.role==='admin';
 if(feed!=='radar')return '';
 return pxPanel(adm)+radarCard(adm);
}
function pxPanel(adm){
 const lv=side=>[1,2,3,4,5,6,7,8].map(n=>{const on=px.mark&&px.mark.side===side&&px.mark.n===n,hot=px.point&&px.point.side===side&&px.point.n===n;return `<button type="button" class="px-lv px-${side}${on?' on':''}${hot?' hot':''}" data-px-side="${side}" data-px-n="${n}" aria-pressed="${on?'true':'false'}"${adm?'':' tabindex="-1"'}>${n}x</button>`;}).join('');
 const act=(t,c)=>`<button type="button" class="px-act ${c}${px.action?.type===t?' hot':''}" data-px-act="${t}"${adm?'':' tabindex="-1"'}>${pxActLbl[t]}</button>`;
 const status=px.action?'Operador: '+pxActLbl[px.action.type]:px.point?'Operador apontando: '+pxLbl(px.point):px.mark?'Entrada marcada: '+pxLbl(px.mark):'Nenhuma entrada marcada agora.';
 return card('Painel do operador',`<div class="px-status${px.point||px.action?' hot':px.mark?' on':''}" role="status">${esc(status)}</div><div class="px-cols${adm?'':' px-ro'}"><div><div class="px-title px-t-buy">Compra</div><div class="px-grid">${lv('buy')}</div></div><div><div class="px-title px-t-sell">Venda</div><div class="px-grid">${lv('sell')}</div></div></div><div class="px-acts${adm?'':' px-ro'}">${act('close_positive','pos')}${act('close_negative','neg')}${act('close_all','all')}</div>${adm&&px.mark?'<button type="button" class="px-clear" data-px-clear>Limpar marcação</button>':''}<p class="sub">Indicação visual do operador. Não envia ordens nem altera operações.</p>`,'px-card');}
let pxFsOpen=true;
function pxCompact(){const adm=identity?.role==='admin';
 if(feed!=='radar')return '';
 if(!pxFsOpen)return `<button type="button" class="pxf-chip${px.point||px.action?' hot':px.mark?' on':''}" data-px-fs-toggle>Painel do operador ▴</button>`;
 const lv=side=>[1,2,3,4,5,6,7,8].map(n=>{const on=px.mark&&px.mark.side===side&&px.mark.n===n,hot=px.point&&px.point.side===side&&px.point.n===n;return `<button type="button" class="px-lv px-${side}${on?' on':''}${hot?' hot':''}" data-px-side="${side}" data-px-n="${n}"${adm?'':' tabindex="-1"'}>${n}x</button>`;}).join('');
 const act=(t,c,l)=>`<button type="button" class="px-act ${c}${px.action?.type===t?' hot':''}" data-px-act="${t}"${adm?'':' tabindex="-1"'}>${l}</button>`;
 const status=px.action?'Operador: '+pxActLbl[px.action.type]:px.point?'Operador apontando: '+pxLbl(px.point):px.mark?'Entrada marcada: '+pxLbl(px.mark):'Painel do operador';
 return `<div class="pxf-head"><span class="pxf-status${px.point||px.action?' hot':px.mark?' on':''}" role="status">${esc(status)}</span><button type="button" class="pxf-min" data-px-fs-toggle aria-label="Recolher painel">▾</button></div><div class="pxf-body${adm?'':' px-ro'}"><div class="pxf-row"><span class="pxf-t px-t-buy">Compra</span><div class="pxf-grid">${lv('buy')}</div></div><div class="pxf-row"><span class="pxf-t px-t-sell">Venda</span><div class="pxf-grid">${lv('sell')}</div></div><div class="pxf-acts">${act('close_positive','pos','Fechar só positivos')}${act('close_negative','neg','Fechar só negativos')}${act('close_all','all','Fechar tudo')}</div></div>`;}
document.addEventListener('click',e=>{const t=e.target.closest?.('[data-px-fs-toggle]');if(!t)return;pxFsOpen=!pxFsOpen;pxPatch();});
function pxPatch(){const w=document.getElementById('px-wrap');if(w)w.innerHTML=pxInner();const f=document.getElementById('px-fs');if(f)f.innerHTML=pxCompact();}
function pxSend(body){if(identity?.role!=='admin')return;api('/v1/admin/panel',body).catch(()=>{});}
let pxLast=null,pxOwnAt=0;setInterval(()=>{if(pxLast&&Date.now()-pxOwnAt>12000){pxLast=null;pxOwn=null;pxSent='';}if(pxLast&&page==='market'&&feed==='radar')pxSend({kind:'point',side:pxLast.side,n:pxLast.n});},3000);
let pxOwn=null,pxOwnAct=null;
function pxPoint(v){const key=v?v.side+v.n:'';if(key===pxSent)return;pxSent=key;pxLast=v;pxOwn=v;pxOwnAt=Date.now();px.point=v;pxPatch();clearTimeout(pxTimer);pxTimer=setTimeout(()=>pxSend(v?{kind:'point',side:v.side,n:v.n}:{kind:'point'}),80);}
document.addEventListener('mouseover',e=>{if(identity?.role!=='admin')return;const b=e.target.closest?.('[data-px-side]');if(b)pxPoint({side:b.dataset.pxSide,n:Number(b.dataset.pxN)});});
document.addEventListener('mousemove',e=>{if(pxOwn&&identity?.role==='admin'&&e.target.closest?.('[data-px-side]'))pxOwnAt=Date.now();});
document.addEventListener('mouseout',e=>{if(identity?.role!=='admin')return;const b=e.target.closest?.('[data-px-side]');if(b&&!(e.relatedTarget?.closest?.('[data-px-side]')))pxPoint(null);});
document.addEventListener('click',e=>{if(identity?.role!=='admin')return;const t=e.target.closest?.('[data-px-side],[data-px-act],[data-px-clear]');if(!t)return;
 if(t.dataset.pxSide){const v={side:t.dataset.pxSide,n:Number(t.dataset.pxN)};const same=px.mark&&px.mark.side===v.side&&px.mark.n===v.n;px.mark=same?null:v;pxSend(same?{kind:'mark'}:{kind:'mark',...v});}
 else if(t.dataset.pxClear!==undefined){px.mark=null;pxSend({kind:'mark'});}
 else{px.action=pxOwnAct={type:t.dataset.pxAct};pxSend({kind:'action',type:t.dataset.pxAct});clearTimeout(pxActTimer);pxActTimer=setTimeout(()=>{px.action=null;pxOwnAct=null;pxPatch();},6000);}
 pxPatch();});
setInterval(async()=>{if(page!=='market'||feed!=='radar'||!token||document.hidden)return;try{const r=await api('/v1/room/panel');const adm=identity?.role==='admin';if(pxOwn&&Date.now()-pxOwnAt>12000){pxOwn=null;pxLast=null;pxSent='';}const next=adm?{mark:r.mark,point:pxOwn||r.point,action:pxOwnAct||r.action}:r;const sig=JSON.stringify(next);if(sig!==pxSig){pxSig=sig;px=next;pxPatch();}}catch{}},1000);
async function loadCopy(){try{copyData=await api(identity?.role==='admin'?'/v1/admin/copy/overview':'/v1/copy/me');copyMessage='';render();}catch(e){copyMessage=e.message;render();}}
function copyPage(){
 if(!copyData)return heading('Copy Trading','Configuração administrativa do Copy.')+(copyMessage?card('Não foi possível carregar','<p>'+esc(copyMessage)+'</p><button class="btn" id="copy-retry">Tentar novamente</button>'):card('Carregando configuração administrativa…','<p class="sub">Consultando a API de Copy.</p>'));
 const s=copyData.settings,agents=copyData.agents||[];
 const copyActive=x=>x.membership?.status==='active'&&(!x.membership.access_until||Number(x.membership.access_until)>=Date.now());
 const membershipLabel=x=>copyActive(x)?'Liberado'+(x.membership?.access_until?' até '+dateValue(x.membership.access_until):' · vitalício'):(x.membership?.status==='paused'?'Pausado':x.membership?.status==='active'?'Expirado':'Não contratado');
 const modes=[['off','Desligado'],['demo','Somente demo'],['real','Somente real'],['both','Demo e real']].map(function(x){return '<option value="'+x[0]+'" '+(s.execution_mode===x[0]?'selected':'')+'>'+x[1]+'</option>';}).join('');
 const rows=agents.map(function(x){const a=x.agent,u=x.user;return '<tr><td><b>'+esc(u.display_name)+'</b><br><small>'+esc(u.username)+'</small></td><td>'+esc(membershipLabel(x))+'</td><td>'+(a?esc(a.expected_account)+'<br><small>'+esc(a.broker_server)+'</small>':'Não configurado')+'</td><td>'+(a?esc(a.status):'—')+'</td><td>'+(a?num(a.daily_loss_percent)+'%':'—')+'</td></tr>';}).join('');
 const form='<form id="copy-settings-form"><div class="field"><label for="copy-mode">Destino das cópias</label><select id="copy-mode">'+modes+'</select></div><div class="field"><label for="copy-loss">Teto diário de perda (%)</label><input id="copy-loss" type="number" min="0.1" max="100" step="0.1" value="'+esc(s.max_daily_loss_percent)+'" required></div><button class="btn goldbtn">Salvar controle de Copy</button></form>';
 const membershipOptions=agents.map(function(x){const state=membershipLabel(x);return '<option value="'+esc(x.user.id)+'">'+esc(x.user.display_name)+' · '+esc(state)+'</option>';}).join('');
 const agentOptions=agents.filter(function(x){return !x.agent&&copyActive(x);}).map(function(x){const r=x.registration||{},account=r.mt5_account||'',server=r.broker_server||'';return '<option value="'+esc(x.user.id)+'" data-account="'+esc(account)+'" data-server="'+esc(server)+'">'+esc(x.user.display_name)+' · '+esc(x.user.username)+(account?' · '+esc(account):'')+'</option>';}).join('');
 const configuredOptions=agents.filter(function(x){return x.agent&&copyActive(x);}).map(function(x){return '<option value="'+esc(x.agent.id)+'">'+esc(x.user.display_name)+' · '+esc(x.agent.expected_account)+'</option>';}).join('');
 const membershipForm='<form id="copy-membership-form"><div class="field"><label for="copy-membership-user">Aluno</label><select id="copy-membership-user" required><option value="" selected disabled>Selecione o aluno</option>'+membershipOptions+'</select></div><div class="field"><label for="copy-membership-status">Situação do Copy</label><select id="copy-membership-status"><option value="active">Liberado</option><option value="paused">Pausado</option></select></div><div class="field"><label for="copy-membership-until">Acesso até</label><input id="copy-membership-until" type="date" value="'+defaultMembershipDate()+'"><small>Deixe em branco para acesso vitalício.</small></div><button class="btn goldbtn">Salvar assinatura Copy</button></form>';
 const agentForm=agentOptions?'<form id="copy-agent-form"><div class="field"><label for="copy-user">Aluno com Copy liberado</label><select id="copy-user" required><option value="" selected disabled>Selecione o aluno</option>'+agentOptions+'</select></div><div class="field"><label for="copy-account">Conta MT5</label><input id="copy-account" inputmode="numeric" required></div><div class="field"><label for="copy-server">Servidor MT5</label><input id="copy-server" value="Exness-MT5Trial3" required></div><p class="sub">Os dados informados pelo aluno aparecem automaticamente ao selecioná-lo.</p><div class="field"><label for="copy-agent-loss">Limite diário (%)</label><input id="copy-agent-loss" type="number" min="0.1" max="'+esc(s.max_daily_loss_percent)+'" step="0.1" value="'+esc(s.max_daily_loss_percent)+'" required></div><button class="btn">Cadastrar agente</button></form>':'<p class="sub">Primeiro libere a assinatura Copy do aluno. Depois ele ficará disponível para cadastrar a conta MT5.</p>';
 const licenseForm=configuredOptions?'<form id="copy-license-form"><div class="field"><label for="copy-license-agent">Agente cadastrado</label><select id="copy-license-agent" required><option value="" selected disabled>Selecione a conta cadastrada</option>'+configuredOptions+'</select></div><button class="btn goldbtn">Baixar pacote individual</button><button class="btn" type="button" id="copy-license-link">Gerar link do pacote (24h)</button><button class="btn danger" type="button" id="copy-license-revoke">Revogar licença</button></form><p class="sub">Cada download cria uma licença única, vinculada à conta e ao servidor do aluno. Um novo pacote revoga a licença anterior.</p>':'<div class="empty">Nenhuma conta MT5 foi cadastrada para Copy ainda. Preencha “Cadastrar conta MT5” acima e clique em “Cadastrar agente”.</div>';
 const table='<div class="tablewrap"><table class="table"><thead><tr><th>ALUNO</th><th>ASSINATURA COPY</th><th>CONTA</th><th>STATUS</th><th>LIMITE</th></tr></thead><tbody>'+rows+'</tbody></table></div>';
 const usersByAgent={};agents.forEach(function(x){if(x.agent)usersByAgent[x.agent.id]=x.user.display_name||x.user.username;});
 const eventNames={activated:'Ativado',status:'Status',opened:'Abertura',modified:'SL / TP',reduced:'Redução',closed:'Fechamento',blocked:'Bloqueado',error:'Erro'};
 const events=(copyData.events||[]).map(function(e){const when=Number(e.created_at)?new Date(Number(e.created_at)).toLocaleString(LOC(),{timeZone:'Asia/Tokyo'}):'—',position=e.master_position_id?' · mãe '+esc(e.master_position_id):'',ticket=e.copied_ticket?' · MT5 '+esc(e.copied_ticket):'';return '<tr><td>'+esc(when)+'</td><td><b>'+esc(usersByAgent[e.agent_id]||'Agente')+'</b></td><td>'+esc(eventNames[e.event_type]||e.event_type)+'</td><td>'+esc(e.message)+position+ticket+'</td></tr>';}).join('');
 const activity=events?'<div class="tablewrap"><table class="table"><thead><tr><th>JAPÃO</th><th>ALUNO</th><th>EVENTO</th><th>DETALHE</th></tr></thead><tbody>'+events+'</tbody></table></div>':empty('Nenhuma atividade recebida ainda. O histórico aparece quando o EA atualizado é ativado.');
 return heading('Copy Trading','Controle de execução, perda diária e agentes MT5. O plano do aluno é definido em Acessos.')+'<div class="grid g2">'+card('Controle global',form)+card('Cadastrar conta MT5',agentForm)+'</div>'+card('Licença e instalador individual',licenseForm)+(copyMessage?'<div class="alert">'+esc(copyMessage)+'</div>':'')+card('Agentes Copy',table)+card('Atividade recente do Copy',activity);
}
async function loadCopyGuide(){try{copyGuide=await api('/v1/room/copy-guide');copyGuideMsg='';}catch(e){copyGuideMsg=e.message;}render();}
const MONAXA_LINK='https://account.monaxa.com/links/go/22507';
const monaxaOpen=()=>'<div class="alert" role="note" style="border-color:#2f86c8;background:#0b1d34"><b style="color:#3db4ff">Ainda não tem conta na Monaxa?</b><p class="sub" style="margin:6px 0 10px">Abra a sua conta pelo link de indicação da Tokai Invest.</p><a class="btn goldbtn" style="display:inline-block;text-decoration:none" href="'+MONAXA_LINK+'" target="_blank" rel="noopener noreferrer">Abrir conta na Monaxa</a></div>';
function copyGuidePage(){
 const g=copyGuide||{title:'',link:'',text:''};
 const intro='<p>O copy do Trade Room é feito <b>direto na corretora Monaxa</b>. Lá você liga e desliga o copy e define a porcentagem que aceita perder. Aqui no Trade Room você acompanha os sinais, o gráfico e as entradas e saídas da conta principal.</p>';
 const body=intro+(g.text?'<div class="copy-guide-text">'+esc(g.text).replace(/\n/g,'<br>')+'</div>':'<p class="sub">O passo a passo para ligar o copy na sua conta Monaxa será publicado aqui pela equipe.</p>')+(g.link?'<p><a class="btn goldbtn" style="text-decoration:none;display:inline-block" href="'+esc(g.link)+'" target="_blank" rel="noopener noreferrer">Abrir a página do copy na Monaxa</a></p>':'');
 const msg=copyGuideMsg?'<div class="alert" role="status">'+esc(copyGuideMsg)+'</div>':'';
 const editor=identity?.role==='admin'?card('Editar o passo a passo (somente equipe)','<form id="copy-guide-form"><div class="field"><label for="cg-title">Título</label><input id="cg-title" maxlength="80" value="'+esc(g.title)+'"></div><div class="field"><label for="cg-link">Link da Monaxa (https)</label><input id="cg-link" value="'+esc(g.link)+'" placeholder="https://"></div><div class="field"><label for="cg-text">Passo a passo (texto)</label><textarea id="cg-text" rows="10" maxlength="6000">'+esc(g.text)+'</textarea></div><button class="btn goldbtn">Salvar</button></form>'):'';
 return heading('Copy na Monaxa','Como ligar o copy trade direto na corretora.')+msg+monaxaOpen()+card(g.title?esc(g.title):'Passo a passo',body)+editor;
}
function copyRequirement(account){
 return '<div class="alert copy-requirement" role="note" style="border-color:#d8ad56;background:#1d1a10"><b style="color:#f2cf7a">Importante: o Copy só opera com o seu computador ligado.</b><p class="sub" style="margin:6px 0 0;color:#d9dfe8">As entradas acontecem na sua conta'+(account?' <b>'+esc(account)+'</b>':'')+' somente enquanto o <b>computador (ou VPS) estiver ligado</b>, o <b>MetaTrader 5 aberto e logado</b> nessa conta, o robô <b>TokaiCopyFollower</b> ativo no gráfico XAUUSD e o botão <b>Algo Trading</b> ligado, com internet estável.</p><p class="sub" style="margin:6px 0 0;color:#d9dfe8">Se o computador desligar ou o MT5 fechar, nenhuma operação nova é copiada e o encerramento automático por perda diária não funciona. Posições já abertas continuam na corretora até você ou o robô fechá-las.</p></div>';
}
function studentCopyPage(){
 if(!copyData)return heading('Copy Trading','Acompanhe sua conta Copy e o limite de perda.')+(copyMessage?card('Não foi possível carregar','<p>'+esc(copyMessage)+'</p><button class="btn" id="copy-retry">Tentar novamente</button>'):card('Carregando Copy Trading…','<p class="sub">Consultando sua assinatura.</p>'));
 const membership=copyData.membership,agent=copyData.agent,settings=copyData.settings||{},active=membership?.status==='active'&&(!membership.access_until||Number(membership.access_until)>=Date.now());
 if(!active)return heading('Copy Trading','Acompanhe sua conta Copy e o limite de perda.')+card('Copy Trading indisponível','<p>Seu acesso ao Copy não está liberado no momento. Fale com a equipe Tokai Invest.</p>');
 if(!agent)return heading('Copy Trading','Acompanhe sua conta Copy e o limite de perda.')+copyRequirement('')+card('Configuração pendente','<p>Sua assinatura está liberada, mas a equipe ainda não vinculou sua conta MT5. Os dados informados no cadastro já estão disponíveis para validação administrativa.</p>');
 const limit=Math.min(Number(agent.daily_loss_percent),Number(settings.max_daily_loss_percent)),lastSeen=agent.last_seen_at?new Date(Number(agent.last_seen_at)).toLocaleString(LOC(),{timeZone:'Asia/Tokyo'}):'Aguardando instalação',state={pending:'Aguardando EA',connected:'Conectado',blocked:'Pausado por proteção',error:'Erro no EA'}[agent.status]||agent.status;
 const events=(copyData.events||[]).map(function(e){const when=Number(e.created_at)?new Date(Number(e.created_at)).toLocaleString(LOC(),{timeZone:'Asia/Tokyo'}):'—';return '<tr><td>'+esc(when)+'</td><td>'+esc(e.event_type)+'</td><td>'+esc(e.message)+'</td></tr>';}).join('');
 const history=events?'<div class="tablewrap"><table class="table"><thead><tr><th>JAPÃO</th><th>EVENTO</th><th>DETALHE</th></tr></thead><tbody>'+events+'</tbody></table></div>':empty('Nenhuma atividade recebida do EA ainda.');
 const preferences='<form id="copy-preferences-form"><div class="field"><label for="copy-my-loss">Meu limite diário de perda (%)</label><input id="copy-my-loss" type="number" min="0.1" max="'+esc(limit)+'" step="0.1" value="'+esc(limit)+'" required><small>Você pode reduzir este limite. Para aumentar, solicite à equipe Tokai.</small></div><button class="btn goldbtn">Salvar meu limite</button></form>';
 const installer=copyData.installer||{},license=installer.license;
 let installerBody='';
 if(!installer.terms_accepted)installerBody='<form id="copy-student-terms"><p>Para baixar o EA, leia e aceite a versão atual do Termo de Ciência de Riscos.</p><p><a href="termos-de-risco.html" target="_blank" rel="noopener">Abrir termo completo</a></p><label class="terms-check"><input id="copy-terms-accepted" type="checkbox" required> Li, compreendi os riscos do Copy Trading e aceito o termo.</label><button class="btn goldbtn full">Aceitar e continuar</button></form>';
 else if(installer.release?.available&&installer.release.auto)installerBody='<p><b>Seu pacote Copy está liberado.</b></p><p>Baixe o pacote preparado exclusivamente para a conta <b>'+esc(agent.expected_account)+'</b> no servidor <b>'+esc(agent.broker_server)+'</b>.</p><p class="sub">O download é de <b>uso único</b>. Depois dele o botão some; para reinstalar ou trocar de computador, peça uma nova liberação à equipe Tokai.</p><button class="btn goldbtn" id="copy-student-installer" data-reissue="0">Baixar meu instalador</button>';
 else if(installer.release?.available)installerBody='<p><b>A equipe Tokai liberou o seu download.</b></p><p>Baixe o pacote preparado exclusivamente para a conta <b>'+esc(agent.expected_account)+'</b> no servidor <b>'+esc(agent.broker_server)+'</b>.</p><p class="sub">Esta liberação vale para <b>um único download</b> (expira em '+esc(dateValue(installer.release.expires_at))+'). Depois do download o botão some; para baixar de novo, peça uma nova liberação à equipe.</p><button class="btn goldbtn" id="copy-student-installer" data-reissue="'+(license?'1':'0')+'">Baixar meu instalador</button>';
 else if(license?.status==='active')installerBody='<p><b>Instalador ativo nesta conta.</b></p><p class="sub">Para trocar de computador ou reinstalar, peça à equipe Tokai uma nova liberação. O botão de download aparece aqui quando ela for liberada.</p>';
 else if(license)installerBody='<p><b>Pacote já baixado.</b></p><p class="sub">Ele ainda não foi ativado. Se precisar baixar de novo, peça uma nova liberação à equipe Tokai.</p>';
 else installerBody='<p><b>Aguardando liberação da equipe Tokai.</b></p><p class="sub">Quando a equipe liberar, o botão de download aparece aqui (atualize a página). O download é de uso único.</p>';
 const message=copyMessage?'<div class="alert">'+esc(copyMessage)+'</div>':'';
 return heading('Copy Trading','Sua conta, instalador, proteção diária e atividade do EA.')+copyRequirement(agent.expected_account)+message+'<div class="grid g3">'+metric('CONTA MT5',esc(agent.expected_account),esc(agent.broker_server))+metric('STATUS',esc(state),'Último contato: '+esc(lastSeen))+metric('LIMITE DIÁRIO',esc(limit)+'%','Ao atingir, encerra as posições e pausa o dia (com o robô ligado)')+'</div><div class="grid g2">'+card('Meu instalador',installerBody)+card('Proteção de perda',preferences)+'</div>'+card('Sua assinatura','<p><b>Copy Trading liberado</b>'+ (membership.access_until?'<br><span class="sub">Válido até '+esc(dateValue(membership.access_until))+'</span>':'<br><span class="sub">Acesso vitalício</span>')+'</p><p class="sub">O EA não recebe nem armazena sua senha da corretora.</p>')+card('Atividade recente',history);
}
const feedTabs=()=>identity?.role==='reader'&&identity.plan_code==='copy'?'':`<div class="access-tabs feed-tabs" role="tablist"><button class="${feed==='copy'?'active':''}" data-feed="copy" role="tab">Mirror Trader</button><button class="${feed==='radar'?'active':''}" data-feed="radar" role="tab">Radar Trader</button></div>`;
const radarBanner=()=>`<div class="radar-banner on" role="status"><img class="radar-logo" src="icons/radar-trader-192.png" alt="Radar Trader" width="64" height="64"><div class="radar-who"><b>Radar Trader</b></div><small>Conta educativa. Não é recomendação de entrada nem de investimento.</small></div>`;
const mirrorBanner=()=>`<div class="radar-banner on" role="status"><img class="radar-logo" src="icons/mirror-trader-192.png" alt="Mirror Trader" width="64" height="64"><div class="radar-who"><b>Mirror Trader</b></div><small>Conta espelho (copy trade). Entradas e saídas em tempo real.</small></div>`;
const radarChips=(removable)=>`<div class="radar-chips">${radarTeam.map(n=>`<span class="radar-chip"><button type="button" class="btn${n===radarProf?' goldbtn':''}" data-radar-name="${esc(n)}">${esc(n)}</button>${removable?`<button type="button" class="radar-x" data-radar-remove="${esc(n)}" aria-label="Remover ${esc(n)} da lista" title="Remover da lista">×</button>`:''}</span>`).join('')}<button type="button" class="btn" data-radar-name="">Ninguém operando</button></div>`;
function radarCard(adm){
 if(adm)return '';
 return card('Sobre o Radar','<img class="radar-art" src="icons/radar-trader-logo.png" alt="Radar Trader" width="210" height="207"><p>O Radar Trader mostra as entradas de uma conta <b>educativa</b> operada pela equipe Tokai.</p><p class="sub">Não é recomendação de entrada nem de investimento. Para acompanhar a conta espelho, use a aba Mirror Trader.</p>');
}
function radarAdminCard(){return '';}
document.addEventListener('click',async e=>{
 const f=e.target.closest?.('[data-feed]');
 if(f){const v=f.dataset.feed==='radar'?'radar':'copy';if(v!==feed){feed=v;data=emptyData();error='';px={mark:null,point:null,action:null};pxSig='';pxLast=null;render();refresh(true);}return;}
 const b=e.target.closest?.('[data-radar-name],[data-radar-remove],[data-radar-add]');if(!b||identity?.role!=='admin')return;
 let body;
 if(b.dataset.radarAdd!==undefined){const v=(document.getElementById('radar-new-name')?.value||'').trim();if(!v)return;body={name:v};}
 else if(b.dataset.radarRemove!==undefined)body={remove:b.dataset.radarRemove};
 else body={name:b.dataset.radarName};
 b.disabled=true;
 try{const r=await api('/v1/admin/radar/operator',body);radarProf=r.professor||null;radarTeam=r.team||[];if(data&&feed==='radar')data.professor=radarProf;adminMessage=radarProf?'Operando agora no Radar: '+radarProf:'Radar sem operador no momento.';}
 catch(x){adminMessage=x.message;}
 render();
});
function bodyForPage(online){
 const s=data?.state,currency=esc(s?.currency||''),pending=empty(waiting);
 const status=online?'Recebendo dados':s?'Sem transmissão recente':waiting;
 const last=data?.received_at?new Date(data.received_at).toLocaleString(LOC(),{timeZone:'Asia/Tokyo'})+' (Japão)':'aguardando';
 if(page==='home')return feedTabs()+`<div class="home-heading">${heading('Visão geral',feed==='radar'?'Radar Trader · conta educativa · XAUUSD.':'Acompanhe o robô e as operações do XAUUSD.')}</div>`+`<div class="grid g4 home-summary">${metric('CONEXÃO MT5',online?'● Conectado':'● Offline','Estado do monitor; não confirma atividade do robô')}${metric('XAUUSD (OURO)',s?num(s.bid):'—',s?'Último bid recebido':waiting)}${metric('OPERAÇÕES ABERTAS',s?s.positions.length:'—','Última sincronização')}${metric('RESULTADO FLUTUANTE',s?num(s.positions.reduce((a,p)=>a+p.profit,0))+' '+currency:'—','Posições abertas; não é o resultado do dia')}</div><div class="home-daily">${dailyResult()}</div><div class="grid g2 home-chart-and-executions">${chart()}${card('Últimas execuções',data?.deals?.length?tradeHistory():pending,'last-executions-card')}</div><div class="home-open-positions">${card('Posições abertas',positions())}</div>`;
 if(page==='market')return feedTabs()+(feed==='radar'?heading('Radar Trader','Conta educativa · XAUUSD')+radarBanner():heading('Mirror Trader','Candles e operações marcadas · XAUUSD')+mirrorBanner())+`<div class="grid g3" style="margin-bottom:14px">${metric('BID / ASK',s?num(s.bid)+' / '+num(s.ask):'—','Última cotação recebida')}${metric('CONEXÃO',online?'Conectado':'Offline',status)}${metric('PERÍODO',tf,'Candles da mesma conta MT5')}</div>`+`<div class="market-split${feed==='radar'?'':' solo'}">${chart()}${feed==='radar'?`<div id="px-wrap"${chartExpanded?' style="display:none"':''}>${pxInner()}</div>`:''}</div>`+`<div class="grid g2" style="margin-top:14px">${card('Histórico relacionado','<div class="px-hist">'+(data?.deals?.length?tradeHistory():pending)+'</div>')}${card('Como ler os marcadores','<div class="row">Entrada de compra <span class="pill green">COMPRA</span></div><div class="row">Entrada de venda <span class="pill red">VENDA</span></div><div class="row">Saída da operação <span class="pill gold">SAÍDA</span></div><p class="sub">Marcadores indicam execuções recebidas dentro do período visível. Saídas parciais e reversões são identificadas nos detalhes.</p>')}</div>`;
 if(page==='campeonato')return campeonatoPage();
 if(page==='trades')return heading('Operações','Posições abertas na última sincronização.')+card('Posições da conta principal',positions());
 if(page==='history')return heading('Histórico de operações','Entradas, saídas e resultados recebidos do MT5.')+card('Histórico',tradeHistory());
 if(page==='copyguide')return copyGuidePage();
 if(page==='copy')return identity?.role==='admin'?copyPage():studentCopyPage();
 if(page==='connect')return heading('Conectar MT5','Monitor da conta principal. Todos os computadores da equipe usam o mesmo pacote.')+`<div class="grid g2">${card('Conta principal',`<div class="listitem"><div class="symbol">M</div><div class="desc"><b>MetaTrader 5</b><small>${esc(data?.state?.operator?.name?'Computador: '+data.state.operator.name:'Computador não identificado (chave antiga)')}</small></div><span class="pill ${online?'green':'gold'}">${online?'Conectada':'Aguardando'}</span></div><p>Status: <b>${status}</b></p><p>Último recebimento: ${last}</p><p class="sub">Instale o TokaiMonitor em um gráfico separado. A senha da corretora permanece no terminal.</p>`)}${card('Etapas da integração',`<div class="checkrow">Servidor e painel <span class="pill green">Disponíveis</span></div><div class="checkrow">Monitor no MT5 <span class="pill ${online?'green':'gold'}">${online?'Enviando agora':'Sem envio recente'}</span></div><div class="checkrow">Candles <span class="pill ${(()=>{const t=data?.state?.candles_received_at;return t&&Date.now()-t<30000?'green':'gold';})()}">${(()=>{const t=data?.state?.candles_received_at;return t&&Date.now()-t<30000?'Recebendo':'Aguardando velas do monitor';})()}</span></div><div class="checkrow">Notificações <span class="pill green">Disponíveis para ativar</span></div><p class="sub">Mantenha o Windows virtual, o MT5 e o monitor abertos. A suspensão do Mac interrompe o envio.</p>`)}</div>`;
 if(page==='users'&&identity?.role==='admin')return usersPage();
 return empty('Página indisponível.');
}
function bindChart(){
 const box=document.getElementById('candle-scroll');
 if(!box)return;
 {const mw=Math.round(box.clientWidth),mh=Math.round(box.parentElement?.clientHeight||0);if(mw>0&&mh>0&&(Math.abs(mw-chartBoxW)>1||Math.abs(mh-chartBoxH)>1)){chartBoxW=mw;chartBoxH=mh;render();return;}}
 box.scrollLeft=followCandles?box.scrollWidth:chartScrollLeft;
 const button=document.getElementById('follow-candles');
 const label=()=>{if(button){button.textContent=followCandles?'Acompanhando última vela':'Voltar à última vela';button.setAttribute('aria-pressed',String(followCandles));}};
 box.onscroll=()=>{chartScrollLeft=box.scrollLeft;followCandles=box.scrollWidth-box.clientWidth-box.scrollLeft<=12;label();};
 box.ondblclick=e=>{const rect=box.getBoundingClientRect();if(e.clientY<rect.bottom-18){chartYPan=0;render();}};
 box.onpointerdown=e=>{
  if(e.button!==0)return;const rect=box.getBoundingClientRect();if(e.clientY>=rect.bottom-18)return;
  e.preventDefault();const startY=e.clientY,startPan=chartYPan,plotHeight=Math.max(120,rect.height-57),scale=chartYScale;let scheduled=false,lastY=startY;
  document.body.style.userSelect='none';box.style.cursor='grabbing';
  const move=event=>{lastY=event.clientY;if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;chartYPan=Math.max(-3,Math.min(3,startPan+(lastY-startY)/(plotHeight*scale)));render();});};
  const stop=()=>{document.body.style.userSelect='';window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',stop);window.removeEventListener('pointercancel',stop);};
  window.addEventListener('pointermove',move);window.addEventListener('pointerup',stop);window.addEventListener('pointercancel',stop);
 };
 if(button)button.onclick=()=>{followCandles=true;box.scrollLeft=box.scrollWidth;chartScrollLeft=box.scrollLeft;label();};
 const axis=box.parentElement?.querySelector?.('[data-price-axis]');
 if(axis){
  axis.ondblclick=()=>{chartYScale=1;chartYPan=0;render();};
  axis.onpointerdown=e=>{
   e.preventDefault();const startY=e.clientY,startScale=chartYScale;let scheduled=false,lastY=startY;
   const move=event=>{lastY=event.clientY;if(scheduled)return;scheduled=true;requestAnimationFrame(()=>{scheduled=false;chartYScale=Math.max(.25,Math.min(8,startScale*Math.exp((startY-lastY)/120)));render();});};
   const stop=()=>{window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',stop);window.removeEventListener('pointercancel',stop);};
   window.addEventListener('pointermove',move);window.addEventListener('pointerup',stop);window.addEventListener('pointercancel',stop);
  };
 }
 label();
}
function arrangeLandscapeChartControls(){if(!chartExpanded||!window.matchMedia('(min-width:651px) and (max-width:1180px) and (orientation:landscape)').matches)return;const toolbar=document.querySelector('.chart-expanded .chart-toolbar'),controls=document.querySelector('.chart-expanded .chart-controls'),status=toolbar?.querySelector('.chart-status');if(toolbar&&controls&&status)toolbar.insertBefore(controls,status);}
let selectHold=false;
function render(){
 if(!token||!identity||!data){login();return;}
 if(selectHold)return;
 updateNav();if(!nav.some(n=>n[0]===page))page=nav[0]?.[0]||'home';
 const online=data.online&&!error&&Date.now()-data.received_at<30000;
 lastCandleStale=!!data.state?.candles_received_at&&Date.now()-data.state.candles_received_at>30000;
 const message=error?esc(error):online?'Dados recebidos do MT5.':data.received_at?'Sem conexão recente. Exibindo o último recebimento.':waiting+'. Nenhuma operação recebida ainda.';
  document.body?.classList?.toggle('chart-fullscreen',chartExpanded);
 const keepScroll=[...document.querySelectorAll('.execution-scroll')].map(e=>e.scrollTop),keepY=window.scrollY;
 root.innerHTML=`<div class="app"><aside class="side"><div class="brand"><img class="brand-logo" src="icons/icon-192.png" alt="TRADE ROOM"><div><b>TRADE <em>ROOM</em></b><small>TOKAI INVEST</small></div></div><div class="navlabel">PAINEL</div><nav class="nav">${nav.map(([id,icon,t])=>`<button data-page="${id}" class="${page===id?'active':''}">${ico3d(icon)}<span>${t}</span></button>`).join('')}</nav><div class="side-note"><b>● ${online?'MT5 conectado':'Aguardando MT5'}</b><br>Sinais disponíveis para consulta.<br>Ative os alertas neste aparelho.</div><button class="btn" id="logout">Sair</button></aside><main class="main"><header class="top"><img class="top-brand" src="icons/icon-192.png" alt="TOKAI INVEST"><strong>${nav.find(n=>n[0]===page)[2]}</strong><div class="tools"><span class="badge">SINAIS</span><button id="refresh">Atualizar</button><button id="header-logout">Sair</button></div></header><div class="content"><div class="alert" role="status">${message}</div>${window.tokaiPush?.html()||''}${bodyForPage(online)}</div></main></div><nav class="bottomnav">${nav.filter(n=>n[0]!=='connect').map(n=>{const id=n[0];return `<button data-page="${id}" class="${page===id?'active':''}"><span>${ico3d(n[1])}</span>${n[2]}</button>`;}).join('')}</nav>`;
 arrangeLandscapeChartControls();
 document.querySelectorAll('.execution-scroll').forEach((e,i)=>{if(keepScroll[i])e.scrollTop=keepScroll[i];});if(keepY&&Math.abs(window.scrollY-keepY)>2)window.scrollTo(0,keepY);
 document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{page=b.dataset.page;if(page!=='market'&&page!=='home'&&feed!=='copy'){feed='copy';data=emptyData();px={mark:null,point:null,action:null};pxSig='';pxLast=null;}render();window.scrollTo(0,0);if(page==='users')loadUsers();if(page==='campeonato')loadArena();if(page==='copy')loadCopy();if(page==='copyguide')loadCopyGuide();});
 document.getElementById('copy-retry')?.addEventListener('click',loadCopy);
  document.getElementById('arena-demo')?.addEventListener('click',()=>{arena.demo=!arena.demo;render();});
 document.getElementById('arena-form')?.addEventListener('submit',async e=>{e.preventDefault();const btn=e.submitter;if(btn)btn.disabled=true;try{await api('/v1/arena/register',{nickname:document.getElementById('arena-nick').value,account:document.getElementById('arena-account').value,server:document.getElementById('arena-server').value,consent:document.getElementById('arena-consent').checked});await loadArena();}catch(err){arena.msg=err.message;render();}});
 document.getElementById('arena-download')?.addEventListener('click',async e=>{const b=e.currentTarget;b.disabled=true;try{await downloadArenaPackage();arena.msg='';}catch(err){arena.msg=err.message;}b.disabled=false;if(arena.msg)render();});
 document.querySelectorAll('[data-arena-decide]').forEach(b=>b.onclick=async()=>{const [id,status]=b.dataset.arenaDecide.split('|');b.disabled=true;try{await api('/v1/admin/arena/decide',{user_id:id,status});await loadArena();}catch(err){arena.msg=err.message;render();}});
 document.getElementById('copy-student-terms')?.addEventListener('submit',async e=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;try{await api('/v1/copy/terms',{terms_accepted:document.getElementById('copy-terms-accepted')?.checked===true,terms_version:'signals-copy-risk-v2'});await loadCopy();copyMessage='Termo de risco aceito.';render();}catch(x){copyMessage=x.message;render();}});
 document.getElementById('copy-student-installer')?.addEventListener('click',async e=>{const button=e.currentTarget;if(button.dataset.reissue==='1'&&!window.confirm('Gerar um novo pacote e invalidar o pacote anterior (a licença antiga deixa de funcionar)?'))return;button.disabled=true;try{await downloadStudentCopyInstaller();await loadCopy();copyMessage='Instalador individual baixado. Guarde o pacote e instale somente na conta vinculada.';render();}catch(x){copyMessage=x.message;render();}});

 document.getElementById('copy-preferences-form')?.addEventListener('submit',async e=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;try{await api('/v1/copy/preferences',{daily_loss_percent:Number(document.getElementById('copy-my-loss').value)});copyMessage='Seu limite diário foi atualizado.';await loadCopy();copyMessage='Seu limite diário foi atualizado.';render();}catch(x){copyMessage=x.message;render();}});
 document.getElementById('copy-membership-form')?.addEventListener('submit',async e=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;try{await api('/v1/admin/copy/memberships',{user_id:document.getElementById('copy-membership-user').value,status:document.getElementById('copy-membership-status').value,access_until:document.getElementById('copy-membership-until').value});copyMessage='Assinatura Copy atualizada.';await loadCopy();copyMessage='Assinatura Copy atualizada.';render();}catch(x){copyMessage=x.message;render();}});
 document.getElementById('copy-agent-form')?.addEventListener('submit',async e=>{e.preventDefault();try{await api('/v1/admin/copy/agents',{user_id:document.getElementById('copy-user').value,expected_account:document.getElementById('copy-account').value,broker_server:document.getElementById('copy-server').value,daily_loss_percent:Number(document.getElementById('copy-agent-loss').value)});copyMessage='Conta MT5 cadastrada.';await loadCopy();}catch(x){copyMessage=x.message;render();}});
  const copyUser=document.getElementById('copy-user');
  const fillRegisteredAccount=()=>{const option=copyUser?.options?.[copyUser.selectedIndex];if(!option)return;const account=document.getElementById('copy-account'),server=document.getElementById('copy-server');if(account&&option.dataset.account)account.value=option.dataset.account;if(server&&option.dataset.server)server.value=option.dataset.server;};
  copyUser?.addEventListener('change',fillRegisteredAccount);
 document.getElementById('copy-license-link')?.addEventListener('click',async()=>{const id=document.getElementById('copy-license-agent')?.value;if(!id){copyMessage='Selecione a conta cadastrada.';render();return;}try{const r=await api('/v1/admin/copy/links',{agent_id:id});let copied=false;try{await navigator.clipboard.writeText(r.url);copied=true;}catch{}copyMessage='Download liberado na área do aluno (uso único, vale 24 h; libera de novo ao gerar outro). Link direto'+(copied?' — copiado':'')+': '+r.url;render();}catch(x){copyMessage=x.message;render();}});
 document.getElementById('copy-license-form')?.addEventListener('submit',async e=>{e.preventDefault();const button=e.target.querySelector('button');button.disabled=true;try{await downloadCopyInstaller(document.getElementById('copy-license-agent').value);copyMessage='Pacote individual baixado. A licença foi vinculada à conta e a licença anterior, se existia, foi revogada.';render();}catch(x){copyMessage=x.message;render();}});
 document.getElementById('copy-license-revoke')?.addEventListener('click',async()=>{if(!window.confirm('Revogar a licença deste agente?'))return;try{await api('/v1/admin/copy/licenses/revoke',{agent_id:document.getElementById('copy-license-agent').value});copyMessage='Licença revogada.';await loadCopy();}catch(x){copyMessage=x.message;render();}});
 document.getElementById('copy-settings-form')?.addEventListener('submit',async e=>{e.preventDefault();try{await api('/v1/admin/copy/settings',{execution_mode:document.getElementById('copy-mode').value,max_daily_loss_percent:Number(document.getElementById('copy-loss').value)});await loadCopy();}catch(x){copyMessage=x.message;render();}});
 document.querySelectorAll('[data-tf]').forEach(b=>b.onclick=()=>{tf=b.dataset.tf;followCandles=true;chartScrollLeft=0;chartYScale=1;chartYPan=0;render();});
 document.getElementById('zoom-in')?.addEventListener('click',()=>{chartZoom=Math.min(4,Number((chartZoom+.25).toFixed(2)));followCandles=true;render();});
 document.getElementById('zoom-out')?.addEventListener('click',()=>{chartZoom=Math.max(1,Number((chartZoom-.25).toFixed(2)));followCandles=true;render();});
  ['toggle-chart-expanded','toggle-chart-expanded-mobile'].forEach(id=>document.getElementById(id)?.addEventListener('click',()=>{chartExpanded=!chartExpanded;if(window.innerWidth>650){try{if(chartExpanded&&!document.fullscreenElement)document.documentElement.requestFullscreen?.().catch(()=>{});else if(!chartExpanded&&document.fullscreenElement)document.exitFullscreen?.().catch(()=>{});}catch{}}render();}));
 bindChart();
 
 document.getElementById('hist-range')?.addEventListener('change',e=>{histRange=e.target.value;render();});
 document.getElementById('refresh').onclick=()=>page==='users'?loadUsers():page==='copy'?loadCopy():page==='copyguide'?loadCopyGuide():refresh();
 if(page==='users')bindAdmin();
 window.tokaiPush?.bind(api,render);
 syncLive();
 document.querySelectorAll('#logout,#header-logout').forEach(b=>b.onclick=logout);
}
async function refresh(force=true){
 if(busy||!token)return;busy=true;const current=token;
 let changed=force;
 try{
  if(!identity){const me=await api('/v1/me',undefined,current);if(current!==token)return;identity=me.user;updateNav();await window.tokaiPush?.restore(api).catch(()=>{});}
  const copyOnly=identity?.role==='reader'&&identity.plan_code==='copy';
  const wantFeed=feed;const result=copyOnly?(data||{online:false,received_at:null,state:null,deals:[]}):await api(wantFeed==='radar'?'/v1/radar/state':'/v1/state',undefined,current);if(current!==token||wantFeed!==feed)return;if(wantFeed==='radar'&&!copyOnly){radarProf=result.professor||null;if(result.team)radarTeam=result.team;}
  const candleStale=d=>!!d?.state?.candles_received_at&&Date.now()-d.state.candles_received_at>30000;
  changed=changed||!data||!!error||data.received_at!==result.received_at||data.online!==result.online||data.professor!==result.professor||lastCandleStale!==candleStale(result);
  result.localArrival=(data&&data.received_at===result.received_at&&data.localArrival)?data.localArrival:Date.now();data=result;error='';
 }catch(e){if(current!==token)return;if(e.status===401){clearAccess();error='Sessão encerrada ou acesso indisponível. Entre novamente.';}else error='Não foi possível atualizar. Os dados podem estar desatualizados.';}
 finally{busy=false;if(current===token||!token){if(page!=='users'&&page!=='copy'&&page!=='copyguide'&&page!=='campeonato'&&(changed||error))render();}}
}
// One request at a time; hidden tabs stop polling. Offline/error retries stay at 1s.
let nextRefreshAt=0;
setInterval(()=>{if(!document.hidden&&Date.now()>=nextRefreshAt){nextRefreshAt=Date.now()+(!error&&data?.online?500:1000);refresh(false);}liveTick();},500);
document.addEventListener('focusin',e=>{if(e.target?.tagName==='SELECT')selectHold=true;});document.addEventListener('change',e=>{if(e.target?.tagName==='SELECT')selectHold=false;},true);document.addEventListener('focusout',e=>{if(e.target?.tagName==='SELECT'){selectHold=false;if(token&&identity&&data)setTimeout(render,80);}});
document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement&&chartExpanded&&window.innerWidth>650){chartExpanded=false;render();}else if(document.fullscreenElement&&chartExpanded){setTimeout(render,120);}});document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});let chartOrientationTimer;if(typeof window.addEventListener==='function')window.addEventListener('resize',()=>{if(token&&identity&&data&&(chartExpanded||page==='market'||page==='home')){clearTimeout(chartOrientationTimer);chartOrientationTimer=setTimeout(render,120);}});
try{api('/v1/config',undefined,'').then(c=>{if(c&&c.room&&!roomMode){roomMode=true;updateNav();if(!token&&!bootSso&&!inviteCode)login();else if(identity)render();}}).catch(()=>{});}catch{}
if(ssoTicket){const t=ssoTicket;ssoTicket='';root.innerHTML='<div class="empty">Entrando…</div>';(async()=>{try{const r=await api('/v1/auth/sso',{ticket:t},'');token=r.token;identity=r.user;remember();updateNav();error='';page='home';await window.tokaiPush?.restore(api).catch(()=>{});await refresh();}catch(e){clearAccess();error=e.message;login();}})();}else if(inviteCode){clearAccess();login();}else if(token){root.innerHTML='<div class="empty">Verificando acesso…</div>';refresh();}else login();



/* ===== Janela AO VIVO (YouTube) — fica fora do #root para o vídeo não recarregar a cada atualização da tela ===== */
let livePos=null;try{livePos=JSON.parse(localStorage.getItem('tokai.lw.pos')||'null');}catch{}
function liveClamp(w,x,y){const W=window.innerWidth,H=window.innerHeight,bw=w.offsetWidth||300,bh=w.offsetHeight||190;return{x:Math.min(Math.max(0,x),Math.max(0,W-bw)),y:Math.min(Math.max(0,y),Math.max(0,H-bh))};}
function liveApplyPos(w){
 const st=w.style;
 if(!livePos||w.classList.contains('lw-big')){st.left=st.top=st.right=st.bottom='';return;}
 const p=liveClamp(w,livePos.x,livePos.y);st.left=p.x+'px';st.top=p.y+'px';st.right='auto';st.bottom='auto';
}
function liveDrag(w){
 const bar=w.querySelector('.lw-bar');let off=null;
 bar.addEventListener('pointerdown',e=>{if(e.target.closest('button')||w.classList.contains('lw-big'))return;const r=w.getBoundingClientRect();off={dx:e.clientX-r.left,dy:e.clientY-r.top};try{bar.setPointerCapture(e.pointerId);}catch{}w.classList.add('lw-dragging');e.preventDefault();});
 bar.addEventListener('pointermove',e=>{if(!off)return;livePos=liveClamp(w,e.clientX-off.dx,e.clientY-off.dy);liveApplyPos(w);});
 const end=()=>{if(!off)return;off=null;w.classList.remove('lw-dragging');try{localStorage.setItem('tokai.lw.pos',JSON.stringify(livePos));}catch{}};
 bar.addEventListener('pointerup',end);bar.addEventListener('pointercancel',end);
 window.addEventListener('resize',()=>liveApplyPos(w));window.addEventListener('orientationchange',()=>setTimeout(()=>liveApplyPos(w),250));
}
function liveEl(){
 let w=document.getElementById('live-window');if(w&&w.querySelector)return w;
 w=document.createElement('div');w.id='live-window';w.hidden=true;
 w.innerHTML='<div class="lw-bar"><span class="lw-dot"></span><b id="lw-label">AO VIVO</b><span class="lw-spacer"></span><button type="button" id="lw-size" aria-label="Ampliar">Ampliar</button><button type="button" id="lw-min" aria-label="Minimizar">–</button></div><div class="lw-video"><iframe title="Transmissão ao vivo" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" loading="lazy"></iframe><div class="lw-off"><img src="brand/traderoom-logo.png" alt="TRADE ROOM"><span>Sem transmissão no momento</span></div></div>';
 document.body.appendChild(w);liveDrag(w);
 w.querySelector('#lw-size').onclick=()=>{liveSize=liveSize==='big'?'mini':'big';liveClosed=false;syncLive();};
 w.querySelector('#lw-min').onclick=()=>{liveClosed=!liveClosed;syncLive();};
 return w;
}
function syncLive(){try{
 const show=!!(token&&identity&&page==='market');
 let w=document.getElementById('live-window');
 if(!show){if(w&&w.querySelector){if(liveShownUrl){w.querySelector('iframe').src='about:blank';liveShownUrl='';}w.hidden=true;}return;}
 w=liveEl();
 const live=!!(liveInfo?.enabled&&liveInfo.embed_url);
 w.hidden=false;w.classList.toggle('lw-offline',!live);w.classList.toggle('lw-big',liveSize==='big'&&!liveClosed);w.classList.toggle('lw-closed',liveClosed);
 liveApplyPos(w);w.querySelector('#lw-label').textContent=live?'AO VIVO':'OFFLINE';
 w.querySelector('#lw-size').textContent=liveSize==='big'?'Reduzir':'Ampliar';
 w.querySelector('#lw-min').textContent=liveClosed?'Mostrar':'–';
 const f=w.querySelector('iframe'),url=live&&!liveClosed?liveInfo.embed_url:'';
 if(url!==liveShownUrl){liveShownUrl=url;f.src=url||'about:blank';}
}catch{}}
async function loadLive(){
 if(!token||!identity)return;
 try{const r=await api('/v1/live');liveInfo=r;liveFetched=true;if(r.enabled===false)liveClosed=false;syncLive();}catch{liveFetched=true;}
}
let liveNextAt=0;
function liveTick(){if(!token||!identity||Date.now()<liveNextAt)return;if(page==='market'||!liveFetched){liveNextAt=Date.now()+(liveFetched?15000:1500);loadLive();}}
function liveAdminCard(){
 const a=adminLive||{},on=!!a.enabled;
 return card('Transmissão ao vivo (aba Mercado)','<p class="sub">Mostra uma janelinha <b>AO VIVO</b> na aba Mercado dos alunos. Inicie a transmissão no YouTube (pelo OBS) e cole aqui o <b>link da transmissão</b> (youtube.com/watch?v=… ou youtube.com/live/…). Se a transmissão for <b>pública</b>, pode usar o link do canal no formato youtube.com/channel/UC…: aí não precisa trocar a cada live. Links com @nome não funcionam.</p><div class="field"><label for="live-source">Link da transmissão ou ID</label><input id="live-source" type="text" autocomplete="off" placeholder="https://www.youtube.com/watch?v=..." value="'+esc(a.source||'')+'"></div><div class="row"><span>Status: <b class="'+(on?'green':'muted')+'">'+(on?'Ao vivo ligado (alunos veem a janela)':'Desligado')+'</b></span></div><div class="tools"><button class="btn goldbtn" type="button" id="live-save">Salvar e ligar</button><button class="btn" type="button" id="live-toggle">'+(on?'Desligar':'Ligar')+'</button></div>'+(liveAdminMsg?'<p class="sub" role="status">'+esc(liveAdminMsg)+'</p>':''));
}
function bindLiveAdmin(){
 const act=async body=>{liveAdminMsg='';try{adminLive=await api('/v1/admin/live',body);liveInfo={enabled:adminLive.enabled,embed_url:adminLive.embed_url};liveAdminMsg=adminLive.enabled?'Ao vivo ligado.':'Ao vivo desligado.';}catch(e){liveAdminMsg=e.message;}render();};
 document.getElementById('live-save')?.addEventListener('click',()=>act({source:document.getElementById('live-source').value,enabled:true}));
 document.getElementById('live-toggle')?.addEventListener('click',()=>act({enabled:!(adminLive&&adminLive.enabled),...(document.getElementById('live-source').value.trim()&&!(adminLive&&adminLive.enabled)?{source:document.getElementById('live-source').value}:{})}));
}
