// Radar Trader: segunda conta (educativa), operada em rodízio pelos professores.
// Fica em tabelas próprias para não mexer no estado da conta Copy (state/deals), que
// alimenta o motor de Copy e as notificações.
import {enqueueDeals} from './push-storage.mjs';
export const radarSchema=`
CREATE TABLE IF NOT EXISTS radar_state(id INTEGER PRIMARY KEY CHECK(id=1),body TEXT NOT NULL,received BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS radar_deals(id TEXT PRIMARY KEY,deal_time BIGINT NOT NULL,body TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS radar_deals_time ON radar_deals(deal_time DESC);
`;
export function radarRepository(query){
 const one=async(sql,args)=>(await query(sql,args)).rows[0]??null;
 return {
  async read(){
   const row=await one('SELECT body,received FROM radar_state WHERE id=1',[]);
   const deals=(await query('SELECT body FROM radar_deals ORDER BY deal_time DESC LIMIT 1000',[])).rows.map(r=>JSON.parse(r.body));
   return {row:row?{body:row.body,received:Number(row.received)}:null,deals};
  },
  // Devolve false quando o snapshot é mais antigo que o estado atual.
  async save(s,time){
   const row=await one('SELECT body FROM radar_state WHERE id=1',[]);
   const previous=row?JSON.parse(row.body):null;
   if(previous&&previous.observed_at>s.observed_at)return false;
   const fresh=[];
   for(const d of s.deals){
    const old=await one('SELECT body FROM radar_deals WHERE id=$1',[d.id]);
    // O professor fica gravado na execução no primeiro instante em que ela aparece.
    if(!old)fresh.push(d);
    d.professor=old?(JSON.parse(old.body).professor??null):(s.professor??null);
    const body=JSON.stringify(d);
    await query('INSERT INTO radar_deals(id,deal_time,body) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET deal_time=excluded.deal_time,body=excluded.body',[d.id,Number(d.time)||0,body]);
   }
   const {deals,...state}=s;state.push_synced=s.deals.length<500;
   if(!('candles' in state)&&previous?.symbol===s.symbol&&previous.candles){state.candles=previous.candles;state.candles_received_at=previous.candles_received_at??null;}
   if('candles' in s)state.candles_received_at=time;
   await enqueueDeals(query,previous,s,fresh,time,'radar-','Radar Trader · ');
   await query('INSERT INTO radar_state(id,body,received) VALUES(1,$1,$2) ON CONFLICT(id) DO UPDATE SET body=excluded.body,received=excluded.received',[JSON.stringify(state),time]);
   return true;
  }
 };
}
