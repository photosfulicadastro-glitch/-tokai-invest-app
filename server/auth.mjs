import {randomBytes,randomUUID,createHash,scrypt as scryptCallback,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
const scrypt=promisify(scryptCallback);
const digest=s=>createHash('sha256').update(s).digest('hex');
const secret=()=>randomBytes(32).toString('base64url');
export const publicUser=u=>({id:u.id,username:u.username,name:u.display_name,plan_code:['signals','copy','signals_copy','room'].includes(u.plan_code)?u.plan_code:'signals',role:'reader'});
export const PAYMENT_PLANS={trial:{label:'Teste grátis (7 dias)',days:7},monthly:{label:'Mensal',days:30},quarterly:{label:'Trimestral',days:90},semiannual:{label:'Semestral',days:180},annual:{label:'Anual',days:365}};
export const TERMS_VERSION='signals-copy-risk-v2';
export class HttpError extends Error {constructor(status,message){super(message);this.status=status;}}
export async function readJson(req,limit=8192){
 let size=0;const chunks=[];
 for await(const chunk of req){size+=chunk.length;if(size>limit)throw new HttpError(413,'Solicitação muito grande.');chunks.push(chunk);}
 const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 if(!body||Array.isArray(body)||typeof body!=='object')throw new HttpError(400,'Dados inválidos.');return body;
}
async function passwordHash(password,salt=randomBytes(16).toString('hex')){
 const hash=await scrypt(password,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024});
 return `scrypt$${salt}$${hash.toString('hex')}`;
}
async function matches(password,stored){
 const [,salt,expected]=(stored||'scrypt$00000000000000000000000000000000$'+'0'.repeat(64)).split('$');
 const got=(await passwordHash(password,salt)).split('$')[2];
 return typeof stored==='string'&&timingSafeEqual(Buffer.from(got,'hex'),Buffer.from(expected,'hex'));
}
function accessUntil(value,fallback){
 if(value===undefined)return fallback;
 if(value===null||value==='')return null;
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return undefined;
 const time=Date.parse(value+'T14:59:59.999Z'); // fim do dia selecionado no horário do Japão
 return Number.isSafeInteger(time)&&time>0?time:undefined;
}
export function createAuth(repo,now=()=>Date.now(),checkMaster=()=>false,syncPlan=async()=>{},copyHooks={},opts={}){
 const roomOnly=!!opts.roomOnly;
 const adminUser=roomOnly?{role:'admin',name:'Administrador',room:true}:{role:'admin',name:'Administrador'};
 const pu=u=>roomOnly?{...publicUser({...u,plan_code:'room'}),room:true}:publicUser(u);
 const attempts=new Map();let inFlight=0,lastCleanup=0;
 function throttle(key,max,ms){
  const time=now();for(const [k,v] of attempts)if(v.until<=time)attempts.delete(k);
  if(attempts.size>2000)throw new HttpError(429,'Muitas tentativas. Aguarde alguns minutos.');
  const entry=attempts.get(key)||{count:0,until:time+ms};entry.count++;attempts.set(key,entry);
  if(entry.count>max)throw new HttpError(429,'Muitas tentativas. Aguarde alguns minutos.');
 }
 async function expensive(fn){if(inFlight>=2)throw new HttpError(429,'Servidor ocupado. Tente novamente em instantes.');inFlight++;try{return await fn();}finally{inFlight--;}}
 async function session(user){const value=secret(),expires=now()+12*60*60*1000;if(!await repo.session(digest(value),user,expires,now()))throw new HttpError(401,'Acesso indisponível. Entre novamente.');return {token:value,expires_at:expires,user:pu((await repo.profile(user.id))||user)};}
 return {
  publicUser:pu,
  async resolve(token){if(!/^[A-Za-z0-9_-]{43}$/.test(token))return null;if(await repo.resolveAdmin(digest(token),now()))return adminUser;const user=await repo.resolve(digest(token),now());return user?pu(user):null;},
  async route(req,send,isAdmin,token){
   if(!req.url.startsWith('/v1/auth/')&&!req.url.startsWith('/v1/admin/'))return false;
   if(req.url.startsWith('/v1/admin/')&&!isAdmin)throw new HttpError(403,'Acesso administrativo necessário.');
   if(now()-lastCleanup>3600000){lastCleanup=now();await repo.cleanup(now());}
   if(req.method==='POST'&&req.url==='/v1/auth/admin-login'){
    throttle('admin-login',8,15*60000);const b=await readJson(req);
    if(typeof b.password!=='string'||b.password.length>128)throw new HttpError(401,'Senha inválida.');
    if(checkMaster(b.password)){send(200,{token:b.password,user:adminUser});return true;}
    const admin=await repo.adminPassword();const ok=await expensive(()=>matches(b.password,admin?.password_hash));
    if(!ok)throw new HttpError(401,'Senha administrativa inválida.');
    const value=secret(),expires=now()+12*3600000;await repo.adminSession(digest(value),admin.version,expires);attempts.delete('admin-login');
    send(200,{token:value,expires_at:expires,user:adminUser});return true;
   }
   if(req.method==='POST'&&req.url==='/v1/admin/password'){
    throttle('admin-password',8,15*60000);const b=await readJson(req);
    if(typeof b.password!=='string'||b.password.length!==9)throw new HttpError(400,'Use uma senha administrativa com exatamente 9 caracteres.');
    if(!checkMaster(token)){
     const admin=await repo.adminPassword();
     if(typeof b.current!=='string'||b.current.length>128||!await expensive(()=>matches(b.current,admin?.password_hash)))throw new HttpError(401,'Senha atual inválida.');
    }
    await repo.setAdminPassword(await expensive(()=>passwordHash(b.password)));send(200,{ok:true});return true;
   }
   if(req.method==='POST'&&req.url==='/v1/auth/register'){
    // Cadastro pelo portal da Tokai (Flavio, 10/12/2026): com PORTAL_SIGNUP_URL configurado, a conta nasce no portal,
    // que cobra no Stripe e libera o acesso pela API de integração. Aqui o cadastro aberto deixa de existir.
    if(opts.signupUrl)throw new HttpError(410,'O cadastro do Trade Room agora é feito pelo portal da Tokai.');
    throttle('global-register',20,60*60000);const b=await readJson(req);
    const username=typeof b.username==='string'?b.username.trim().toLowerCase():'',name=typeof b.name==='string'?b.name.trim():'';
    const plan=roomOnly?'room':['signals','copy','signals_copy'].includes(b.plan)?b.plan:null;
    const account=typeof b.mt5_account==='string'?b.mt5_account.trim():'',server=typeof b.broker_server==='string'?b.broker_server.trim():'';
    if(!/^[a-z0-9._-]{3,48}$/.test(username)||!name||name.length>80||typeof b.password!=='string'||b.password.length!==9||!plan)throw new HttpError(400,'Informe nome, usuário válido, plano e senha de exatamente 9 caracteres.');
    if(b.terms_accepted!==true||b.terms_version!==TERMS_VERSION)throw new HttpError(400,'Leia e aceite o Termo de Ciência de Riscos para concluir o cadastro.');
    const needsCopy=!roomOnly&&(plan==='copy'||plan==='signals_copy');
    if(needsCopy&&(!/^[0-9]{4,20}$/.test(account)||server.length<3||server.length>120))throw new HttpError(400,'Para Copy, informe a conta MT5 e o servidor da corretora.');
    const paymentPlan=b.payment_plan===undefined?'monthly':Object.hasOwn(PAYMENT_PLANS,b.payment_plan)?b.payment_plan:null;
    if(!paymentPlan)throw new HttpError(400,'Escolha um plano de pagamento válido.');
    if(roomOnly&&(paymentPlan==='trial'||paymentPlan==='quarterly'))throw new HttpError(400,'Escolha mensal, semestral ou anual.');
    if(needsCopy&&await copyHooks.taken?.(account,server))throw new HttpError(409,'Esta conta MT5 já está vinculada a outro aluno.');
    const password=await expensive(()=>passwordHash(b.password));
    const registered=await repo.register({id:randomUUID(),username,name,passwordHash:password,paymentPlan,plan,account:needsCopy?account:null,server:needsCopy?server:null,now:now()});
    if(!registered)throw new HttpError(409,'Esse nome de usuário já está cadastrado.');
    await repo.acceptTerms(registered.id,TERMS_VERSION,now());
    await syncPlan({userId:registered.id,plan,status:'paused',accessUntil:null,now:now()});
    if(needsCopy)await copyHooks.create?.({userId:registered.id,account,server,now:now()});
    send(202,{ok:true,message:'Cadastro recebido. A equipe Tokai revisará os dados e liberará o acesso.'});return true;
   }
   if(req.method==='POST'&&req.url==='/v1/auth/login'){
    throttle('global-login',100,60000);const b=await readJson(req);
    const username=typeof b.username==='string'?b.username.trim().toLowerCase():'';
    if(!/^[a-z0-9._-]{3,48}$/.test(username)||typeof b.password!=='string'||b.password.length>128)throw new HttpError(401,'Usuário ou senha inválidos.');
    throttle('login:'+username,8,15*60000);
    const u=await repo.find(username);const ok=await expensive(()=>matches(b.password,u?.password_hash));
    if(!ok||u.status!=='active')throw new HttpError(401,'Usuário ou senha inválidos.');
    attempts.delete('login:'+username);send(200,await session(u));return true;
   }
   if(req.method==='POST'&&req.url==='/v1/auth/activate'){
    throttle('global-activate',30,60000);const b=await readJson(req);
    if(typeof b.invite!=='string'||!/^[-_A-Za-z0-9]{43}$/.test(b.invite))throw new HttpError(400,'Convite inválido, utilizado ou expirado.');
    if(typeof b.password!=='string'||b.password.length!==9)throw new HttpError(400,'Use uma senha com exatamente 9 caracteres.');
    if(b.terms_accepted!==true||b.terms_version!==TERMS_VERSION)throw new HttpError(400,'Leia e aceite o Termo de Ciência de Riscos para concluir o cadastro.');
    const hash=digest(b.invite);const invited=await repo.invite(hash);if(!invited)throw new HttpError(400,'Convite inválido, utilizado ou expirado.');
    await repo.acceptTerms(invited.id,TERMS_VERSION,now());
    const password=await expensive(()=>passwordHash(b.password));const u=await repo.redeem(hash,password,now());
    if(!u)throw new HttpError(400,'Convite inválido, utilizado ou expirado.');send(200,await session(u));return true;
   }
   if(req.method==='POST'&&req.url==='/v1/auth/logout'){await repo.logout(digest(token));send(200,{ok:true});return true;}
   if(req.method==='GET'&&req.url==='/v1/admin/users'){send(200,{users:await repo.list()});return true;}
   if(req.method==='POST'&&req.url==='/v1/admin/invites'){
    const b=await readJson(req);const username=typeof b.username==='string'?b.username.trim().toLowerCase():'';
    const name=typeof b.name==='string'?b.name.trim():'';
    if(!/^[a-z0-9._-]{3,48}$/.test(username)||!name||name.length>80)throw new HttpError(400,'Informe nome (até 80 caracteres) e usuário (3 a 48 letras, números, ponto, hífen ou sublinhado).');
    const invite=secret(),expires=now()+72*3600000;
    const plan=roomOnly?'room':['signals','copy','signals_copy'].includes(b.plan)?b.plan:'signals';
    const until=accessUntil(b.access_until,now()+30*24*3600000);if(until===undefined)throw new HttpError(400,'Informe uma data de acesso válida.');
    const result=await repo.create({id:randomUUID(),username,name,hash:digest(invite),expires,now:now(),plan,accessUntil:until});
    if(!result)throw new HttpError(409,'Esse nome de usuário já está cadastrado.');
    await syncPlan({userId:result.id,plan,status:'active',accessUntil:until,now:now()});
    send(201,{invite,expires_at:expires,username});return true;
   }
   if(req.method==='POST'&&req.url==='/v1/admin/memberships'){
    const b=await readJson(req);const plan=roomOnly?'room':['signals','copy','signals_copy'].includes(b.plan)?b.plan:null;const status=['active','paused'].includes(b.status)?b.status:null;
    const until=accessUntil(b.access_until,undefined);if(typeof b.id!=='string'||!plan||!status||until===undefined)throw new HttpError(400,'Dados da mensalidade inválidos.');
    const member=await repo.setMembership({id:b.id,plan,status,accessUntil:until,now:now()});if(!member)throw new HttpError(404,'Usuário não encontrado.');
    await syncPlan({userId:b.id,plan,status,accessUntil:until,now:now()});
    send(200,{member});return true;
   }
   if(req.method==='POST'&&req.url==='/v1/admin/approve'){
    const b=await readJson(req);if(typeof b.id!=='string')throw new HttpError(400,'Aluno inválido.');
    const reg=await repo.pendingRegistration(b.id);if(!reg)throw new HttpError(404,'Cadastro não encontrado.');
    if(reg.status!=='pending')throw new HttpError(409,'Este cadastro não está pendente.');
    const days=PAYMENT_PLANS[reg.payment_plan]?.days??30;
    const until=accessUntil(b.access_until===undefined?new Date(now()+days*864e5+9*36e5).toISOString().slice(0,10):b.access_until,undefined);
    if(!until)throw new HttpError(400,'Informe uma data de acesso válida.');
    if(!await repo.change(b.id,'active'))throw new HttpError(400,'Não foi possível liberar este cadastro.');
    await repo.setMembership({id:b.id,plan:reg.requested_plan,status:'active',accessUntil:until,now:now()});
    await syncPlan({userId:b.id,plan:reg.requested_plan,status:'active',accessUntil:until,now:now()});
    send(200,{ok:true,access_until:until,payment_plan:reg.payment_plan});return true;
   }
   if(req.method==='POST'&&req.url==='/v1/admin/access'){
    const b=await readJson(req);if(typeof b.id!=='string'||!['block','enable','reset','delete'].includes(b.action))throw new HttpError(400,'Ação inválida.');
    if(b.action==='delete'){if(!await repo.remove(b.id))throw new HttpError(404,'Usuário não encontrado.');send(200,{ok:true});return true;}
    if(b.action==='reset'){
     const invite=secret(),expires=now()+72*3600000;const u=await repo.reset(b.id,digest(invite),expires);
     if(!u)throw new HttpError(404,'Usuário não encontrado.');send(200,{invite,expires_at:expires,username:u.username});return true;
    }
    if(!await repo.change(b.id,b.action==='block'?'blocked':'active'))throw new HttpError(400,'Ative o convite antes de alterar o acesso.');
    send(200,{ok:true});return true;
   }
   throw new HttpError(404,'Rota não encontrada.');
  }
 };
}
