// Campeonato do mês: contas DEMO dos alunos, últimos dados recebidos e histórico de execuções.
// Tabelas próprias: não mexem no estado da conta Copy nem do Radar.
export const arenaSchema=`
CREATE TABLE IF NOT EXISTS arena_accounts(user_id TEXT PRIMARY KEY,nickname TEXT NOT NULL,account TEXT NOT NULL,server TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'pending',season TEXT NOT NULL DEFAULT '',consent_at BIGINT NOT NULL,created_at BIGINT NOT NULL,decided_at BIGINT);
CREATE UNIQUE INDEX IF NOT EXISTS arena_accounts_account ON arena_accounts(account);
CREATE TABLE IF NOT EXISTS arena_state(user_id TEXT PRIMARY KEY,body TEXT NOT NULL,received BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS arena_deals(user_id TEXT NOT NULL,id TEXT NOT NULL,deal_time BIGINT NOT NULL,body TEXT NOT NULL,PRIMARY KEY(user_id,id));
CREATE INDEX IF NOT EXISTS arena_deals_time ON arena_deals(deal_time);
CREATE TABLE IF NOT EXISTS arena_applications(id TEXT PRIMARY KEY,season TEXT NOT NULL,name TEXT NOT NULL,email TEXT NOT NULL,nickname TEXT NOT NULL,account TEXT NOT NULL,server TEXT NOT NULL DEFAULT '',lang TEXT NOT NULL DEFAULT 'pt',status TEXT NOT NULL DEFAULT 'pending',created_at BIGINT NOT NULL,decided_at BIGINT);
CREATE TABLE IF NOT EXISTS arena_seasons(id TEXT PRIMARY KEY,body TEXT NOT NULL,created BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS arena_pos(user_id TEXT NOT NULL,pos_id TEXT NOT NULL,sl_set INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(user_id,pos_id));
`;
export function arenaRepository(query){
 const one=async(sql,args)=>(await query(sql,args)).rows[0]??null;
 const all=async(sql,args=[])=>(await query(sql,args)).rows;
 return {
  byUser:id=>one('SELECT * FROM arena_accounts WHERE user_id=$1',[id]),
  byAccount:a=>one('SELECT * FROM arena_accounts WHERE account=$1',[a]),
  list:()=>all('SELECT a.*,s.received AS last_seen FROM arena_accounts a LEFT JOIN arena_state s ON s.user_id=a.user_id ORDER BY a.created_at DESC'),
  async nickTaken(nick,exceptUser){
   const rows=await all('SELECT user_id,nickname FROM arena_accounts');
   return rows.some(r=>r.user_id!==exceptUser&&r.nickname.toLowerCase()===nick.toLowerCase());
  },
  async register(r){
   await query('INSERT INTO arena_accounts(user_id,nickname,account,server,status,season,consent_at,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[r.user_id,r.nickname,r.account,r.server,'pending',r.season||'',r.now,r.now]);
  },
  // Nova temporada: o mesmo aluno se cadastra de novo (conta pode mudar) e volta para análise.
  async reregister(r){
   await query("UPDATE arena_accounts SET nickname=$2,account=$3,server=$4,status='pending',season=$5,consent_at=$6,decided_at=NULL WHERE user_id=$1",[r.user_id,r.nickname,r.account,r.server,r.season,r.now]);
  },
 async applyCreate(a){await query('INSERT INTO arena_applications(id,season,name,email,nickname,account,server,lang,status,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',[a.id,a.season,a.name,a.email,a.nickname,a.account,a.server,a.lang,'pending',a.now]);},
  applyList:()=>all('SELECT * FROM arena_applications ORDER BY created_at DESC'),
  applySet:(id,status,now)=>one('UPDATE arena_applications SET status=$2,decided_at=$3 WHERE id=$1 RETURNING id',[id,status,now]),
  season:async id=>{const r=await one('SELECT body FROM arena_seasons WHERE id=$1',[id]);return r?JSON.parse(r.body):null;},
  async saveSeason(id,body,now){await query('INSERT INTO arena_seasons(id,body,created) VALUES($1,$2,$3) ON CONFLICT(id) DO NOTHING',[id,JSON.stringify(body),now]);},
  async seasons(){return (await all('SELECT id,body FROM arena_seasons ORDER BY id DESC')).map(r=>JSON.parse(r.body));},
  async update(r){
   await query("UPDATE arena_accounts SET nickname=$2,account=$3,server=$4 WHERE user_id=$1",[r.user_id,r.nickname,r.account,r.server]);
  },
  setStatus:(id,status,now)=>one('UPDATE arena_accounts SET status=$2,decided_at=$3 WHERE user_id=$1 RETURNING user_id',[id,status,now]),
  state:async id=>{const r=await one('SELECT body,received FROM arena_state WHERE user_id=$1',[id]);return r?{...JSON.parse(r.body),received:Number(r.received)}:null;},
  async states(){return (await all('SELECT user_id,body,received FROM arena_state')).map(r=>({user_id:r.user_id,...JSON.parse(r.body),received:Number(r.received)}));},
  async saveState(id,state,now){
   await query('INSERT INTO arena_state(user_id,body,received) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET body=excluded.body,received=excluded.received',[id,JSON.stringify(state),now]);
  },
  async saveDeals(id,deals){
   for(const d of deals)await query('INSERT INTO arena_deals(user_id,id,deal_time,body) VALUES($1,$2,$3,$4) ON CONFLICT(user_id,id) DO UPDATE SET deal_time=excluded.deal_time,body=excluded.body',[id,d.id,Number(d.time)||0,JSON.stringify(d)]);
  },
  async dealsSince(since){
   return (await all('SELECT user_id,body FROM arena_deals WHERE deal_time>=$1 ORDER BY deal_time ASC',[since])).map(r=>({user_id:r.user_id,...JSON.parse(r.body)}));
  },
  async earliestBalance(){
   // Primeira operação de saldo de cada conta: é o depósito inicial da demo e não conta como depósito.
   return all("SELECT user_id,MIN(deal_time) AS t FROM arena_deals WHERE body LIKE '%\"type\":\"BALANCE\"%' GROUP BY user_id");
  },
  async markStops(id,positions){
   for(const p of positions)if(Number(p.sl)>0)await query('INSERT INTO arena_pos(user_id,pos_id,sl_set) VALUES($1,$2,1) ON CONFLICT(user_id,pos_id) DO UPDATE SET sl_set=1',[id,p.id]);
   for(const p of positions)if(!(Number(p.sl)>0))await query('INSERT INTO arena_pos(user_id,pos_id,sl_set) VALUES($1,$2,0) ON CONFLICT(user_id,pos_id) DO NOTHING',[id,p.id]);
  },
  async stopFlags(){return all('SELECT user_id,pos_id,sl_set FROM arena_pos');}
 };
}
