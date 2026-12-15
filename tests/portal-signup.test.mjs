import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApi} from '../server/server.mjs';
import {sqliteStore} from '../server/storage.mjs';
// Cadastro pelo portal da Tokai (10/12/2026): com PORTAL_SIGNUP_URL a conta nasce no portal; sem ele, nada muda.
const PORTAL='https://tokaiinvest.jp/traderoom',PASSWORD='Senha9!xy';
const cadastro={name:'Aluno Novo',username:'aluno.novo',password:PASSWORD,plan:'signals',payment_plan:'monthly',terms_accepted:true,terms_version:'signals-copy-risk-v2'};
async function boot(opts){
 const dir=mkdtempSync(join(tmpdir(),'tokai-portal-')),server=createApi({storage:sqliteStore(join(dir,'a.sqlite')),viewerToken:'a'.repeat(40),ingestToken:'i'.repeat(40),...opts});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const post=async(path,body)=>{const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});return {s:r.status,d:await r.json()};};
 return {post,close:async()=>{await new Promise(r=>server.close(r));rmSync(dir,{recursive:true});}};
}
test('com o endereço do portal, o cadastro aberto do servidor é recusado (410)',async()=>{
 const t=await boot({portalSignupUrl:PORTAL});
 try{const r=await t.post('/v1/auth/register',cadastro);assert.equal(r.s,410);assert.match(r.d.error,/portal da Tokai/);}finally{await t.close();}
});
test('sem o endereço (ou com endereço inválido) o cadastro continua como antes',async()=>{
 for(const portalSignupUrl of ['','javascript:alert(1)']){
  const t=await boot({portalSignupUrl});
  try{assert.equal((await t.post('/v1/auth/register',cadastro)).s,202);}finally{await t.close();}
 }
});
function tela(hash,portal){
 const root={innerHTML:''},element={addEventListener(){},setAttribute(){}};let foi='';
 const context=vm.createContext({document:{addEventListener(){},getElementById:id=>id==='root'?root:element,querySelectorAll:()=>[]},location:{hash,pathname:'/',search:'',replace(u){foi=u;}},sessionStorage:{getItem(){return '';},removeItem(){}},URL,URLSearchParams,setInterval(){},history:{replaceState(){}}});
 vm.runInContext('window=this;',context);
 if(portal!==undefined)vm.runInContext(`window.TOKAI_PORTAL_SIGNUP_URL=${JSON.stringify(portal)};`,context);
 vm.runInContext(readFileSync(new URL('../live.js',import.meta.url),'utf8'),context);
 return {html:root.innerHTML,foi};
}
test('tela de login: "Assinar pela Tokai" no lugar de "Fazer cadastro" e #cadastro=1 vai ao portal',()=>{
 const comPortal=tela('',PORTAL);
 assert.match(comPortal.html,/Assinar pela Tokai/);assert.match(comPortal.html,/href="https:\/\/tokaiinvest\.jp\/traderoom"/);
 assert.doesNotMatch(comPortal.html,/Fazer cadastro/);
 assert.equal(tela('#cadastro=1',PORTAL).foi,PORTAL);
 const semPortal=tela('');
 assert.match(semPortal.html,/Fazer cadastro/);assert.doesNotMatch(semPortal.html,/Assinar pela Tokai/);
 assert.match(tela('#cadastro=1').html,/Enviar cadastro/);
});
