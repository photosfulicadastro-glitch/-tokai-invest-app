import http from 'node:http';
import {createPush} from './push.mjs';
import {createAuth,HttpError,readJson,TERMS_VERSION} from './auth.mjs';
import {createIntegration} from './integration.mjs';
import {parseLiveSource,embedUrl} from './live-source.mjs';
import {sqliteStore,postgresStore} from './storage.mjs';
import {ARENA,computeStudent,eligible,issueText,seasonInfo} from './arena.mjs';
import {createHash,timingSafeEqual,randomBytes,randomUUID} from 'node:crypto';
import {readFile,access} from 'node:fs/promises';
const hash=s=>createHash('sha256').update(s).digest();
const u16=n=>{const b=Buffer.alloc(2);b.writeUInt16LE(n&0xffff);return b;};
const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n>>>0);return b;};
const crc32=data=>{let crc=0xffffffff;for(const byte of data){crc^=byte;for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return(crc^0xffffffff)>>>0;};
// Arquivo ZIP sem compressão para não depender de bibliotecas externas no servidor.
const zip=entries=>{let offset=0;const local=[],central=[];for(const entry of entries){const name=Buffer.from(entry.name,'utf8'),body=Buffer.isBuffer(entry.body)?entry.body:Buffer.from(entry.body,'utf8'),sum=crc32(body);const part=Buffer.concat([Buffer.from([0x50,0x4b,0x03,0x04]),u16(20),u16(0x800),u16(0),u16(0),u16(0),u32(sum),u32(body.length),u32(body.length),u16(name.length),u16(0),name,body]);local.push(part);central.push(Buffer.concat([Buffer.from([0x50,0x4b,0x01,0x02]),u16(20),u16(20),u16(0x800),u16(0),u16(0),u16(0),u32(sum),u32(body.length),u32(body.length),u16(name.length),u16(0),u16(0),u16(0),u16(0),u32(0),u32(offset),name]));offset+=part.length;}const directory=Buffer.concat(central),end=Buffer.concat([Buffer.from([0x50,0x4b,0x05,0x06]),u16(0),u16(0),u16(entries.length),u16(entries.length),u32(directory.length),u32(offset),u16(0)]);return Buffer.concat([...local,directory,end]);};
const cleanSetValue=value=>String(value??'').replace(/[\r\n]/g,'').trim();
const MASTER_LABEL='CONTA MÃE';
const RADAR_LABEL='RADAR TRADER';
const isRadarName=n=>typeof n==='string'&&(n===RADAR_LABEL||n.startsWith(RADAR_LABEL+' · '));
const bi=(pt,en)=>({error:pt,error_en:en});
const applyHits=new Map();
const ARENA_PREFIX='CAMPEONATO · ';
const isArenaName=n=>typeof n==='string'&&n.startsWith(ARENA_PREFIX);
const zipName=name=>'tokai-monitor-'+name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)+'.zip';
const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function monitorZip({key,name,account,origin,server=''}){
 const radar=isRadarName(name),alvo=radar?'conta Radar Trader':'conta-mãe';
 const executable=await readFile(new URL('../mt5/TokaiMonitor.ex5',import.meta.url));
 const settings=[
  '; TOKAI MONITOR — '+alvo+'. Mesmo arquivo para todos os computadores. Não compartilhe.',
  'ApiUrl='+cleanSetValue(origin).replace(/\/$/,'')+'/api',
  'IngestToken='+cleanSetValue(key),
  'Source=principal',
  'GoldSymbol=XAUUSD',
  'ExpectedAccount='+cleanSetValue(account),
  'HistoryDays=30',
  ''
 ].join('\r\n');
 const readme=[
  'TOKAI MONITOR — PACOTE DA '+alvo.toUpperCase(),
  '',
  'Este monitor apenas LÊ a '+alvo+' (login '+cleanSetValue(account)+(server?', servidor '+cleanSetValue(server):'')+') e envia os dados ao servidor Tokai. Ele não opera.',
  'Este mesmo pacote pode ser instalado em todos os computadores da equipe. Revogar a chave no painel desativa todos de uma vez.',
  '',
  'INSTALAÇÃO',
  '1. No MetaTrader 5 logado na '+alvo+(server?' (conta '+cleanSetValue(account)+' no servidor '+cleanSetValue(server)+')':'')+', abra Arquivo > Abrir Pasta de Dados > MQL5 > Experts.',
  '2. Copie TokaiMonitor.ex5 para essa pasta e reinicie o MT5 (ou clique com o botão direito em Experts > Atualizar).',
  '3. Em Ferramentas > Opções > Expert Advisors, marque Permitir WebRequest e adicione '+cleanSetValue(origin).replace(/\/$/,''),
  '4. Abra um gráfico XAUUSD (ou o símbolo de ouro da corretora) e arraste o TokaiMonitor para ele.',
  '5. Na aba Inputs, clique em Carregar e escolha TokaiMonitor.set deste pacote. Se o símbolo do ouro tiver outro nome, ajuste GoldSymbol.',
  '6. Ative Algo Trading (botão no topo do MT5) e confirme o rosto sorridente no canto do gráfico.',
  '7. No painel Tokai, em Acessos > Monitores, a coluna ÚLTIMO ENVIO deve atualizar em poucos segundos.',
  '',
  'IMPORTANTE',
  '- Deixe o relógio do Windows em horário automático; diferença acima de 5 minutos faz o servidor recusar os dados.',
  '- O monitor só envia quando o MT5 está conectado e logado exatamente na conta '+cleanSetValue(account)+'.',
  '- Não compartilhe este pacote: quem tiver o .set consegue enviar dados em nome da '+alvo+'.',
  ''
 ].join('\r\n');
 return zip([{name:'TokaiMonitor.ex5',body:executable},{name:'TokaiMonitor.set',body:settings},{name:'LEIA-ME.txt',body:readme}]);
}
// Pacote individual do aluno no campeonato: monitor somente leitura da conta DEMO.
async function arenaZip({key,account,nickname,origin,executable}){
 const exe=await readFile(executable);
 const url=cleanSetValue(origin).replace(/\/$/,'');
 const settings=[
  '; TOKAI CAMPEONATO — configuração individual de '+cleanSetValue(nickname)+'. Não compartilhe este arquivo.',
  'ApiUrl='+url+'/api',
  'IngestToken='+cleanSetValue(key),
  'ExpectedAccount='+cleanSetValue(account),
  'GoldSymbol=XAUUSD',
  'HistoryDays=90',
  'SendSeconds=5',
  ''
 ].join('\r\n');
 const D=ARENA.minDays,L=ARENA.leverage;
 const readme=[
  'TOKAI CAMPEONATO — INSTALAÇÃO (aluno: '+cleanSetValue(nickname)+')',
  'TOKAI CHAMPIONSHIP — INSTALLATION (student: '+cleanSetValue(nickname)+')',
  '',
  '=== PORTUGUÊS ===',
  'Este monitor apenas LÊ a sua conta DEMO '+cleanSetValue(account)+' e envia o resultado ao Trade Room. Ele NÃO opera e não mexe nas suas ordens.',
  '',
  'REGRAS DO CAMPEONATO',
  '- Inscrição de 1 mês; o campeonato dura 2 meses seguidos, com um único ranking.',
  '- Somente conta DEMO, em dólar (USD), tipo de conta padrão, saldo inicial US$ 10.000 e alavancagem 1:'+L+'.',
  '- Somente o ativo XAUUSD conta para o ranking.',
  '- Mínimo de '+D+' dias operados na temporada. Com menos que isso a conta é desclassificada.',
  '- Depósito ou saque na conta demo desclassifica. Conta real nunca é aceita: o monitor recusa.',
  '- O ranking oficial é pelo retorno percentual da temporada. A nota (Resultado 40%, Consistência 30%, Disciplina 30%) mostra a qualidade do seu trade.',
  '',
  'INSTALAÇÃO (MetaTrader 5 no computador, logado na conta '+cleanSetValue(account)+')',
  '1. No MT5, abra Arquivo > Abrir Pasta de Dados > MQL5 > Experts.',
  '2. Copie TokaiArena.ex5 para essa pasta e reinicie o MT5 (ou clique com o botão direito em Experts > Atualizar).',
  '3. Em Ferramentas > Opções > Expert Advisors, marque "Permitir WebRequest para as URLs listadas" e adicione: '+url,
  '4. Abra um gráfico XAUUSD e arraste TokaiArena para ele.',
  '5. Na aba Inputs, clique em Carregar e escolha o arquivo TokaiArena.set deste pacote. Se o ouro tiver outro nome na sua corretora, ajuste GoldSymbol.',
  '6. Ative o botão Algo Trading no topo do MT5.',
  '7. No canto do gráfico deve aparecer "Conectado" com o horário do último envio. Em poucos segundos você aparece no Trade Room, aba Campeonato.',
  '',
  'IMPORTANTE',
  '- Deixe o MT5 aberto para o seu resultado aparecer ao vivo. Se fechar, o ranking usa o último envio e atualiza quando você abrir de novo.',
  '- Este pacote é só seu. Quem tiver o arquivo .set consegue enviar dados em seu nome. Baixar um novo pacote invalida o anterior.',
  '- Se aparecer "Envio recusado", leia a mensagem no gráfico: ela diz o motivo (conta diferente da cadastrada, conta real, etc.).',
  '',
  '=== ENGLISH ===',
  'This monitor only READS your DEMO account '+cleanSetValue(account)+' and sends the result to Trade Room. It does NOT trade and never touches your orders.',
  '',
  'CHAMPIONSHIP RULES',
  '- Registration lasts 1 month; the championship then runs for 2 consecutive months with a single ranking.',
  '- DEMO account only, in US dollars (USD), standard account type, US$ 10,000 starting balance and 1:'+L+' leverage.',
  '- Only XAUUSD counts toward the ranking.',
  '- Minimum of '+D+' traded days in the season. With fewer, the account is disqualified.',
  '- Any deposit or withdrawal on the demo account disqualifies it. Real accounts are never accepted: the monitor refuses them.',
  '- The official ranking is by the percentage return of the season. The score (Result 40%, Consistency 30%, Discipline 30%) shows the quality of your trading.',
  '',
  'INSTALLATION (MetaTrader 5 on your computer, logged in to account '+cleanSetValue(account)+')',
  '1. In MT5, open File > Open Data Folder > MQL5 > Experts.',
  '2. Copy TokaiArena.ex5 into that folder and restart MT5 (or right-click Experts > Refresh).',
  '3. In Tools > Options > Expert Advisors, tick "Allow WebRequest for listed URL" and add: '+url,
  '4. Open an XAUUSD chart and drag TokaiArena onto it.',
  '5. In the Inputs tab, click Load and choose the TokaiArena.set file from this package. If your broker names gold differently, adjust GoldSymbol.',
  '6. Turn on the Algo Trading button at the top of MT5.',
  '7. The chart corner should show "Connected" with the time of the last upload. Within seconds you will appear in Trade Room, Championship tab.',
  '',
  'IMPORTANT',
  '- Keep MT5 open so your result shows live. If you close it, the ranking uses the last upload and updates when you reopen it.',
  '- This package is yours only. Anyone with the .set file can send data in your name. Downloading a new package invalidates the previous one.',
  '- If you see "Envio recusado" (upload refused), read the message on the chart: it gives the reason (different account, real account, etc.).',
  ''
 ].join('\r\n');
 return zip([{name:'TokaiArena.ex5',body:exe},{name:'TokaiArena.set',body:settings},{name:'LEIA-ME.txt',body:readme}]);
}
async function installerZip({license,agent,origin}){
 const apiUrl=cleanSetValue(origin).replace(/\/$/,'')+'/api';
 const settings=[
  '; TOKAI COPY — configuração individual. Não compartilhe este arquivo.',
  'ApiUrl='+apiUrl,
  'License='+cleanSetValue(license),
  'ExpectedAccount='+cleanSetValue(agent.expected_account),
  'ExpectedServer='+cleanSetValue(agent.broker_server),
  'GoldSymbol=XAUUSD',
  'LocalDailyLossPercent='+Number(agent.daily_loss_percent),
  'VolumeMultiplier=1.0',
  'TokaiMagic=41277716',
  'MaxSlippagePoints=30',
  'MasterMaxAgeSeconds=30',
  'PollSeconds=1',
  ''
 ].join('\r\n');
 const readme=[
  'TOKAI COPY — INSTALADOR INDIVIDUAL',
  '',
  'Esta instalação é vinculada à conta MT5 '+cleanSetValue(agent.expected_account)+' no servidor '+cleanSetValue(agent.broker_server)+'.',
  'A licença é única e é ativada na primeira instalação válida. Não copie ou compartilhe este pacote.',
  '',
  'INSTALAÇÃO',
  '1. No MetaTrader 5, abra Arquivo > Abrir Pasta de Dados > MQL5 > Experts.',
  '2. Copie TokaiCopyFollower.ex5 para a pasta Experts. Se o pacote trouxer somente o arquivo .mq5, abra-o no MetaEditor e compile para gerar o .ex5.',
  '3. Anexe o EA compilado a um gráfico do XAUUSD da conta vinculada.',
  '4. Em Ferramentas > Opções > Expert Advisors, adicione '+cleanSetValue(origin).replace(/\/$/,'')+' à lista de WebRequest permitido.',
  '5. Na aba Inputs do EA, use Carregar e selecione TokaiCopyFollower.set deste pacote.',
  '6. Ative Permitir negociação algorítmica quando o modo global do Copy autorizar esta conta.',
  '7. A configuração padrão consulta a conta-mãe a cada 1 segundo (PollSeconds).',
  '',
  'A senha da corretora nunca é solicitada nem enviada pela Tokai.',
  'Este EA exige conta MT5 em modo hedging; contas netting não são compatíveis.',
  'O limite diário é aplicado pelo EA (base de equity do dia, fuso do Japão, mantida após reiniciar o MT5); ele pausa somente novas entradas copiadas.',
  ''
 ].join('\r\n');
 const executable=await readFile(new URL('../mt5/TokaiCopyFollower.ex5',import.meta.url));
 return zip([{name:'TokaiCopyFollower.ex5',body:executable},{name:'TokaiCopyFollower.set',body:settings},{name:'LEIA-ME.txt',body:readme}]);
}
const allowed=(supplied,expected)=>typeof expected==='string'&&expected.length>=32&&timingSafeEqual(hash(supplied),hash(expected));
const copyServiceActive=(entry,time)=>entry?.user_status==='active'&&entry?.membership_status==='active'&&(!entry.membership_access_until||Number(entry.membership_access_until)>=time);
const copyAccessUntil=value=>{if(value===null||value==='')return null;if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return undefined;const time=Date.parse(value+'T14:59:59.999Z');return Number.isSafeInteger(time)&&time>0?time:undefined;};
export function createApi({arenaExecutable=new URL('../mt5/TokaiArena.ex5',import.meta.url),dbPath='tokai.sqlite',storage,ingestToken,viewerToken,source='principal',masterAccount='',radarAccount='',radarServer='',teamNames=[],origin='https://photosfulicadastro-glitch.github.io',now=()=>Date.now(),integration=null,portalSignupUrl=process.env.PORTAL_SIGNUP_URL||'',copyAutoRelease=process.env.COPY_AUTO_RELEASE==='1',copyEngine=process.env.COPY_ENGINE!=='0'}={}) {
 const roomOnly=!copyEngine;
 if(!ingestToken||!viewerToken||ingestToken.length<32||viewerToken.length<32||ingestToken===viewerToken)throw Error('Configure duas chaves diferentes, com pelo menos 32 caracteres');
 const db=storage||sqliteStore(dbPath);
const radarTeam=async()=>{try{const v=JSON.parse(await db.auth.settingGet('radar_team')||'[]');return Array.isArray(v)?v.filter(x=>typeof x==='string').slice(0,12):[];}catch{return [];}};
 const radarProfessor=async()=>{try{const v=JSON.parse(await db.auth.settingGet('radar_operator')||'{}');return typeof v.name==='string'&&v.name.trim()?v.name.trim().slice(0,60):null;}catch{return null;}};
 const syncPlan=async({userId,plan,status,accessUntil,now:time})=>roomOnly?undefined:await db.copy.setCopyMembership({userId,status:(plan==='copy'||plan==='signals_copy')&&status==='active'?'active':'paused',accessUntil,now:time});
 const copyHooks=roomOnly?{}:{
  taken:async(account,server)=>!!await db.copy.agentByAccount(account,server),
  create:async({userId,account,server,now:time})=>{const settings=await db.copy.settings();await db.copy.createAgent({id:randomUUID(),userId,expectedAccount:account,brokerServer:server,tokenHash:createHash('sha256').update(randomBytes(32)).digest('hex'),dailyLossPercent:Math.min(10,Number(settings.max_daily_loss_percent)),now:time});}
 };
 const auth=createAuth(db.auth,now,value=>allowed(value,viewerToken),syncPlan,copyHooks,{roomOnly,signupUrl:/^https:\/\/[^\s"'<>]+$/.test(portalSignupUrl)?portalSignupUrl:''});
 if(roomOnly)Promise.resolve(db.auth.plansToRoom()).catch(()=>console.error('Migração de planos pendente'));
 const integ=createIntegration({repo:db.auth,copy:db.copy,syncPlan,now,roomOnly,toPublic:auth.publicUser,copyHooks:{taken:async(account,server)=>!!await db.copy.agentByAccount(account,server),create:async({userId,account,server,now:time})=>{const settings=await db.copy.settings();await db.copy.createAgent({id:randomUUID(),userId,expectedAccount:account,brokerServer:server,tokenHash:createHash('sha256').update(randomBytes(32)).digest('hex'),dailyLossPercent:Math.min(10,Number(settings.max_daily_loss_percent)),now:time});}},config:integration||{keyId:process.env.INTEGRATION_KEY_ID,secret:process.env.INTEGRATION_SECRET,allowedIps:(process.env.INTEGRATION_ALLOWED_IPS||'').split(',').map(x=>x.trim()).filter(Boolean),appUrl:process.env.INTEGRATION_APP_URL||undefined}});
 const historyStart=Number(process.env.HISTORY_START_UNIX||0);
 const pushReady=createPush(db.push,{now});
 const drain=()=>pushReady.then(p=>p.drain()).catch(()=>console.error('Entrega de notificações pendente'));
 const pushTimer=setInterval(drain,2000);pushTimer.unref();
 const panelState={mark:null,point:null,action:null};let panelActionId=0;
 const server=http.createServer(async(req,res)=>{
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};
  if(req.headers.origin===origin){headers['Access-Control-Allow-Origin']=origin;headers['Access-Control-Allow-Headers']='Authorization, Content-Type';headers['Access-Control-Allow-Methods']='GET, POST, OPTIONS';}
  const send=(status,data)=>{res.writeHead(status,headers);res.end(JSON.stringify(data));};
  const sendZip=(filename,body)=>{res.writeHead(200,{...headers,'Content-Type':'application/zip','Content-Disposition':'attachment; filename="'+filename+'"','Content-Length':String(body.length)});res.end(body);};
  if(req.headers.origin&&req.headers.origin!==origin)return send(403,{error:'Origem não permitida'});
  if(req.method==='OPTIONS')return send(204,{});
  if(req.url==='/health'&&req.method==='GET'){try{await db.health();return send(200,{ok:true});}catch{return send(503,{ok:false});}}
  const dlMatch=/^\/v1\/(monitor|copy)\/download\/([A-Za-z0-9_-]{43})$/.exec((req.url||'').split('?')[0]);
  const dl=dlMatch?[dlMatch[0],dlMatch[2]]:null,dlKind=dlMatch?.[1];
  if(dl&&roomOnly&&dlKind==='copy'){res.writeHead(410,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});return res.end('O copy agora é feito direto na corretora Monaxa.');}
  if(dl){
   const hash=createHash('sha256').update(dl[1]).digest('hex');
   const html=(status,title,body,extra='')=>{res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'"});res.end('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>TOKAI INVEST</title><style>body{font-family:system-ui,sans-serif;background:#0b1b2d;color:#e8eef5;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px}main{max-width:460px;background:#10253b;border:1px solid #223348;border-radius:14px;padding:26px}h1{font-size:1.2rem;margin:0 0 10px}p{line-height:1.5;color:#b8c7d6}button{background:#f0b429;border:0;border-radius:10px;padding:12px 18px;font-weight:700;font-size:1rem;cursor:pointer}</style></head><body><main><h1>'+title+'</h1>'+body+extra+'</main></body></html>');};
   if(dlKind==='copy'){
    const gone=()=>html(410,'Link expirado ou já usado','<p>Peça um novo link à equipe Tokai.</p>');
    if(req.method==='GET'){
     const link=await db.auth.copyLinkPeek(hash,now());if(!link)return gone();
     const agent=await db.copy.agentById(link.agent_id);if(!agent)return gone();
     return html(200,'Copy TOKAI — conta '+esc(agent.expected_account),'<p>Este link funciona <b>uma única vez</b> e vale por 24 horas. Clique abaixo para baixar o pacote preparado para a conta <b>'+esc(agent.expected_account)+'</b> ('+esc(agent.broker_server)+') e siga o arquivo LEIA-ME.txt que vem dentro.</p><p>Ao baixar, a licença anterior desta conta deixa de funcionar.</p>','<form method="post"><button type="submit">Baixar pacote do Copy</button></form>');
    }
    if(req.method==='POST'){
     const link=await db.auth.copyLinkPeek(hash,now());if(!link)return gone();
     const agent=await db.copy.agentById(link.agent_id);if(!agent)return gone();
     if(!await db.copy.copyAccess(agent.user_id,now()))return html(403,'Assinatura Copy inativa','<p>A assinatura Copy desta conta está pausada ou expirada. Fale com a equipe Tokai.</p>');
     if(!await db.auth.termsAccepted(agent.user_id,TERMS_VERSION))return html(403,'Termo de risco pendente','<p>Aceite o Termo de Ciência de Riscos no painel antes de baixar o pacote.</p>');
     const used=await db.auth.copyLinkConsume(hash,now());if(!used)return gone();
     await db.copy.revokeLicenses({agentId:agent.id,now:now()});
     const license=randomBytes(32).toString('base64url');
     const issued=await db.copy.issueLicense({id:randomUUID(),agentId:agent.id,licenseHash:createHash('sha256').update(license).digest('hex'),now:now()});
     await db.copy.markLicenseDownloaded({id:issued.id,now:now()});
     const bundle=await installerZip({license,agent,origin});
     return sendZip('tokai-copy-'+agent.expected_account+'.zip',bundle);
    }
    return html(405,'Método não permitido','');
   }
   if(req.method==='GET'){
    const link=await db.auth.linkPeek(hash,now());
    if(!link)return html(410,'Link expirado ou já usado','<p>Peça um novo link para quem enviou este.</p>');
    return html(200,'Monitor TOKAI — '+esc(link.name),'<p>Este link funciona <b>uma única vez</b> e vale por 24 horas. Clique abaixo para baixar o pacote e siga o arquivo LEIA-ME.txt que vem dentro.</p>','<form method="post"><button type="submit">Baixar pacote do monitor</button></form>');
   }
   if(req.method==='POST'){
    try{await access(new URL('../mt5/TokaiMonitor.ex5',import.meta.url));}catch{return html(503,'Indisponível agora','<p>Tente novamente em alguns minutos.</p>');}
    const used=await db.auth.linkConsume(hash,now());
    if(!used)return html(410,'Link expirado ou já usado','<p>Peça um novo link para quem enviou este.</p>');
    const key=randomBytes(32).toString('base64url');
    const created=await db.auth.monitorCreate({id:randomUUID(),name:used.name,hash:createHash('sha256').update(key).digest('hex'),now:now()});
    for(const old of await db.auth.monitorList())if(old.name===used.name&&!old.revoked_at&&old.id!==created.id)await db.auth.monitorRevoke(old.id,now());
    const bundle=await monitorZip({key,name:used.name,account:used.account,origin,server:isRadarName(used.name)?radarServer:''});
    return sendZip(zipName(used.name),bundle);
   }
   return html(405,'Método não permitido','');
  }
  const token=(req.headers.authorization||'').replace(/^Bearer /,'');
  const arenaIngest=req.url==='/v1/arena/snapshot'&&req.method==='POST';
  const ingestion=(req.url==='/v1/snapshot'||req.url==='/v1/panel-hint'||req.url==='/v1/arena/snapshot')&&req.method==='POST';
  try{
   const user=allowed(token,viewerToken)?(roomOnly?{role:'admin',name:'Administrador',room:true}:{role:'admin',name:'Administrador'}):!ingestion?await auth.resolve(token):null;
   const isAdmin=user?.role==='admin';
   if(roomOnly&&/^\/v1\/(admin\/)?copy(\/|$)/.test((req.url||'').split('?')[0]))return send(410,{error:'O copy agora é feito direto na corretora Monaxa.'});
   if(req.url==='/v1/config'&&req.method==='GET')return send(200,{room:roomOnly});
   if(req.url==='/v1/admin/copy/close-all'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req),agent=typeof b.user_id==='string'?await db.copy.agentForUser(b.user_id):null;
    if(!agent)return send(404,{error:'Este aluno não tem agente Copy.'});
    await db.copy.requestCloseAll(agent.id,now());return send(200,{ok:true});
   }
   if(req.url==='/v1/admin/radar/operator'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req,2000),clean=v=>typeof v==='string'?v.replace(/\s+/g,' ').trim():'',name=clean(b.name),remove=clean(b.remove);
    if(name.length>60||remove.length>60)return send(400,{error:'Use até 60 caracteres para o nome do operador.'});
    let team=await radarTeam();
    if(remove)team=team.filter(x=>x.toLowerCase()!==remove.toLowerCase());
    else{
     await db.auth.settingSet('radar_operator',JSON.stringify({name}),now());
     if(name)team=[name,...team.filter(x=>x.toLowerCase()!==name.toLowerCase())].slice(0,12);
    }
    await db.auth.settingSet('radar_team',JSON.stringify(team),now());
    return send(200,{professor:await radarProfessor(),team});
   }
   if(req.url==='/v1/admin/monitors'&&req.method==='GET'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    return send(200,{monitors:await db.auth.monitorList(),team_names:teamNames,master_account:/^[0-9]{3,12}$/.test(String(masterAccount))?String(masterAccount):'',radar_server:String(radarServer||'').slice(0,60),radar_account:/^[0-9]{3,12}$/.test(String(radarAccount))?String(radarAccount):''});
   }
   if(req.url==='/v1/admin/monitors'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req),name=typeof b.name==='string'?b.name.trim():'';
    if(!name||name.length>80)return send(400,{error:'Informe um nome de até 80 caracteres para o computador.'});
    const key=randomBytes(32).toString('base64url');
    const monitor=await db.auth.monitorCreate({id:randomUUID(),name,hash:createHash('sha256').update(key).digest('hex'),now:now()});
    return send(201,{monitor,key});
   }
   if(req.url==='/v1/admin/monitors/package'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req),name=typeof b.name==='string'?b.name.trim():'',account=String(b.account||(isRadarName(name)?radarAccount:masterAccount)||'').trim();
    if(!name||name.length>80)return send(400,{error:'Informe um nome de até 80 caracteres para o computador.'});
    if(!/^[0-9]{3,12}$/.test(account))return send(400,{error:isRadarName(name)?'Informe o login numérico da conta MT5 do Radar.':'Informe o login numérico da conta-mãe MT5.'});
    try{await access(new URL('../mt5/TokaiMonitor.ex5',import.meta.url));}catch{return send(503,{error:'O arquivo TokaiMonitor.ex5 ainda não está no servidor.'});}
    const key=randomBytes(32).toString('base64url');
    const created=await db.auth.monitorCreate({id:randomUUID(),name,hash:createHash('sha256').update(key).digest('hex'),now:now()});
    for(const old of await db.auth.monitorList())if(old.name===name&&!old.revoked_at&&old.id!==created.id)await db.auth.monitorRevoke(old.id,now());
    const bundle=await monitorZip({key,name,account,origin,server:isRadarName(name)?radarServer:''});
    return sendZip(zipName(name),bundle);
   }
   if(req.url==='/v1/admin/monitors/link'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req),name=typeof b.name==='string'?b.name.trim():'',account=String(b.account||(isRadarName(name)?radarAccount:masterAccount)||'').trim();
    if(!name||name.length>80)return send(400,{error:'Informe um nome de até 80 caracteres para o computador.'});
    if(!/^[0-9]{3,12}$/.test(account))return send(400,{error:isRadarName(name)?'Informe o login numérico da conta MT5 do Radar.':'Informe o login numérico da conta-mãe MT5.'});
    const token=randomBytes(32).toString('base64url'),expires=now()+24*60*60*1000;
    await db.auth.linkCreate({id:randomUUID(),hash:createHash('sha256').update(token).digest('hex'),name,account,now:now(),expires});
    return send(201,{url:origin.replace(/\/$/,'')+'/api/v1/monitor/download/'+token,expires_at:expires});
   }
   if(req.url==='/v1/admin/monitors/revoke'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req);
    if(typeof b.id!=='string'||!await db.auth.monitorRevoke(b.id,now()))return send(404,{error:'Chave não encontrada ou já revogada.'});
    return send(200,{ok:true});
   }
   if(req.url==='/v1/admin/copy/overview'&&req.method==='GET'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const [settings,users,events]=await Promise.all([db.copy.settings(),db.auth.list(),db.copy.recentEvents(80)]);
    const agents=await Promise.all(users.map(async u=>({user:u,agent:await db.copy.agentForUser(u.id),membership:await db.copy.copyMembership(u.id),registration:u.requested_mt5_account?{mt5_account:u.requested_mt5_account,broker_server:u.requested_broker_server,requested_plan:u.requested_plan,terms_accepted_at:u.terms_accepted_at}:null})));
    return send(200,{settings,agents,events});
   }
   if(req.url==='/v1/admin/copy/installers'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req);if(typeof b.agent_id!=='string')return send(400,{error:'Agente inválido.'});
    const agent=await db.copy.agentById(b.agent_id);if(!agent)return send(404,{error:'Agente não encontrado.'});
    if(!await db.copy.copyAccess(agent.user_id,now()))return send(403,{error:'A assinatura Copy deste aluno está pausada ou expirada.'});
    await db.copy.revokeLicenses({agentId:agent.id,now:now()});
    const license=randomBytes(32).toString('base64url');
    const issued=await db.copy.issueLicense({id:randomUUID(),agentId:agent.id,licenseHash:createHash('sha256').update(license).digest('hex'),now:now()});
    await db.copy.markLicenseDownloaded({id:issued.id,now:now()});
    const bundle=await installerZip({license,agent,origin});
    return sendZip('tokai-copy-'+agent.expected_account+'.zip',bundle);
   }
   if(req.url==='/v1/admin/live'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req);const old=JSON.parse(await db.auth.settingGet('live')||'{}');
    let source=old.source||null;
    if(typeof b.source==='string'){const r=parseLiveSource(b.source);if(r.error)return send(400,{error:r.error});source=r;}
    const enabled=typeof b.enabled==='boolean'?b.enabled:!!old.enabled;
    if(enabled&&!source)return send(400,{error:'Informe o link da transmissão antes de ligar o Ao vivo.'});
    await db.auth.settingSet('live',JSON.stringify({source,enabled}),now());
    return send(200,{enabled,embed_url:enabled?embedUrl(source):null,source:source?(source.kind==='channel'?'channel/':'')+source.id:'',kind:source?.kind||null});
   }
   if(req.url==='/v1/admin/panel'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req,2000),t=Date.now();
    const lvl=v=>v&&(v.side==='buy'||v.side==='sell')&&Number.isInteger(v.n)&&v.n>=1&&v.n<=8?{side:v.side,n:v.n}:null;
    if(b.kind==='mark')panelState.mark=lvl(b);
    else if(b.kind==='point')panelState.point=lvl(b)?{...lvl(b),at:t}:null;
    else if(b.kind==='action'&&['close_positive','close_negative','close_all'].includes(b.type))panelState.action={type:b.type,id:++panelActionId,at:t};
    else return send(400,{error:'Comando inválido.'});
    return send(200,{ok:true});
   }
   if(req.url==='/v1/admin/copy-guide'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req,20000);
    const title=typeof b.title==='string'?b.title.trim().slice(0,80):'',text=typeof b.text==='string'?b.text.trim().slice(0,6000):'';
    let link=typeof b.link==='string'?b.link.trim():'';
    if(link){try{const u=new URL(link);if(u.protocol!=='https:')throw 0;link=u.href;}catch{return send(400,{error:'Informe um link https válido ou deixe o campo vazio.'});}}
    await db.auth.settingSet('copyguide',JSON.stringify({title,link,text}),now());
    return send(200,{title,link,text});
   }
   if(req.url==='/v1/admin/copy/links'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req);if(typeof b.agent_id!=='string')return send(400,{error:'Agente inválido.'});
    const agent=await db.copy.agentById(b.agent_id);if(!agent)return send(404,{error:'Agente não encontrado.'});
    if(!await db.copy.copyAccess(agent.user_id,now()))return send(403,{error:'A assinatura Copy deste aluno está pausada ou expirada.'});
    const token=randomBytes(32).toString('base64url'),expires=now()+24*60*60*1000;
    await db.auth.copyLinkVoid(agent.id,now());
    await db.auth.copyLinkCreate({id:randomUUID(),hash:createHash('sha256').update(token).digest('hex'),agentId:agent.id,now:now(),expires});
    return send(201,{url:origin.replace(/\/$/,'')+'/api/v1/copy/download/'+token,expires_at:expires});
   }
   if(req.url==='/v1/admin/copy/licenses/revoke'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req);if(typeof b.agent_id!=='string')return send(400,{error:'Agente inválido.'});
    await db.copy.revokeLicenses({agentId:b.agent_id,now:now()});return send(200,{ok:true});
   }
   if(req.url==='/v1/admin/copy/licenses'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req);if(typeof b.agent_id!=='string')return send(400,{error:'Agente inválido.'});
    await db.copy.revokeLicenses({agentId:b.agent_id,now:now()});
    const license=randomBytes(32).toString('base64url');const issued=await db.copy.issueLicense({id:randomUUID(),agentId:b.agent_id,licenseHash:createHash('sha256').update(license).digest('hex'),now:now()});
    return send(201,{license_id:issued.id,license,issued_at:issued.issued_at});
   }
   if(req.url==='/v1/admin/copy/settings'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req),mode=['off','demo','real','both'].includes(b.execution_mode)?b.execution_mode:null,loss=Number(b.max_daily_loss_percent);
    if(!mode||!Number.isFinite(loss)||loss<=0||loss>100)return send(400,{error:'Configuração de Copy inválida.'});
    return send(200,{settings:await db.copy.setSettings({executionMode:mode,maxDailyLossPercent:loss,now:now()})});
   }
   if(req.url==='/v1/admin/copy/memberships'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req),status=['active','paused'].includes(b.status)?b.status:null,accessUntil=copyAccessUntil(b.access_until);
    if(typeof b.user_id!=='string'||!status||accessUntil===undefined)return send(400,{error:'Assinatura Copy inválida.'});
    const users=await db.auth.list();if(!users.some(u=>u.id===b.user_id))return send(404,{error:'Aluno não encontrado.'});
    return send(200,{membership:await db.copy.setCopyMembership({userId:b.user_id,status,accessUntil,now:now()})});
   }
   if(req.url==='/v1/admin/copy/agents'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req),account=String(b.expected_account||'').trim(),server=String(b.broker_server||'').trim(),loss=Number(b.daily_loss_percent);
    if(typeof b.user_id!=='string'||!/^[0-9]{4,20}$/.test(account)||server.length<3||server.length>120||!Number.isFinite(loss)||loss<=0||loss>100)return send(400,{error:'Dados do agente inválidos.'});
    const settings=await db.copy.settings();if(loss>settings.max_daily_loss_percent)return send(400,{error:'O limite do aluno não pode superar o teto da Tokai.'});
    if(!await db.copy.copyAccess(b.user_id,now()))return send(400,{error:'Ative primeiro a assinatura Copy deste aluno.'});
    const taken=await db.copy.agentByAccount(account,server);if(taken&&taken.user_id!==b.user_id)return send(409,{error:'Esta conta MT5 já está vinculada a outro aluno.'});
    const agentToken=randomBytes(32).toString('base64url');const agent=await db.copy.createAgent({id:randomUUID(),userId:b.user_id,expectedAccount:account,brokerServer:server,tokenHash:createHash('sha256').update(agentToken).digest('hex'),dailyLossPercent:loss,now:now()});
    if(!agent)return send(409,{error:'Este aluno já possui agente Copy configurado.'});
    return send(201,{agent,token:agentToken});
   }
   
   if(req.url==='/v1/copy/me'&&req.method==='GET'){
    if(!user||isAdmin)return send(403,{error:'Acesso de aluno necessário.'});
    const [membership,agent,settings,termsAccepted]=await Promise.all([db.copy.copyMembership(user.id),db.copy.agentForUser(user.id),db.copy.settings(),db.auth.termsAccepted(user.id,TERMS_VERSION)]);
    const [events,currentLicense]=agent?await Promise.all([db.copy.eventsForAgent(agent.id,30),db.copy.currentLicenseForAgent(agent.id)]):[[],null];
    const license=currentLicense?{status:currentLicense.status,issued_at:currentLicense.issued_at,downloaded_at:currentLicense.downloaded_at,activated_at:currentLicense.activated_at,last_seen_at:currentLicense.last_seen_at}:null;
    const pending=agent?await db.auth.copyLinkPending(agent.id,now()):null;
    const autoFirst=!!(copyAutoRelease&&agent&&termsAccepted&&!pending&&copyServiceActive({user_status:'active',membership_status:membership?.status,membership_access_until:membership?.access_until},now())&&!await db.copy.anyLicense(agent.id));
    return send(200,{membership,agent,settings:{max_daily_loss_percent:settings.max_daily_loss_percent,execution_mode:settings.execution_mode},events,installer:{terms_accepted:termsAccepted,terms_version:TERMS_VERSION,license,release:{available:!!pending||autoFirst,auto:autoFirst,expires_at:pending?.expires_at??null}}});
   }
   if(req.url==='/v1/copy/terms'&&req.method==='POST'){
    if(!user||isAdmin||!['copy','signals_copy'].includes(user.plan_code))return send(403,{error:'Plano Copy necessário.'});
    const b=await readJson(req);
    if(b.terms_accepted!==true||b.terms_version!==TERMS_VERSION)return send(400,{error:'Leia e aceite o Termo de Ciência de Riscos.'});
    await db.auth.acceptTerms(user.id,TERMS_VERSION,now());return send(200,{ok:true});
   }
   if(req.url==='/v1/copy/installer'&&req.method==='POST'){
    if(!user||isAdmin||!['copy','signals_copy'].includes(user.plan_code))return send(403,{error:'Plano Copy necessário.'});
    const time=now(),[membership,agent,termsAccepted]=await Promise.all([db.copy.copyMembership(user.id),db.copy.agentForUser(user.id),db.auth.termsAccepted(user.id,TERMS_VERSION)]);
    if(!copyServiceActive({user_status:'active',membership_status:membership?.status,membership_access_until:membership?.access_until},time))return send(403,{error:'Sua assinatura Copy está pausada ou expirada.'});
    if(!termsAccepted)return send(403,{error:'Aceite o Termo de Ciência de Riscos antes de baixar.'});
    if(!agent)return send(409,{error:'Sua conta MT5 ainda não foi vinculada pela equipe Tokai.'});
    if(!await db.auth.copyLinkConsumeForAgent(agent.id,time)&&!(copyAutoRelease&&!await db.copy.anyLicense(agent.id)))return send(403,{error:'O download ainda não foi liberado pela equipe Tokai. Peça uma liberação.'});
    await db.copy.revokeLicenses({agentId:agent.id,now:time});
    const license=randomBytes(32).toString('base64url');
    const issued=await db.copy.issueLicense({id:randomUUID(),agentId:agent.id,licenseHash:createHash('sha256').update(license).digest('hex'),now:time});
    await db.copy.markLicenseDownloaded({id:issued.id,now:time});
    const bundle=await installerZip({license,agent,origin});
    return sendZip('tokai-copy-'+agent.expected_account+'.zip',bundle);
   }
   if(req.url==='/v1/copy/preferences'&&req.method==='POST'){
    if(!user||isAdmin)return send(403,{error:'Acesso de aluno necessário.'});
    const b=await readJson(req),loss=Number(b.daily_loss_percent),time=now();
    const [membership,agent,settings]=await Promise.all([db.copy.copyMembership(user.id),db.copy.agentForUser(user.id),db.copy.settings()]);
    if(!copyServiceActive({user_status:'active',membership_status:membership?.status,membership_access_until:membership?.access_until},time))return send(403,{error:'Assinatura Copy indisponível.'});
    if(!agent)return send(400,{error:'Sua conta MT5 ainda não foi cadastrada.'});
    const maximum=Math.min(Number(agent.daily_loss_percent),Number(settings.max_daily_loss_percent));
    if(!Number.isFinite(loss)||loss<=0||loss>maximum)return send(400,{error:'Você pode apenas reduzir seu limite, até '+maximum+'%.'});
    return send(200,{agent:await db.copy.setAgentLimit({userId:user.id,dailyLossPercent:loss,now:time})});
   }
   if(req.url==='/v1/copy/plan'&&req.method==='POST'){
    const b=await readJson(req);const license=typeof b.license==='string'?b.license:'';const account=String(b.account||''),serverName=String(b.server||''),fingerprint=String(b.fingerprint||''),equity=Number(b.equity);
    if(!/^[A-Za-z0-9_-]{43}$/.test(license)||!/^[0-9]{4,20}$/.test(account)||serverName.length<3||serverName.length>120||fingerprint.length<16||fingerprint.length>200||!Number.isFinite(equity)||equity<=0)return send(400,{error:'Dados do agente inválidos.'});
    const entry=await db.copy.license(createHash('sha256').update(license).digest('hex'));
    if(!entry||entry.status!=='active'||entry.expected_account!==account||entry.broker_server!==serverName||entry.terminal_fingerprint!==fingerprint)return send(403,{error:'Agente não autorizado.'});
    const active=copyServiceActive(entry,now());
    let closeAll=false;
    if(active)await db.copy.clearCloseRequest(entry.agent_id);else closeAll=await db.copy.closeRequested(entry.agent_id);
    const settings=await db.copy.settings();const {row}=await db.read();const master=row?JSON.parse(row.body):null;
    await db.copy.heartbeat({id:entry.agent_id,status:'connected',equity,error:null,now:now()});
    return send(200,{exit_only:!active,close_all:closeAll,execution_mode:settings.execution_mode,max_daily_loss_percent:Math.min(Number(entry.daily_loss_percent),Number(settings.max_daily_loss_percent)),symbol:'XAUUSD',master:master?{observed_at:master.observed_at,symbol:master.symbol,positions:master.positions}:null});
   }
   if(req.url==='/v1/copy/report'&&req.method==='POST'){
    const b=await readJson(req),license=typeof b.license==='string'?b.license:'',account=String(b.account||''),serverName=String(b.server||''),fingerprint=String(b.fingerprint||''),equity=Number(b.equity),eventType=String(b.event_type||''),message=typeof b.message==='string'?b.message.trim():'',masterPositionId=b.master_position_id===undefined||b.master_position_id===''?null:String(b.master_position_id),copiedTicket=b.copied_ticket===undefined||b.copied_ticket===''?null:String(b.copied_ticket);
    if(!/^[A-Za-z0-9_-]{43}$/.test(license)||!/^[0-9]{4,20}$/.test(account)||serverName.length<3||serverName.length>120||fingerprint.length<16||fingerprint.length>200||!Number.isFinite(equity)||equity<=0||!['activated','status','opened','modified','reduced','closed','blocked','error'].includes(eventType)||message.length<1||message.length>280||(masterPositionId!==null&&!/^[0-9]{1,20}$/.test(masterPositionId))||(copiedTicket!==null&&!/^[0-9]{1,20}$/.test(copiedTicket)))return send(400,{error:'Relatório de agente inválido.'});
    const entry=await db.copy.license(createHash('sha256').update(license).digest('hex'));
    if(!entry||entry.status!=='active'||entry.expected_account!==account||entry.broker_server!==serverName||entry.terminal_fingerprint!==fingerprint)return send(403,{error:'Agente não autorizado.'});
    if(entry.user_status!=='active')return send(403,{error:'Agente não autorizado.'});
    const time=now(),status=eventType==='error'?'error':eventType==='blocked'?'blocked':'connected';
    await db.copy.recordEvent({id:randomUUID(),agentId:entry.agent_id,licenseId:entry.id,eventType,masterPositionId,copiedTicket,message,now:time});
    await db.copy.heartbeat({id:entry.agent_id,status,equity,error:eventType==='error'?message:null,now:time});
    return send(200,{ok:true});
   }
   if(req.url==='/v1/copy/activate'&&req.method==='POST'){
    const b=await readJson(req);const license=typeof b.license==='string'?b.license:'';const account=String(b.account||''),serverName=String(b.server||''),fingerprint=String(b.fingerprint||'');
    if(!/^[A-Za-z0-9_-]{43}$/.test(license)||!/^[0-9]{4,20}$/.test(account)||serverName.length<3||serverName.length>120||fingerprint.length<16||fingerprint.length>200)return send(400,{error:'Dados de ativação inválidos.'});
    const entry=await db.copy.license(createHash('sha256').update(license).digest('hex'));
    if(!entry||entry.status==='revoked'||entry.expected_account!==account||entry.broker_server!==serverName)return send(403,{error:'Licença não autorizada para esta conta.'});
    if(!copyServiceActive(entry,now()))return send(403,{error:'Assinatura Copy indisponível.'});
    if(entry.status==='active'&&entry.terminal_fingerprint!==fingerprint)return send(403,{error:'Licença já ativada em outra instalação.'});
    if(entry.status==='issued')await db.copy.activateLicense({id:entry.id,fingerprint,now:now()});
    const settings=await db.copy.settings();
    return send(200,{ok:true,execution_mode:settings.execution_mode,max_daily_loss_percent:Math.min(Number(entry.daily_loss_percent),Number(settings.max_daily_loss_percent)),symbol:'XAUUSD'});
   }
   // Campeonato (admin): precisa vir antes do roteador de /v1/admin/ do módulo de acesso.
   if(req.url==='/v1/admin/arena/accounts'&&req.method==='GET'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const cur=seasonInfo(Math.floor(now()/1000)).id,people=new Map((await db.auth.list()).map(u=>[u.id,u]));
    const states=new Map((await db.arena.states()).map(x=>[x.user_id,x]));
    return send(200,{accounts:(await db.arena.list()).map(r=>{const st=states.get(r.user_id),u=people.get(r.user_id);return {user_id:r.user_id,student:u?(u.display_name||u.username):'',nickname:r.nickname,account:r.account,server:r.server,status:r.status,season:r.season,current:r.season===cur,created_at:Number(r.created_at),last_seen:st?.received??null,trade_mode:st?.trade_mode??null,currency:st?.currency??null,leverage:st?.leverage??null};})});
   }
   if(req.url==='/v1/admin/arena/decide'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req,1000);
    if(typeof b.user_id!=='string'||!['approved','blocked','pending'].includes(b.status))return send(400,{error:'Pedido inválido.'});
    if(!await db.arena.setStatus(b.user_id,b.status,now()))return send(404,{error:'Cadastro não encontrado.'});
    return send(200,{ok:true});
   }
   if(req.url==='/v1/arena/season'&&req.method==='GET'){
    const S=seasonInfo(Math.floor(now()/1000));
    return send(200,{season:{phase:S.phase,id:S.id,start_label:S.start_label,end_label:S.end_label,starts_at:S.start*1000,ends_at:S.end*1000,registration_open:S.registration_open},config:{balance:ARENA.balance,leverage:ARENA.leverage,min_days:ARENA.minDays}});
   }
   // Pedido de inscrição público (para quem não é aluno): não cria acesso, só entra na fila do professor.
   if(req.url==='/v1/arena/apply'&&req.method==='POST'){
    const ip=String(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',').pop().trim();
    const t0=Math.floor(now()/60000);const hk='h'+Math.floor(t0/60);
    const cnt=applyHits.get(ip+hk)||0,all=applyHits.get('*'+hk)||0;
    if(cnt>=5||all>=200)return send(429,bi('Muitas tentativas. Tente novamente mais tarde.','Too many attempts. Please try again later.'));
    applyHits.set(ip+hk,cnt+1);applyHits.set('*'+hk,all+1);if(applyHits.size>5000)applyHits.clear();
    const S=seasonInfo(Math.floor(now()/1000));
    if(!S.registration_open)return send(403,bi('As inscrições estão encerradas. O campeonato está em andamento; as próximas inscrições abrem no mês anterior à próxima temporada.','Registration is closed. The championship is under way; the next registration opens the month before the next season.'));
    const b=await readJson(req,4000),clean=(v,n)=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,n):'';
    if(b.website)return send(201,{ok:true});
    const name=clean(b.name,80),email=clean(b.email,120).toLowerCase(),nick=clean(b.nickname,20),account=clean(b.account,12),server=clean(b.server,60),lang=b.lang==='en'?'en':'pt';
    if(name.length<2)return send(400,bi('Informe o seu nome.','Enter your name.'));
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))return send(400,bi('Informe um e-mail válido.','Enter a valid email address.'));
    if(!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{2,19}$/u.test(nick))return send(400,bi('Escolha um apelido de 3 a 20 letras ou números.','Choose a nickname of 3 to 20 letters or numbers.'));
    if(!/^[0-9]{3,12}$/.test(account))return send(400,bi('Informe só os números da sua conta DEMO do MT5.','Enter only the digits of your MT5 DEMO account number.'));
    if(b.consent!==true)return send(400,bi('Marque a autorização para aparecer no ranking com o apelido.','Tick the consent to appear in the ranking with your nickname.'));
    const apps=await db.arena.applyList();
    if(apps.some(a=>a.season===S.id&&a.status!=='rejected'&&(a.account===account||a.email===email||a.nickname.toLowerCase()===nick.toLowerCase())))return send(409,bi('Já existe um pedido com este e-mail, apelido ou conta.','A request with this email, nickname or account already exists.'));
    if(await db.arena.byAccount(account)||await db.arena.nickTaken(nick,''))return send(409,bi('Esta conta ou apelido já está cadastrado.','This account or nickname is already registered.'));
    await db.arena.applyCreate({id:randomUUID(),season:S.id,name,email,nickname:nick,account,server,lang,now:now()});
    return send(201,{ok:true});
   }
   if(req.url==='/v1/admin/arena/applications'&&req.method==='GET'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    return send(200,{applications:(await db.arena.applyList()).map(a=>({...a,created_at:Number(a.created_at)}))});
   }
   if(req.url==='/v1/admin/arena/application-decide'&&req.method==='POST'){
    if(!isAdmin)return send(403,{error:'Acesso administrativo necessário.'});
    const b=await readJson(req,1000);
    if(typeof b.id!=='string'||!['approved','rejected','pending'].includes(b.status))return send(400,{error:'Pedido inválido.'});
    if(!await db.arena.applySet(b.id,b.status,now()))return send(404,{error:'Pedido não encontrado.'});
    return send(200,{ok:true});
   }
   if(await integ.route(req,send))return;
   if(await auth.route(req,send,isAdmin,token))return;
   let monitorId=null,operator=null,radarFeed=false,arenaUser='';
   if(arenaIngest&&allowed(token,ingestToken))return send(403,{error:'Chave não autorizada para o campeonato.'});
   if(ingestion&&!allowed(token,ingestToken)){
    const found=/^[A-Za-z0-9_-]{43}$/.test(token)?await db.auth.monitorByHash(createHash('sha256').update(token).digest('hex')):null;
    if(!found)return send(401,{error:'Acesso não autorizado'});
    if(isArenaName(found.name)!==arenaIngest)return send(403,{error:'Esta chave não vale para este envio.'});
    if(arenaIngest)arenaUser=found.name.slice(ARENA_PREFIX.length);
    monitorId=found.id;radarFeed=isRadarName(found.name);operator={id:found.id,name:radarFeed?RADAR_LABEL:MASTER_LABEL};
   }else if(!ingestion&&!user)return send(401,{error:'Acesso não autorizado'});
   const signalsPlan=isAdmin||roomOnly||['signals','signals_copy'].includes(user?.plan_code);
   if((req.url==='/v1/state'||req.url==='/v1/radar/state'||req.url.startsWith('/v1/push'))&&user&&!signalsPlan)return send(403,{error:'Seu plano não inclui o painel de sinais.'});
   // ===== Campeonato do mês (contas demo dos alunos) =====

   if(arenaIngest){
    const reg=await db.arena.byUser(arenaUser);
    if(!reg||reg.status!=='approved')return send(403,bi('Cadastro do campeonato não aprovado.','Championship registration not approved.'));
    const b=await readJson(req,2_000_000),fin=x=>typeof x==='number'&&Number.isFinite(x),idOk=x=>typeof x==='string'&&/^\d{1,20}$/.test(x);
    if(!b||typeof b.account!=='string'||!fin(b.balance)||!fin(b.equity)||!fin(b.observed_at)||Math.abs(now()/1000-b.observed_at)>300||!Array.isArray(b.positions)||!Array.isArray(b.deals)||b.positions.length>200||b.deals.length>500)return send(400,bi('Dados inválidos.','Invalid data.'));
    if(reg.season!==seasonInfo(Math.floor(now()/1000)).id)return send(200,{ok:true,idle:true});
    if(b.account!==reg.account)return send(409,bi('Esta conta ('+String(b.account).slice(0,12)+') é diferente da cadastrada ('+reg.account+').','This account ('+String(b.account).slice(0,12)+') is different from the registered one ('+reg.account+').'));
    const mode=Number(b.trade_mode),cur=typeof b.currency==='string'&&/^[A-Z]{3}$/.test(b.currency)?b.currency:'';
    const header={account:reg.account,server:typeof b.server==='string'?b.server.slice(0,60):'',currency:cur,leverage:Number(b.leverage)||0,trade_mode:Number.isInteger(mode)?mode:-1,balance:b.balance,equity:b.equity,observed_at:b.observed_at,broker_time:fin(b.broker_time)?b.broker_time:b.observed_at,ea:typeof b.ea==='string'?b.ea.slice(0,12):''};
    await db.auth.monitorSeen(monitorId,now());
    if(header.trade_mode!==ARENA.mode){await db.arena.saveState(arenaUser,{...header,positions:[]},now());return send(403,bi('Conta real não é permitida no campeonato. Use somente conta DEMO.','Real accounts are not allowed in the championship. Use a DEMO account only.'));}
    for(const p of b.positions)if(!idOk(p.id)||!['BUY','SELL'].includes(p.side)||typeof p.symbol!=='string'||!['volume','price','sl','tp','profit'].every(k=>fin(p[k])))return send(400,{error:'Posição inválida.'});
    for(const d of b.deals)if(!idOk(d.id)||!idOk(d.position_id)||typeof d.type!=='string'||d.type.length>12||typeof d.symbol!=='string'||d.symbol.length>40||![0,1,2,3].includes(d.entry)||!['time','volume','price','profit','commission','swap','fee'].every(k=>fin(d[k])))return send(400,{error:'Execução inválida.'});
    await db.arena.saveDeals(arenaUser,b.deals.map(d=>({id:d.id,position_id:d.position_id,symbol:d.symbol,type:d.type,entry:d.entry,time:d.time,volume:d.volume,price:d.price,profit:d.profit,commission:d.commission,swap:d.swap,fee:d.fee})));
    await db.arena.markStops(arenaUser,b.positions);
    await db.arena.saveState(arenaUser,{...header,positions:b.positions.map(p=>({id:p.id,symbol:p.symbol.slice(0,40),side:p.side,volume:p.volume,price:p.price,sl:p.sl,tp:p.tp,profit:p.profit}))},now());
    return send(200,{ok:true});
   }
   const arenaSlug=v=>String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,30);
   const hashId=u=>createHash('sha256').update(u).digest('hex').slice(0,10);
   // Calcula as linhas de uma temporada (janela [start,end)). Depois do fim, o resultado fica congelado.
   const arenaRows=async(seasonId,win,t)=>{
    const regs=(await db.arena.list()).filter(r=>r.season===seasonId),states=new Map((await db.arena.states()).map(x=>[x.user_id,x]));
    const dealsBy=new Map();for(const d of await db.arena.dealsSince(win.start-86400)){if(!dealsBy.has(d.user_id))dealsBy.set(d.user_id,[]);dealsBy.get(d.user_id).push(d);}
    const stopsBy=new Map();for(const f of await db.arena.stopFlags())if(Number(f.sl_set)===1){if(!stopsBy.has(f.user_id))stopsBy.set(f.user_id,new Set());stopsBy.get(f.user_id).add(f.pos_id);}
    const firstBal=new Map((await db.arena.earliestBalance()).map(r=>[r.user_id,Number(r.t)]));
    const rows=regs.filter(r=>r.status==='approved'&&states.get(r.user_id)).map(r=>{
     const m=computeStudent({state:states.get(r.user_id),deals:dealsBy.get(r.user_id)||[],stops:stopsBy.get(r.user_id),firstBalanceTime:firstBal.get(r.user_id),now:t,win});
     return {user_id:r.user_id,name:r.nickname,account:r.account,...m,eligible:eligible(m),issue:issueText(m)};
    });
    const ranked=rows.filter(x=>x.eligible).sort((a,b)=>b.pct-a.pct||b.score-a.score);
    ranked.forEach((x,i)=>{x.pos=i+1;});
    return {regs,rows,ranked};
   };
   // Congela o resultado final de uma temporada encerrada (antes de alguém se recadastrar) e alimenta o Hall da Fama.
   const arenaFreeze=async last=>{
    if(!last)return null;
    const had=await db.arena.season(last.id);if(had)return had;
    const {rows,ranked}=await arenaRows(last.id,{start:last.start,end:last.end},last.end);
    const body={id:last.id,start_label:last.start_label,end_label:last.end_label,rows:rows.map(x=>({...x,pos:x.pos??null})),top:ranked.slice(0,3).map(x=>({name:x.name,pct:x.pct,month:x.month}))};
    await db.arena.saveSeason(last.id,body,now());return body;
   };
   const arenaBoard=async(viewer,admin)=>{
    const t=Math.floor(now()/1000),S=seasonInfo(t);
    let rows=[],ranked=[],regsAll=await db.arena.list(),final=false,seasonShown=S;
    if(S.phase==='competition'){({rows,ranked}=await arenaRows(S.id,{start:S.start,end:S.end},t));}
    else if(S.last){const snap=await arenaFreeze(S.last);if(snap){rows=snap.rows;ranked=rows.filter(x=>x.eligible).sort((a,b)=>a.pos-b.pos);final=true;seasonShown={...S.last};}}
    const valid=rows.filter(x=>!x.issue);
    const best=[...valid].sort((a,b)=>b.today-a.today)[0];
    const summary={participants:valid.length,operating:valid.filter(x=>x.open>0).length,day_result:Math.round(valid.reduce((s,x)=>s+x.today,0)*100)/100,best_day:best?{name:best.name,today:best.today,base:best.base}:null};
    const shape=x=>{const o={id:hashId(x.user_id),name:x.name,month:x.month,today:x.today,base:x.base,capital:x.capital,pct:x.pct,ops:x.ops,days:x.days,pillars:x.pillars,score:x.score,leverage:x.leverage,pos:x.pos??null,me:x.user_id===viewer.id};if(admin||o.me){o.issue=x.issue;}if(admin){o.account=x.account;o.open=x.open;}return o;};
    const students=admin?[...ranked,...rows.filter(x=>!x.eligible)].map(shape):(()=>{const top=ranked.slice(0,10),mine=rows.find(x=>x.user_id===viewer.id);return (mine&&!top.includes(mine)?[...top,mine]:top).map(shape);})();
    const hall=(await db.arena.seasons()).map(h=>({id:h.id,start_label:h.start_label,end_label:h.end_label,top:h.top}));
    return {updated_at:now(),season:{phase:S.phase,id:S.id,start_label:seasonShown.start_label,end_label:seasonShown.end_label,starts_at:S.start*1000,ends_at:S.end*1000,registration_open:S.registration_open,final},closes_at:S.phase==='competition'?S.end*1000:null,role:admin?'admin':'student',waiting:admin?regsAll.filter(r=>r.season===S.id&&r.status==='pending').length:0,summary,students,hall,config:{balance:ARENA.balance,leverage:ARENA.leverage,min_days:ARENA.minDays}};
   };
   if(req.url==='/v1/arena/ranking'&&req.method==='GET'){
    if(!user)return send(401,{error:'Acesso não autorizado'});
    return send(200,await arenaBoard(user,isAdmin));
   }
   if(req.url==='/v1/arena/me'&&req.method==='GET'){
    if(!user)return send(401,{error:'Acesso não autorizado'});
    const S=seasonInfo(Math.floor(now()/1000)),reg=user.id?await db.arena.byUser(user.id):null,st=reg?await db.arena.state(user.id):null;
    return send(200,{registration:reg?{nickname:reg.nickname,account:reg.account,server:reg.server,status:reg.status,season:reg.season,current:reg.season===S.id,last_seen:st?.received??null,connected:!!st&&now()-st.received<120_000,leverage:st?.leverage??null,currency:st?.currency??null,trade_mode:st?.trade_mode??null}:null,season:{phase:S.phase,id:S.id,start_label:S.start_label,end_label:S.end_label,starts_at:S.start*1000,ends_at:S.end*1000,registration_open:S.registration_open},config:{balance:ARENA.balance,leverage:ARENA.leverage,min_days:ARENA.minDays}});
   }
   if(req.url==='/v1/arena/register'&&req.method==='POST'){
    if(!user?.id)return send(400,bi('Entre com a conta de aluno para se cadastrar no campeonato.','Sign in with a student account to register for the championship.'));
    const S=seasonInfo(Math.floor(now()/1000));
    if(!S.registration_open)return send(403,bi('As inscrições estão encerradas. O campeonato está em andamento; as próximas inscrições abrem no mês anterior à próxima temporada.','Registration is closed. The championship is under way; the next registration opens the month before the next season.'));
    const b=await readJson(req,2000),nick=typeof b.nickname==='string'?b.nickname.replace(/\s+/g,' ').trim():'',account=typeof b.account==='string'?b.account.trim():'',server=typeof b.server==='string'?b.server.trim().slice(0,60):'';
    if(!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{2,19}$/u.test(nick))return send(400,bi('Escolha um apelido de 3 a 20 letras ou números.','Choose a nickname of 3 to 20 letters or numbers.'));
    if(!/^[0-9]{3,12}$/.test(account))return send(400,bi('Informe só os números da sua conta DEMO do MT5.','Enter only the digits of your MT5 DEMO account number.'));
    if(b.consent!==true)return send(400,bi('Marque a autorização para aparecer no ranking com o apelido.','Tick the consent to appear in the ranking with your nickname.'));
    const mine=await db.arena.byUser(user.id);
    if(mine&&mine.season===S.id&&mine.status!=='pending')return send(409,bi('Seu cadastro já foi analisado. Fale com o professor para alterar.','Your registration has already been reviewed. Contact your teacher to change it.'));
    const other=await db.arena.byAccount(account);if(other&&other.user_id!==user.id)return send(409,bi('Esta conta já está cadastrada por outro aluno.','This account is already registered by another student.'));
    if(await db.arena.nickTaken(nick,user.id))return send(409,bi('Este apelido já está em uso. Escolha outro.','This nickname is already taken. Choose another one.'));
    if(mine&&mine.season!==S.id){const old=seasonInfo(Math.floor(now()/1000)).last;if(old)await arenaFreeze(old);await db.arena.reregister({user_id:user.id,nickname:nick,account,server,season:S.id,now:now()});}
    else if(mine)await db.arena.update({user_id:user.id,nickname:nick,account,server});
    else await db.arena.register({user_id:user.id,nickname:nick,account,server,season:S.id,now:now()});
    return send(201,{ok:true});
   }
   if(req.url==='/v1/arena/package'&&req.method==='POST'){
    if(!user?.id)return send(400,{error:'Entre com a conta de aluno.'});
    const reg=await db.arena.byUser(user.id);
    if(!reg)return send(404,bi('Faça primeiro o cadastro no campeonato.','Register for the championship first.'));
    if(reg.season!==seasonInfo(Math.floor(now()/1000)).id)return send(403,bi('Faça o cadastro desta temporada para baixar o pacote.','Register for this season to download the package.'));
    if(reg.status!=='approved')return send(403,bi('O pacote é liberado depois que o professor aprovar o cadastro.','The package is released after the teacher approves your registration.'));
    try{await access(arenaExecutable);}catch{return send(503,bi('O monitor do campeonato ainda não está disponível no servidor.','The championship monitor is not available on the server yet.'));}
    const name=ARENA_PREFIX+user.id,key=randomBytes(32).toString('base64url');
    const created=await db.auth.monitorCreate({id:randomUUID(),name,hash:createHash('sha256').update(key).digest('hex'),now:now()});
    for(const old of await db.auth.monitorList())if(old.name===name&&!old.revoked_at&&old.id!==created.id)await db.auth.monitorRevoke(old.id,now());
    return sendZip('tokai-campeonato-'+(arenaSlug(reg.nickname)||'aluno')+'.zip',await arenaZip({key,account:reg.account,nickname:reg.nickname,origin,executable:arenaExecutable}));
   }
   if(await (await pushReady).route(req,send,user))return;
   if(req.url==='/v1/me'&&req.method==='GET')return send(200,{user});
   if(req.url==='/v1/room/panel'&&req.method==='GET'){
    const t=Date.now();return send(200,{mark:panelState.mark,point:panelState.point&&t-panelState.point.at<6000?{side:panelState.point.side,n:panelState.point.n}:null,action:panelState.action&&t-panelState.action.at<8000?{type:panelState.action.type,id:panelState.action.id}:null});
   }
   if(req.url==='/v1/room/copy-guide'&&req.method==='GET'){
    let g={};try{g=JSON.parse(await db.auth.settingGet('copyguide')||'{}');}catch{}
    return send(200,{title:g.title||'',link:g.link||'',text:g.text||''});
   }
   if(req.url==='/v1/live'&&req.method==='GET'){
    const cfg=JSON.parse(await db.auth.settingGet('live')||'{}');const src=cfg.source;
    return send(200,{enabled:!!(cfg.enabled&&src),embed_url:cfg.enabled?embedUrl(src):null,...(isAdmin?{source:src?(src.kind==='channel'?'channel/':'')+src.id:'',kind:src?.kind||null}:{})});
   }
   // O painel do operador (compra/venda 1x-8x e fechar) é do Radar Trader: avisos de outras contas não mexem nele.
   if(ingestion&&req.url==='/v1/panel-hint'&&!radarFeed)return send(200,{ok:true});
   if(ingestion&&req.url==='/v1/panel-hint'){
    const b=await readJson(req,500),c=Number(b.hover),t=Date.now();
    const act={301:'close_positive',302:'close_negative',303:'close_all'};
    if(c===0)panelState.point=null;
    else if(Number.isInteger(c)&&c>=101&&c<=108)panelState.point={side:'buy',n:c-100,at:t};
    else if(Number.isInteger(c)&&c>=201&&c<=208)panelState.point={side:'sell',n:c-200,at:t};
    else if(act[c]){panelState.point=null;const a=panelState.action;panelState.action={type:act[c],id:a&&a.type===act[c]&&t-a.at<8000?a.id:++panelActionId,at:t};}
    else return send(400,{error:'Comando inválido.'});
    return send(200,{ok:true});
   }
   if(ingestion){
    const s=await readJson(req,2_000_000);validate(s,source);
    if(historyStart>0)s.deals=s.deals.filter(d=>Number(d.time)>=historyStart);
    if(monitorId)await db.auth.monitorSeen(monitorId,now());
    s.operator=operator;
    if(radarFeed){s.professor=await radarProfessor();if(!await db.radar.save(s,now()))return send(409,{error:'Snapshot anterior ao estado atual'});return send(200,{ok:true});}
    if(!await db.save(s,now()))return send(409,{error:'Snapshot anterior ao estado atual'});
    void drain();return send(200,{ok:true});
   }
   if(req.url==='/v1/radar/state'&&req.method==='GET'){
    const {row,deals}=await db.radar.read();
    const state=row?JSON.parse(row.body):null;
    return send(200,{online:!!row&&now()-row.received<30_000&&now()-state.observed_at*1000<30_000,received_at:row?.received??null,state,deals:deals.map(({professor,...d})=>d),professor:await radarProfessor(),...(isAdmin?{team:await radarTeam()}:{})});
   }
   if(req.url==='/v1/state'&&req.method==='GET'){
    if(!isAdmin)return send(403,{error:'Recurso disponível apenas para a administração.'});
    const {row,deals}=await db.read();
    const state=row?JSON.parse(row.body):null;
    return send(200,{online:!!row&&now()-row.received<30_000&&now()-state.observed_at*1000<30_000,received_at:row?.received??null,state,deals});
   }
   send(404,{error:'Rota não encontrada'});
  }catch(e){if(e instanceof HttpError)return send(e.status,{error:e.message});send(e instanceof SyntaxError||e.message==='Payload inválido'?400:500,{error:e.message==='Payload inválido'?'Payload inválido':'Não foi possível processar a solicitação'});}
 });
 server.on('close',()=>{clearInterval(pushTimer);db.close().catch(()=>{});});return server;
}
function validate(s,source){
 const fail=()=>{throw Error('Payload inválido')};const num=x=>typeof x==='number'&&Number.isFinite(x);const id=x=>typeof x==='string'&&/^\d{1,20}$/.test(x);
 if(!s||s.source!==source||!num(s.observed_at)||Math.abs(Date.now()/1000-s.observed_at)>300||typeof s.symbol!=='string'||!/^XAUUSD[A-Za-z0-9._-]*$/.test(s.symbol)||!s.currency||!/^[A-Z]{3}$/.test(s.currency)||!Array.isArray(s.positions)||!Array.isArray(s.deals)||s.positions.length>1000||s.deals.length>10000)fail();
 if(!['bid','ask'].every(k=>num(s[k])&&s[k]>=0))fail();
 for(const p of s.positions)if(!id(p.id)||!['BUY','SELL'].includes(p.side)||!['volume','price','sl','tp','profit'].every(k=>num(p[k]))||p.volume<=0)fail();
 for(const d of s.deals)if(!id(d.id)||!id(d.position_id)||!['BUY','SELL'].includes(d.side)||![0,1,2,3].includes(d.entry)||!['time','volume','price','profit','commission','swap','fee'].every(k=>num(d[k]))||d.volume<=0)fail();
 // Optional for compatibility with monitor 1.00. Series are oldest first.
 if(s.candles!==undefined){
  if(!s.candles||Array.isArray(s.candles)||typeof s.candles!=='object'||Object.keys(s.candles).some(k=>!['M1','M5','M15'].includes(k)))fail();
  for(const tf of ['M1','M5','M15']){
   const bars=s.candles[tf];if(!Array.isArray(bars)||bars.length>300)fail();
   let last=0;
   for(const bar of bars){
    if(!bar||!Number.isSafeInteger(bar.time)||bar.time<=last||!['open','high','low','close'].every(k=>num(bar[k])&&bar[k]>0)||bar.high<Math.max(bar.open,bar.close)||bar.low>Math.min(bar.open,bar.close))fail();
    if(bar.volume!==undefined&&!(Number.isSafeInteger(bar.volume)&&bar.volume>=0))fail();
    last=bar.time;
   }
  }
 }
 if(new Set(s.positions.map(p=>p.id)).size!==s.positions.length)fail();
}
if(process.argv[1]&&import.meta.url===new URL(process.argv[1],'file:').href){
 if(!process.env.DATABASE_URL)throw Error('DATABASE_URL é obrigatória no servidor');
 const storage=await postgresStore(process.env.DATABASE_URL);
 const server=createApi({storage,dbPath:process.env.DB_PATH||'tokai.sqlite',ingestToken:process.env.INGEST_TOKEN,viewerToken:process.env.VIEWER_TOKEN,masterAccount:process.env.MASTER_ACCOUNT||'',radarAccount:process.env.RADAR_ACCOUNT||'',radarServer:process.env.RADAR_SERVER||'',teamNames:['CONTA MÃE',RADAR_LABEL],source:process.env.MT5_SOURCE||'principal',origin:process.env.APP_ORIGIN});
 server.listen(Number(process.env.PORT||8080),'0.0.0.0',()=>console.log('TOKAI API iniciada'));
}
