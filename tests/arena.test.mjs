import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApi} from '../server/server.mjs';
import {sqliteStore} from '../server/storage.mjs';
import {computeStudent,periodStarts,seasonInfo,ARENA} from '../server/arena.mjs';
const PASSWORD='Senha9!xy',TERMS='signals-copy-risk-v2';
const NOW=Date.UTC(2027,1,23,3,0,0); // 23/02/2027 12:00 no Japão (temporada fev–mar)
const JAN=Date.UTC(2027,0,20,3,0,0); // mês de inscrição
let CLOCK=JAN;
async function setup({withExe=true}={}){
 CLOCK=JAN;
 const dir=mkdtempSync(join(tmpdir(),'tokai-arena-')),storage=sqliteStore(join(dir,'a.sqlite')),admin='a'.repeat(40),ingest='i'.repeat(40);
 const exe=join(dir,'TokaiArena.ex5');if(withExe)writeFileSync(exe,Buffer.from('EX5-FALSO'));
 const server=createApi({storage,viewerToken:admin,ingestToken:ingest,origin:'https://traderoom.tokaiinvest.jp',now:()=>CLOCK,arenaExecutable:exe});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const raw=async(path,token='',body)=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
 const rq=async(path,token='',body)=>{const r=await raw(path,token,body);let d=null;try{d=await r.json();}catch{}return {s:r.status,d};};
 const member=async(username)=>{
  const inv=(await rq('/v1/admin/invites',admin,{username,name:username,plan:'signals',access_until:'2027-12-31'})).d;
  const act=await rq('/v1/auth/activate','',{invite:inv.invite,password:PASSWORD,terms_accepted:true,terms_version:TERMS});
  return act.d.token;
 };
 const close=async()=>{await new Promise(r=>server.close(r));rmSync(dir,{recursive:true});};
 return {rq,raw,admin,ingest,member,close};
}
// Uma posição fechada: entrada e saída, em segundos UTC.
const day=(d)=>Date.UTC(2027,1,d,1,0,0)/1000;
const pos=(id,d,profit,extra={})=>[
 {id:'1'+id,position_id:id,symbol:'XAUUSD',type:'BUY',entry:0,time:day(d),volume:0.1,price:2000,profit:0,commission:-0.5,swap:0,fee:0,...extra},
 {id:'2'+id,position_id:id,symbol:'XAUUSD',type:'SELL',entry:1,time:day(d)+600,volume:0.1,price:2010,profit,commission:-0.5,swap:0,fee:0,...extra}
];
const header=(over={})=>({account:'41279001',server:'Exness-MT5Trial3',company:'Exness',currency:'USD',leverage:2000,trade_mode:0,balance:10300,equity:10300,observed_at:NOW/1000,broker_time:NOW/1000,ea:'1.00',positions:[],deals:[],...over});
async function approved(t,username='ana',nickname='Ana Gold',account='41279001'){
 CLOCK=JAN;
 const tok=await t.member(username);
 assert.equal((await t.rq('/v1/arena/register',tok,{nickname,account,server:'Exness-MT5Trial3',consent:true})).s,201);
 const list=(await t.rq('/v1/admin/arena/accounts',t.admin)).d.accounts;
 const id=list.find(x=>x.nickname===nickname).user_id;
 assert.equal((await t.rq('/v1/admin/arena/decide',t.admin,{user_id:id,status:'approved'})).s,200);
 CLOCK=NOW;
 const lg=await t.rq('/v1/auth/login','',{username,password:PASSWORD});if(!lg.d?.token)console.log('LOGIN',lg.s,JSON.stringify(lg.d));const again=lg.d.token;
 return {tok:again,id};
}
const zipText=buf=>buf.toString('latin1');

test('cadastro: valida apelido/conta, impede duplicados e exige aprovação para o pacote',async()=>{
 const t=await setup();
 try{
  const ana=await t.member('ana'),bia=await t.member('bia');
  assert.equal((await t.rq('/v1/arena/register',ana,{nickname:'Ana Gold',account:'41279001',consent:false})).s,400);
  assert.equal((await t.rq('/v1/arena/register',ana,{nickname:'!!',account:'41279001',consent:true})).s,400);
  assert.equal((await t.rq('/v1/arena/register',ana,{nickname:'Ana Gold',account:'abc',consent:true})).s,400);
  assert.equal((await t.rq('/v1/arena/register',ana,{nickname:'Ana Gold',account:'41279001',consent:true})).s,201);
  assert.equal((await t.rq('/v1/arena/register',bia,{nickname:'ana gold',account:'41279002',consent:true})).s,409,'apelido repetido');
  assert.equal((await t.rq('/v1/arena/register',bia,{nickname:'Bia FX',account:'41279001',consent:true})).s,409,'conta repetida');
  const me=(await t.rq('/v1/arena/me',ana)).d;assert.equal(me.registration.status,'pending');
  assert.equal((await t.raw('/v1/arena/package',ana,{})).status,403,'sem aprovação não baixa');
  assert.equal((await t.rq('/v1/admin/arena/decide',ana,{user_id:'x',status:'approved'})).s,403,'aluno não aprova');
 }finally{await t.close();}
});

test('pacote do aluno: ZIP com monitor, .set e instruções; sem o .ex5 devolve 503',async()=>{
 const t=await setup();
 try{
  const {tok}=await approved(t);
  const r=await t.raw('/v1/arena/package',tok,{});assert.equal(r.status,200);
  const text=zipText(Buffer.from(await r.arrayBuffer()));
  for(const n of ['TokaiArena.ex5','TokaiArena.set','LEIA-ME.txt'])assert.ok(text.includes(n),n);
  assert.ok(text.includes('ExpectedAccount=41279001')&&text.includes('ApiUrl=https://traderoom.tokaiinvest.jp/api')&&text.includes('1:2000'));
 }finally{await t.close();}
 const u=await setup({withExe:false});
 try{const {tok}=await approved(u);assert.equal((await u.raw('/v1/arena/package',tok,{})).status,503);}finally{await u.close();}
});

test('chaves: a do campeonato só envia ao campeonato e as demais não enviam a ele',async()=>{
 const t=await setup();
 try{
  const {tok}=await approved(t);
  const zipBuf=Buffer.from(await (await t.raw('/v1/arena/package',tok,{})).arrayBuffer()).toString('latin1');
  const key=/IngestToken=([A-Za-z0-9_-]{43})/.exec(zipBuf)[1];
  assert.equal((await t.rq('/v1/arena/snapshot',key,header())).s,200);
  const old={source:'principal',observed_at:NOW/1000,symbol:'XAUUSD',currency:'USD',bid:2000,ask:2000.3,positions:[],deals:[]};
  assert.equal((await t.rq('/v1/snapshot',key,old)).s,403,'chave do aluno não alimenta o Copy');
  const radar=(await t.rq('/v1/admin/monitors',t.admin,{name:'RADAR TRADER'})).d.key;
  assert.equal((await t.rq('/v1/arena/snapshot',radar,header())).s,403,'chave do Radar não alimenta o campeonato');
  assert.equal((await t.rq('/v1/arena/snapshot',t.ingest,header())).s,403,'chave geral não alimenta o campeonato');
  assert.equal((await t.rq('/v1/arena/snapshot','x'.repeat(43),header())).s,401);
 }finally{await t.close();}
});

test('recebimento: conta real é recusada, conta diferente é recusada e conta demo entra',async()=>{
 const t=await setup();
 try{
  const {tok}=await approved(t);
  const buf=Buffer.from(await (await t.raw('/v1/arena/package',tok,{})).arrayBuffer()).toString('latin1');
  const key=/IngestToken=([A-Za-z0-9_-]{43})/.exec(buf)[1];
  const real=await t.rq('/v1/arena/snapshot',key,header({trade_mode:2,deals:pos('1',2,50).flat()}));
  assert.equal(real.s,403);assert.match(real.d.error,/real/i);
  assert.equal((await t.rq('/v1/arena/snapshot',key,header({account:'999999'}))).s,409);
  assert.equal((await t.rq('/v1/arena/snapshot',key,header({deals:[{id:'x'}]}))).s,400);
  assert.equal((await t.rq('/v1/arena/snapshot',key,header({observed_at:NOW/1000-4000}))).s,400,'relógio errado');
  assert.equal((await t.rq('/v1/arena/snapshot',key,header({deals:pos('1',2,50).flat()}))).s,200);
  const me=(await t.rq('/v1/arena/me',tok)).d.registration;assert.equal(me.connected,true);assert.equal(me.leverage,2000);
  // Conta real não deixa histórico de operações guardado.
  const board=(await t.rq('/v1/arena/ranking',t.admin)).d;assert.equal(board.students.length,1);
 }finally{await t.close();}
});

test('ranking: elegibilidade, posição, visão do aluno sem dados de terceiros e desclassificação por depósito',async()=>{
 const t=await setup();
 try{
  const mk=async(user,nick,acct,profits,over={},extraDeals=[])=>{
   const {tok}=await approved(t,user,nick,acct);
   const buf=Buffer.from(await (await t.raw('/v1/arena/package',tok,{})).arrayBuffer()).toString('latin1');
   const key=/IngestToken=([A-Za-z0-9_-]{43})/.exec(buf)[1];
   const deals=[...extraDeals,...profits.flatMap((p,i)=>pos(String(100+i),1+i%12,p))].flat();
   const total=profits.reduce((s,p)=>s+p-1,0);
   const r=await t.rq('/v1/arena/snapshot',key,header({account:acct,balance:10000+total,equity:10000+total,deals,positions:[{id:'900',symbol:'XAUUSD',side:'BUY',volume:0.1,price:2000,sl:1990,tp:0,profit:5}],...over}));
   assert.equal(r.s,200,JSON.stringify(r.d));
   return tok;
  };
  const win=Array.from({length:12},(_,i)=>i%4===3?-20:40+i);   // vence mais do que perde
  const small=Array.from({length:12},(_,i)=>i%2?-10:25);
  const ana=await mk('ana','Ana Gold','41279001',win);
  const bia=await mk('bia','Bia FX','41279002',small);
  const few=await mk('cai','Caio Novo','41279003',[30,30,30]);                       // poucas operações
  const dep=await mk('dan','Dan Dep','41279004',win,{},[{id:'7',position_id:'0',symbol:'',type:'BALANCE',entry:0,time:day(1),volume:0,price:0,profit:10000,commission:0,swap:0,fee:0},{id:'8',position_id:'0',symbol:'',type:'BALANCE',entry:0,time:day(12),volume:0,price:0,profit:5000,commission:0,swap:0,fee:0}]);
  const lev=await mk('eli','Eli Lev','41279005',win,{leverage:500});
  const adminBoard=(await t.rq('/v1/arena/ranking',t.admin)).d;
  const by=n=>adminBoard.students.find(s=>s.name===n);
  assert.equal(adminBoard.role,'admin');assert.equal(by('Ana Gold').pos,1);assert.equal(by('Bia FX').pos,2);
  assert.ok(by('Ana Gold').pct>by('Bia FX').pct);
  assert.equal(by('Caio Novo').pos,null);assert.equal(by('Dan Dep').issue,'Depósito ou saque detectado');
  assert.match(by('Eli Lev').issue,/Alavancagem/);
  assert.equal(by('Ana Gold').account,'41279001');assert.equal(by('Ana Gold').open,1);
  assert.ok(by('Ana Gold').pillars.every(v=>v>=0&&v<=100)&&by('Ana Gold').score>by('Bia FX').score);
  // O depósito inicial (primeira operação de saldo) não desclassifica: só o segundo.
  // Visão do aluno: ranking sem conta MT5, sem posições abertas dos outros e só o necessário.
  const sb=(await t.rq('/v1/arena/ranking',few)).d;
  assert.equal(sb.role,'student');
  assert.ok(sb.students.some(s=>s.me&&s.name==='Caio Novo'));
  for(const s of sb.students){assert.equal(s.account,undefined);assert.equal(s.open,undefined);if(!s.me)assert.equal(s.issue,undefined);}
  assert.ok(!sb.students.some(s=>['Dan Dep','Eli Lev'].includes(s.name)),'inelegíveis dos outros não aparecem');
  assert.equal(sb.summary.participants,3);
  assert.equal((await t.rq('/v1/arena/ranking','')).s,401);
 }finally{await t.close();}
});

test('cálculo: mês e dia no horário do Japão, saldo do começo do mês e notas entre 0 e 100',()=>{
 const P=periodStarts(NOW/1000);
 assert.equal(P.label,'2027-02');assert.equal(P.month,Date.UTC(2027,0,31,15,0,0)/1000);
 const deals=[...pos('1',1,100),...pos('2',22,-30)].flat();
 const m=computeStudent({state:header({balance:10070,positions:[]}),deals,stops:new Set(['1']),firstBalanceTime:null,now:NOW/1000});
 assert.equal(m.month,70-2);assert.equal(m.base,10070-68,'saldo do começo do mês');
 assert.equal(m.today,0);assert.equal(m.ops,2);assert.ok(m.pillars.every(v=>v>=0&&v<=100));
 const empty=computeStudent({state:header(),deals:[],stops:new Set(),firstBalanceTime:null,now:NOW/1000});
 assert.deepEqual(empty.pillars,[0,0,0]);assert.equal(empty.score,0);
});

test('temporadas: 1 mês de inscrição + 2 meses de campeonato contínuo, em ciclos de 3 meses',()=>{
 const at=(y,m,d=15)=>Date.UTC(y,m,d,3,0,0)/1000;
 const a=seasonInfo(at(2026,11));assert.equal(a.phase,'registration');assert.equal(a.id,'2027-02');
 const b=seasonInfo(at(2027,0));assert.equal(b.phase,'registration');assert.equal(b.id,'2027-02');assert.equal(b.last,null);
 const c=seasonInfo(at(2027,1));assert.equal(c.phase,'competition');assert.equal(c.id,'2027-02');assert.equal(c.end_label,'2027-03');
 assert.equal(c.start,Date.UTC(2027,0,31,15,0,0)/1000);assert.equal(c.end,Date.UTC(2027,2,31,15,0,0)/1000);
 const d=seasonInfo(at(2027,2,31));assert.equal(d.phase,'competition','31/03 ainda é campeonato');
 const e=seasonInfo(at(2027,3));assert.equal(e.phase,'registration');assert.equal(e.id,'2027-05');assert.equal(e.last.id,'2027-02');
 const f=seasonInfo(at(2027,4));assert.equal(f.phase,'competition');assert.equal(f.id,'2027-05');
 assert.equal(seasonInfo(at(2027,6)).phase,'registration');assert.equal(seasonInfo(at(2027,7)).id,'2027-08');
 assert.equal(ARENA.minDays,10);assert.equal(ARENA.minOps,undefined);
});

test('inscrição só no mês de inscrição, com erro em português e inglês',async()=>{
 const t=await setup();
 try{
  const ana=await t.member('ana');
  CLOCK=NOW;
  const ana2=(await t.rq('/v1/auth/login','',{username:'ana',password:PASSWORD})).d.token;
  const r=await t.rq('/v1/arena/register',ana2,{nickname:'Ana Gold',account:'41279001',consent:true});
  assert.equal(r.s,403);assert.match(r.d.error,/encerradas/);assert.match(r.d.error_en,/closed/);
  const me=(await t.rq('/v1/arena/me',ana2)).d;assert.equal(me.season.phase,'competition');assert.equal(me.config.min_days,10);assert.equal(me.config.min_ops,undefined);
  void ana;
 }finally{await t.close();}
});

test('pedido público: valida, bloqueia duplicado, só no mês de inscrição e o professor lista e decide',async()=>{
 const t=await setup();
 try{
  const ok={name:'John Smith',email:'john@example.com',nickname:'John Gold',account:'41279777',server:'Broker-Demo',lang:'en',consent:true};
  assert.equal((await t.rq('/v1/arena/apply','',{...ok,email:'x'})).s,400);
  assert.equal((await t.rq('/v1/arena/apply','',{...ok,consent:false})).s,400);
  assert.equal((await t.rq('/v1/arena/apply','',ok)).s,201);
  const dup=await t.rq('/v1/arena/apply','',{...ok,name:'Outro'});assert.equal(dup.s,409);assert.match(dup.d.error_en,/already/);
  assert.equal((await t.rq('/v1/admin/arena/applications','')).s,403,'sem login não lista');
  const list=(await t.rq('/v1/admin/arena/applications',t.admin)).d.applications;
  assert.equal(list.length,1);assert.equal(list[0].status,'pending');assert.equal(list[0].lang,'en');
  assert.equal((await t.rq('/v1/admin/arena/application-decide',t.admin,{id:list[0].id,status:'approved'})).s,200);
  assert.equal((await t.rq('/v1/admin/arena/applications',t.admin)).d.applications[0].status,'approved');
  CLOCK=NOW;
  assert.equal((await t.rq('/v1/arena/apply','',{...ok,email:'b@example.com',nickname:'Outro Nick',account:'41279778'})).s,403,'fechado durante o campeonato');
 }finally{await t.close();}
});
