// Campeonato do mês: regras e cálculo das notas. Funções puras, sem acesso a banco ou rede.
export const ARENA={balance:10000,leverage:2000,currency:'USD',minDays:10,weights:[0.4,0.3,0.3],mode:0};
const JST=9*3600;
const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));
const isGold=s=>typeof s==='string'&&/^XAUUSD/i.test(s);
const net=d=>(Number(d.profit)||0)+(Number(d.commission)||0)+(Number(d.swap)||0)+(Number(d.fee)||0);
// Início do mês e do dia no Japão, em segundos UTC.
export function periodStarts(nowSec){
 const j=new Date((nowSec+JST)*1000),y=j.getUTCFullYear(),m=j.getUTCMonth(),d=j.getUTCDate();
 const month=Date.UTC(y,m,1)/1000-JST,next=Date.UTC(y,m+1,1)/1000-JST,day=Date.UTC(y,m,d)/1000-JST;
 return {month,next,day,label:y+'-'+String(m+1).padStart(2,'0')};
}
const dayKey=t=>Math.floor((t+JST)/86400);
// Diferença entre o relógio do servidor da corretora e o UTC, arredondada a 15 min (a corretora pode estar em UTC+2/+3).
export function brokerOffset(state){
 const o=Number(state?.broker_time)-Number(state?.observed_at);
 return Number.isFinite(o)?Math.round(o/900)*900:0;
}
// Temporadas: 1 mês de inscrição + 2 meses de campeonato contínuo (jan→fev/mar, abr→mai/jun, jul→ago/set, out→nov/dez).
// Antes do primeiro ciclo (jan/2027) as inscrições ficam abertas para a temporada de fevereiro/2027.
const LAUNCH=2027*12;
const monthStart=i=>Date.UTC(Math.floor(i/12),i%12,1)/1000-JST;
const monthLabel=i=>Math.floor(i/12)+'-'+String(i%12+1).padStart(2,'0');
export function seasonInfo(nowSec){
 const j=new Date((nowSec+JST)*1000),idx=j.getUTCFullYear()*12+j.getUTCMonth(),k=idx-LAUNCH;
 let phase,startIdx;
 if(k<0){phase='registration';startIdx=LAUNCH+1;}
 else{const p=k%3;if(p===0){phase='registration';startIdx=idx+1;}else{phase='competition';startIdx=idx-(p-1);}}
 const win=(s)=>({id:monthLabel(s),start_label:monthLabel(s),end_label:monthLabel(s+1),start:monthStart(s),end:monthStart(s+2)});
 const cur=win(startIdx);
 const last=(phase==='registration'&&k>=3)?win(idx-2):null;
 return {phase,...cur,registration_open:phase==='registration',last};
}
// state: último snapshot do aluno. deals: execuções do aluno desde o início da temporada (e todas as operações de saldo).
// win: janela da temporada {start,end} em segundos UTC; depois de 'end' o resultado fica congelado.
// stops: Set de ids de posição em que o aluno chegou a colocar Stop Loss. firstBalanceTime: horário do depósito inicial (UTC).
export function computeStudent({state,deals,stops,firstBalanceTime,now,win}){
 const P=periodStarts(now),off=brokerOffset(state),issues=[],W=win||{start:P.month,end:P.next},ended=now>=W.end;
 const sinceStart=deals.map(d=>({...d,t:Number(d.time)-off})).filter(d=>d.t>=W.start).sort((a,b)=>a.t-b.t);
 const inMonth=sinceStart.filter(d=>d.t<W.end);
 const trades=inMonth.filter(d=>(d.type==='BUY'||d.type==='SELL')&&isGold(d.symbol));
 const otherTrades=inMonth.filter(d=>(d.type==='BUY'||d.type==='SELL')&&!isGold(d.symbol)).length;
 const balanceOps=inMonth.filter(d=>['BALANCE','CREDIT','CORRECTION','BONUS'].includes(d.type)&&Number(d.profit)!==0&&!(firstBalanceTime!=null&&d.type==='BALANCE'&&Number(d.time)===firstBalanceTime));
 if(Number(state?.trade_mode)!==ARENA.mode)issues.push('Conta real');
 if(state?.currency&&state.currency!==ARENA.currency)issues.push('Moeda diferente de USD');
 if(balanceOps.length)issues.push('Depósito ou saque detectado');
 const goldPos=ended?[]:(state?.positions||[]).filter(p=>isGold(p.symbol));
 const floating=goldPos.reduce((s,p)=>s+(Number(p.profit)||0),0);
 const open=goldPos.length;
 const realizedMonth=trades.reduce((s,d)=>s+net(d),0);
 const realizedToday=ended?0:trades.filter(d=>d.t>=P.day).reduce((s,d)=>s+net(d),0);
 // Saldo no começo do mês: saldo de agora menos tudo o que mexeu no saldo desde então.
 const moved=sinceStart.reduce((s,d)=>s+net(d),0);
 let base=Number(state?.balance)-moved;
 if(!(base>0)||!Number.isFinite(base))base=ARENA.balance;
 const month=realizedMonth+floating,today=realizedToday+floating;
 // Posições fechadas no mês (resultado líquido por posição, em ordem de saída).
 const byPos=new Map();
 for(const d of trades){const r=byPos.get(d.position_id)||{id:d.position_id,net:0,vol:0,entryT:null,exitT:null,side:d.side,closed:false};r.net+=net(d);if(Number(d.entry)===0){r.vol=Math.max(r.vol,Number(d.volume)||0);r.entryT=r.entryT??d.t;}else{r.exitT=d.t;r.closed=true;}byPos.set(d.position_id,r);}
 const closed=[...byPos.values()].filter(r=>r.closed).sort((a,b)=>a.exitT-b.exitT);
 const days=new Set(trades.map(d=>dayKey(d.t))).size,ops=closed.length;
 let pillars=[0,0,0];
 if(ops>0){
  const retPct=month/base*100;
  const R=clamp(retPct/10)*100;
  // Consistência: dias positivos, fator de lucro e dependência de um único dia.
  const perDay=new Map();for(const r of closed){const k=dayKey(r.exitT);perDay.set(k,(perDay.get(k)||0)+r.net);}
  const dayVals=[...perDay.values()],posShare=dayVals.filter(v=>v>0).length/dayVals.length;
  const win=closed.filter(r=>r.net>0).reduce((s,r)=>s+r.net,0),loss=-closed.filter(r=>r.net<0).reduce((s,r)=>s+r.net,0);
  const pf=loss>0?win/loss:(win>0?3:0);
  const best=Math.max(...dayVals,0),conc=win>0?best/win:1;
  const C=(0.4*posShare+0.3*clamp(pf-1)+0.3*(1-clamp((conc-0.25)/0.5)))*100;
  // Disciplina: queda máxima do capital realizado, Stop Loss, lote constante e martingale.
  let eq=0,peak=0,dd=0;for(const r of closed){eq+=r.net;peak=Math.max(peak,eq);dd=Math.max(dd,(peak-eq)/base*100);}
  const slShare=closed.filter(r=>stops?.has(r.id)).length/closed.length;
  const vols=closed.map(r=>r.vol).filter(v=>v>0).sort((a,b)=>a-b),med=vols.length?vols[Math.floor(vols.length/2)]:0;
  const lot=med>0?clamp(1-((vols[vols.length-1]/med)-3)/7):1;
  const byEntry=[...closed].sort((a,b)=>a.entryT-b.entryT);let mart=0;
  for(let i=1;i<byEntry.length;i++)if(byEntry[i-1].net<0&&byEntry[i].entryT>=byEntry[i-1].exitT-1&&byEntry[i].vol>byEntry[i-1].vol*1.8)mart++;
  const martScore=1-clamp((mart/closed.length)/0.2);
  const D=(0.35*(1-clamp((dd-2)/13))+0.35*slShare+0.15*lot+0.15*martScore)*100;
  pillars=[R,C,D].map(v=>Math.round(clamp(v/100)*100));
 }
 const score=Math.round(pillars.reduce((s,v,i)=>s+v*ARENA.weights[i],0));
 return {month:round2(month),today:round2(today),base:round2(base),capital:round2(ended?base+month:Number(state?.balance||0)+floating),pct:round4(month/base*100),ops,days,open,pillars,score,issues,leverage:Number(state?.leverage)||0,other_symbol:otherTrades};
}
const round2=x=>Math.round(x*100)/100,round4=x=>Math.round(x*10000)/10000;
export const eligible=a=>a.issues.length===0&&a.leverage===ARENA.leverage&&a.days>=ARENA.minDays;
export const issueText=a=>a.issues[0]||(a.leverage&&a.leverage!==ARENA.leverage?'Alavancagem fora do padrão · 1:'+new Intl.NumberFormat('pt-BR').format(a.leverage):'');
