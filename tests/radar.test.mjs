import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApi} from '../server/server.mjs';
import {sqliteStore} from '../server/storage.mjs';
const PASSWORD='Senha9!xy',TERMS='signals-copy-risk-v2';
async function setup(opts={}){
 const dir=mkdtempSync(join(tmpdir(),'tokai-radar-')),storage=sqliteStore(join(dir,'a.sqlite')),admin='a'.repeat(40),ingest='i'.repeat(40);
 const server=createApi({storage,viewerToken:admin,ingestToken:ingest,origin:'https://sinais.tokaiinvest.jp',...opts});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const rq=async(path,token='',body)=>{const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const ct=r.headers.get('content-type')||'';return {s:r.status,d:ct.includes('json')?await r.json():Buffer.from(await r.arrayBuffer())};};
 const member=async(username,plan)=>{
  const inv=(await rq('/v1/admin/invites',admin,{username,name:username,plan})).d;
  const act=await rq('/v1/auth/activate','',{invite:inv.invite,password:PASSWORD,terms_accepted:true,terms_version:TERMS});
  return act.d.token;
 };
 const close=async()=>{await new Promise(r=>server.close(r));rmSync(dir,{recursive:true});};
 return {rq,admin,ingest,member,close};
}
const deal=(id,time,extra={})=>({id,position_id:id,side:'BUY',entry:0,time,volume:0.1,price:2000,profit:0,commission:0,swap:0,fee:0,...extra});
const snap=(bid,deals=[],t=Math.floor(Date.now()/1000))=>({source:'principal',observed_at:t,symbol:'XAUUSD',currency:'USD',bid,ask:bid+0.3,positions:[],deals});

test('Radar Trader guarda a conta educativa à parte da conta Copy',async()=>{
 const {rq,admin,ingest,close}=await setup({radarAccount:'777001'});
 try{
  const radar=(await rq('/v1/admin/monitors',admin,{name:'RADAR TRADER'})).d.key;
  const t=Math.floor(Date.now()/1000);
  assert.equal((await rq('/v1/snapshot',radar,snap(2100,[deal('900',t-60)],t))).s,200);
  assert.equal((await rq('/v1/snapshot',ingest,snap(1900,[deal('1',t-30)],t))).s,200);
  const r=(await rq('/v1/radar/state',admin)).d,c=(await rq('/v1/state',admin)).d;
  assert.equal(r.online,true);assert.equal(r.state.bid,2100);assert.deepEqual(r.deals.map(d=>d.id),['900']);
  assert.equal(c.state.bid,1900);assert.deepEqual(c.deals.map(d=>d.id),['1']);
  assert.equal(r.professor,null);
  // O painel do operador é do Radar: o aviso de mouse do MT5 do Radar aparece, o da conta Copy é ignorado.
  assert.equal((await rq('/v1/panel-hint',ingest,{hover:203})).s,200);
  assert.equal((await rq('/v1/room/panel',admin)).d.point,null);
  assert.equal((await rq('/v1/panel-hint',radar,{hover:101})).s,200);
  assert.deepEqual((await rq('/v1/room/panel',admin)).d.point,{side:'buy',n:1});
 }finally{await close();}
});

test('professor da vez fica gravado nas execuções novas e só o admin troca',async()=>{
 const {rq,admin,ingest,member,close}=await setup();
 try{
  const radar=(await rq('/v1/admin/monitors',admin,{name:'RADAR TRADER'})).d.key,t=Math.floor(Date.now()/1000);
  await rq('/v1/snapshot',radar,snap(2100,[deal('900',t-60)],t));
  const aluno=await member('aluno.sinais','signals');
  assert.equal((await rq('/v1/admin/radar/operator',aluno,{name:'Prof. X'})).s,403);
  assert.equal((await rq('/v1/admin/radar/operator',admin,{name:'x'.repeat(61)})).s,400);
  const set=await rq('/v1/admin/radar/operator',admin,{name:'  Prof.   Ana '});assert.equal(set.s,200);assert.equal(set.d.professor,'Prof. Ana');
  await rq('/v1/snapshot',radar,snap(2101,[deal('900',t-60),deal('901',t-5)],t+1));
  const r=(await rq('/v1/radar/state',aluno)).d;
  assert.equal(r.professor,'Prof. Ana');
  assert.equal(r.deals.find(d=>d.id==='901').professor,'Prof. Ana');
  assert.equal(r.deals.find(d=>d.id==='900').professor,null);
  await rq('/v1/admin/radar/operator',admin,{name:''});
  assert.equal((await rq('/v1/radar/state',aluno)).d.professor,null);
  assert.equal((await rq('/v1/radar/state',aluno)).d.deals.find(d=>d.id==='901').professor,'Prof. Ana');
  // Lista de professores: só o admin vê; o último escolhido vai para o começo; dá para remover.
  await rq('/v1/admin/radar/operator',admin,{name:'Prof. Bia'});await rq('/v1/admin/radar/operator',admin,{name:'prof. ana'});
  assert.deepEqual((await rq('/v1/radar/state',admin)).d.team,['prof. ana','Prof. Bia']);
  assert.equal((await rq('/v1/radar/state',aluno)).d.team,undefined);
  const gone=await rq('/v1/admin/radar/operator',admin,{remove:'PROF. BIA'});assert.deepEqual(gone.d.team,['prof. ana']);
  assert.equal(gone.d.professor,'prof. ana'); // remover da lista não troca quem está operando
  // Snapshot mais antigo que o atual é recusado.
  assert.equal((await rq('/v1/snapshot',radar,snap(2000,[],t-100))).s,409);
  // Copy continua vazio: o Radar não vaza para a conta Copy.
  assert.equal((await rq('/v1/state',admin)).d.state,null);
  void ingest;
 }finally{await close();}
});

test('plano Copy não vê o Radar; Sinais vê; sem login é 401',async()=>{
 const {rq,admin,member,close}=await setup();
 try{
  const sig=await member('aluno.sinais','signals'),copy=await member('aluno.copy','copy');
  assert.equal((await rq('/v1/radar/state','')).s,401);
  assert.equal((await rq('/v1/radar/state',copy)).s,403);
  assert.equal((await rq('/v1/radar/state',sig)).s,200);
  assert.equal((await rq('/v1/radar/state',admin)).d.state,null);
 }finally{await close();}
});

test('pacote do Radar usa a conta do Radar e o nome RADAR TRADER',async()=>{
 const {rq,admin,close}=await setup({radarAccount:'777001',masterAccount:'814535'});
 try{
  const list=(await rq('/v1/admin/monitors',admin)).d;
  assert.equal(list.master_account,'814535');assert.equal(list.radar_account,'777001');
  const r=await rq('/v1/admin/monitors/package',admin,{name:'RADAR TRADER'});
  if(r.s===503)return; // sem o .ex5 neste ambiente
  assert.equal(r.s,200);
  const txt=r.d.toString('latin1');
  assert.match(txt,/ExpectedAccount=777001/);assert.match(txt,/conta Radar Trader/);
  const copy=await rq('/v1/admin/monitors/package',admin,{name:'CONTA MÃE'});
  assert.match(copy.d.toString('latin1'),/ExpectedAccount=814535/);
  assert.equal((await rq('/v1/admin/monitors/package',admin,{name:'RADAR TRADER',account:'abc'})).s,400);
 }finally{await close();}
});

test('pacote por professor: nome RADAR TRADER · Prof, conta e servidor no pacote, feed radar, chaves independentes',async()=>{
 const {rq,admin,close}=await setup({radarAccount:'41279914',radarServer:'Exness-MT5Trial3'});
 try{
  assert.equal((await rq('/v1/admin/monitors',admin)).d.radar_server,'Exness-MT5Trial3');
  const a=await rq('/v1/admin/monitors/package',admin,{name:'RADAR TRADER · Prof. Ana'});
  if(a.s===503)return;
  assert.equal(a.s,200);
  const ta=a.d.toString('latin1');
  assert.match(ta,/ExpectedAccount=41279914/);assert.match(ta,/Exness-MT5Trial3/);assert.match(ta,/Prof\. Ana/);
  const b=await rq('/v1/admin/monitors/package',admin,{name:'RADAR TRADER · Prof. Bia'});
  assert.equal(b.s,200);
  const ativos=(await rq('/v1/admin/monitors',admin)).d.monitors.filter(m=>!m.revoked_at).map(m=>m.name).sort();
  assert.deepEqual(ativos,['RADAR TRADER · Prof. Ana','RADAR TRADER · Prof. Bia']); // gerar o da Bia não derruba o da Ana
 }finally{await close();}
});
