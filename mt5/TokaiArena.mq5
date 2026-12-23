#property strict
#property version "1.00"
#property description "TOKAI CAMPEONATO - monitor somente leitura da conta DEMO do aluno. Nao opera."
// Envia saldo, patrimonio, posicoes e historico da conta demo para o Trade Room.
// Instalar em UM grafico XAUUSD. O pacote do aluno ja traz o arquivo TokaiArena.set com as configuracoes.
input string ApiUrl="";
input string IngestToken="";
input long   ExpectedAccount=0;
input string GoldSymbol="XAUUSD";
input int    HistoryDays=90;
input int    SendSeconds=5;

datetime cursor=0;
ulong lastSend=0;
string cursorKey;
string lastStatus="";

string Q(string s){StringReplace(s,"\\","\\\\");StringReplace(s,"\"","\\\"");StringReplace(s,"\r"," ");StringReplace(s,"\n"," ");return "\""+s+"\"";}
string N(double x){return DoubleToString(x,8);}
string ID(ulong x){return Q(StringFormat("%I64u",x));}

string DealTypeName(long t){
 switch((int)t){
  case DEAL_TYPE_BUY:return "BUY";
  case DEAL_TYPE_SELL:return "SELL";
  case DEAL_TYPE_BALANCE:return "BALANCE";
  case DEAL_TYPE_CREDIT:return "CREDIT";
  case DEAL_TYPE_CORRECTION:return "CORRECTION";
  case DEAL_TYPE_BONUS:return "BONUS";
  case DEAL_TYPE_CHARGE:return "CHARGE";
 }
 return "OTHER";
}

void Status(string text){
 if(text==lastStatus)return;
 lastStatus=text;
 Comment("TOKAI CAMPEONATO\n"+text);
}

int OnInit(){
 if(StringFind(ApiUrl,"https://")!=0||StringLen(IngestToken)<32||ExpectedAccount==0||HistoryDays<1||HistoryDays>365||SendSeconds<2||SendSeconds>60)return INIT_PARAMETERS_INCORRECT;
 // Ao reabrir o MT5 a conta ainda nao esta conectada: nao falhar aqui. A conta e conferida no timer.
 cursorKey="TokaiArena_"+IntegerToString(ExpectedAccount)+"_cursor";
 cursor=0;
 EventSetTimer(1);
 Status("Iniciando...");
 return INIT_SUCCEEDED;
}
void OnDeinit(const int reason){EventKillTimer();Comment("");}

void Send();
void OnTimer(){
 if(GetTickCount64()-lastSend<(ulong)SendSeconds*1000)return;
 lastSend=GetTickCount64();
 Send();
}

void Send(){
 if(!TerminalInfoInteger(TERMINAL_CONNECTED)){Status("Sem conexao com a corretora.");return;}
 long login=AccountInfoInteger(ACCOUNT_LOGIN);
 if(login!=ExpectedAccount){Status("Entre na conta "+IntegerToString(ExpectedAccount)+" (agora: "+IntegerToString(login)+").");return;}
 if(TimeCurrent()<=0)return;
 long mode=AccountInfoInteger(ACCOUNT_TRADE_MODE);
 bool demo=(mode==ACCOUNT_TRADE_MODE_DEMO);
 if(cursor==0)cursor=GlobalVariableCheck(cursorKey)?(datetime)GlobalVariableGet(cursorKey):TimeCurrent()-HistoryDays*86400;
 string ds="",ps="";
 int count=0;
 datetime next=cursor;
 // So envia operacoes e historico quando a conta e DEMO. Conta real: envia apenas o cabecalho para o servidor recusar.
 if(demo){
  datetime end=TimeCurrent();
  if(!HistorySelect(cursor-2,end)){Status("Historico indisponivel.");return;}
  int total=HistoryDealsTotal();
  for(int i=0;i<total;i++){
   ulong ticket=HistoryDealGetTicket(i);if(ticket==0)return;
   long type=HistoryDealGetInteger(ticket,DEAL_TYPE);
   datetime dt=(datetime)HistoryDealGetInteger(ticket,DEAL_TIME);
   // Limite de lote apenas na virada de segundo, para nao perder execucoes do mesmo segundo.
   if(count>=500&&dt>next&&next>cursor)break;
   if(count++>0)ds+=",";
   ds+="{\"id\":"+ID(ticket)+",\"position_id\":"+ID((ulong)HistoryDealGetInteger(ticket,DEAL_POSITION_ID))
      +",\"symbol\":"+Q(HistoryDealGetString(ticket,DEAL_SYMBOL))
      +",\"type\":"+Q(DealTypeName(type))
      +",\"entry\":"+IntegerToString(HistoryDealGetInteger(ticket,DEAL_ENTRY))
      +",\"time\":"+IntegerToString(dt)
      +",\"volume\":"+N(HistoryDealGetDouble(ticket,DEAL_VOLUME))
      +",\"price\":"+N(HistoryDealGetDouble(ticket,DEAL_PRICE))
      +",\"profit\":"+N(HistoryDealGetDouble(ticket,DEAL_PROFIT))
      +",\"commission\":"+N(HistoryDealGetDouble(ticket,DEAL_COMMISSION))
      +",\"swap\":"+N(HistoryDealGetDouble(ticket,DEAL_SWAP))
      +",\"fee\":"+N(HistoryDealGetDouble(ticket,DEAL_FEE))+"}";
   if(dt>next)next=dt;
  }
  int pc=0;
  for(int i=0;i<PositionsTotal();i++){
   ulong ticket=PositionGetTicket(i);if(ticket==0)return;
   if(pc++>0)ps+=",";
   ps+="{\"id\":"+ID((ulong)PositionGetInteger(POSITION_IDENTIFIER))
      +",\"symbol\":"+Q(PositionGetString(POSITION_SYMBOL))
      +",\"side\":"+Q(PositionGetInteger(POSITION_TYPE)==POSITION_TYPE_BUY?"BUY":"SELL")
      +",\"volume\":"+N(PositionGetDouble(POSITION_VOLUME))
      +",\"price\":"+N(PositionGetDouble(POSITION_PRICE_OPEN))
      +",\"sl\":"+N(PositionGetDouble(POSITION_SL))
      +",\"tp\":"+N(PositionGetDouble(POSITION_TP))
      +",\"profit\":"+N(PositionGetDouble(POSITION_PROFIT)+PositionGetDouble(POSITION_SWAP))
      +",\"time\":"+IntegerToString(PositionGetInteger(POSITION_TIME))+"}";
  }
 }
 string payload="{\"account\":"+Q(IntegerToString(login))
   +",\"server\":"+Q(AccountInfoString(ACCOUNT_SERVER))
   +",\"company\":"+Q(AccountInfoString(ACCOUNT_COMPANY))
   +",\"currency\":"+Q(AccountInfoString(ACCOUNT_CURRENCY))
   +",\"leverage\":"+IntegerToString(AccountInfoInteger(ACCOUNT_LEVERAGE))
   +",\"trade_mode\":"+IntegerToString(mode)
   +",\"balance\":"+N(AccountInfoDouble(ACCOUNT_BALANCE))
   +",\"equity\":"+N(AccountInfoDouble(ACCOUNT_EQUITY))
   +",\"observed_at\":"+IntegerToString(TimeGMT())
   +",\"broker_time\":"+IntegerToString(TimeCurrent())
   +",\"ea\":\"1.00\""
   +",\"positions\":["+ps+"],\"deals\":["+ds+"]}";
 char data[],response[];string headers;
 int size=StringToCharArray(payload,data,0,WHOLE_ARRAY,CP_UTF8);ArrayResize(data,size-1);
 int code=WebRequest("POST",ApiUrl+"/v1/arena/snapshot","Content-Type: application/json\r\nAuthorization: Bearer "+IngestToken+"\r\n",8000,data,response,headers);
 if(code==200){
  if(demo){cursor=next;GlobalVariableSet(cursorKey,(double)cursor);Status("Conectado. Ultimo envio "+TimeToString(TimeLocal(),TIME_SECONDS));}
  else Status("CONTA REAL detectada. Use somente conta DEMO.");
 }else{
  string msg=CharArrayToString(response,0,WHOLE_ARRAY,CP_UTF8);
  Status("Envio recusado (HTTP "+IntegerToString(code)+"). "+msg);
  Print("TOKAI CAMPEONATO: falha HTTP ",code," erro ",GetLastError()," ",msg);
 }
}
