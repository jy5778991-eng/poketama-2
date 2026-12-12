// Online ranking is deliberately isolated from the offline single-player game.
// The Supabase client loads only when a player opens the ranking and connects.
const SUPABASE_URL='https://mkmtggumljmkmpddnpbx.supabase.co';
const SUPABASE_ANON_KEY='sb_publishable_dWR64-bHjZSEd07xYu8ahQ_Tztby2fQ';

const STARTERS=[['eevee','이브이'],['snorlax','먹고자'],['dragonite','미뇽'],['venusaur','이상해씨'],['charizard','파이리'],['blastoise','꼬부기'],['raichu','피츄'],['butterfree','캐터피'],['gengar','고오스'],['gyarados','잉어킹']];
const NAME_KEY='poketama-2-ranking-nickname-v1';
let clientPromise=null,overlay=null,tab='dex',selectedStarter='eevee',rankingRequestId=0;
const el=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;};
const configured=()=>/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(SUPABASE_URL)&&SUPABASE_ANON_KEY.length>20;
export async function getRankingClient(){return client();}
async function client(){
 if(!configured())throw new Error('온라인 랭킹 서버가 아직 연결되지 않았어. 관리자에게 서버 연결을 요청해줘.');
 if(!clientPromise)clientPromise=import('https://esm.sh/@supabase/supabase-js@2.49.10').then(m=>m.createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}}));
 return clientPromise;
}
function notice(msg,error=false){if(!overlay)return;const n=overlay.querySelector('.online-ranking-notice');n.textContent=msg;n.classList.toggle('error',error);}
function displayAverage(sum){return (sum/3).toFixed(2).replace(/\.00$/,'');}
function row(index,name,value,highlight){const r=el('div','online-ranking-row');if(highlight)r.classList.add('mine');r.append(el('strong','',String(index)),el('span','',name),el('b','',value));return r;}

function parseHallParty(value){
 if(typeof value==='string'){try{value=JSON.parse(value);}catch{return null;}}
 if(!Array.isArray(value)&&value&&typeof value==='object')value=value.party||value.members||null;
 if(!Array.isArray(value)||value.length<1||value.length>3)return null;
 const members=value.map(p=>({name:String(p?.name||'포켓몬').slice(0,32),dex:Number(p?.dex),level:Number(p?.level)}));
 return members.every(p=>Number.isInteger(p.dex)&&p.dex>0&&p.dex<=1025&&Number.isInteger(p.level)&&p.level>=1&&p.level<=100)?members:null;
}
function hallPartyFromRow(item){
 for(const key of ['party','pokemon_party','party_data','members','hall_party','pokemon','team']){
  const found=parseHallParty(item?.[key]);
  if(found)return found;
 }
 return null;
}
async function showHallParty(item){
 if(!overlay)return;
 document.querySelector('.online-ranking-party-overlay')?.remove();
 // Keep the ranking panel untouched: a separate fixed modal is needed on phones.
 const backdrop=el('div','online-ranking-party-overlay');
 backdrop.setAttribute('role','dialog');backdrop.setAttribute('aria-modal','true');
 backdrop.setAttribute('aria-label',item.nickname+'의 명예의전당 파티');
 const panel=el('section','online-ranking-party-panel');
 panel.append(el('h2','','🏅 '+item.nickname+'의 명예의전당'));
 panel.append(el('p','online-ranking-party-subtitle','평균 레벨 '+displayAverage(item.level_sum)+' Lv.'));
 const content=el('div','online-ranking-party-content');
 const close=el('button','online-ranking-party-close','닫기');close.type='button';
 close.onclick=()=>backdrop.remove();
 panel.append(content,close);backdrop.append(panel);document.body.append(backdrop);
 close.focus();
 let members=hallPartyFromRow(item);
 if(!members){
  content.replaceChildren(el('p','online-ranking-party-loading','파티 기록을 확인하는 중...'));
  try{
   const db=await client();
   // Older leaderboard views can omit party details. Try optional public records.
   for(const table of (tab==='hall2'?['ranking_hall2_records','ranking_hall2']:['ranking_hall_records','ranking_hall'])){
    const response=await db.from(table).select('*').eq('user_id',item.user_id).eq('starter',item.starter).limit(20);
    if(response.error)continue;
    const matched=(response.data||[]).filter(r=>(item.record_key&&r.record_key===item.record_key)||Number(r.level_sum)===Number(item.level_sum)
      ||(Array.isArray(r.party)&&r.party.reduce((sum,p)=>sum+Number(p?.level||0),0)===Number(item.level_sum)));
    members=matched.map(hallPartyFromRow).find(Boolean)||null;
    if(members)break;
   }
  }catch(e){console.warn('파티 조회 실패',e);}
 }
 if(!backdrop.isConnected)return;
 content.replaceChildren();
 if(members){
  const card=el('article','online-ranking-party-record');
  const title=el('strong','online-ranking-party-record-title','명예의전당 등록 파티');
  const grid=el('div','online-ranking-party-members');
  for(const m of members){
   const cell=el('div','online-ranking-party-member');
   const img=el('img');img.src='https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/'+m.dex+'.png';img.alt=m.name;
   img.loading='lazy';img.onerror=()=>{img.hidden=true;};
   cell.append(img,el('strong','',m.name),el('span','','LV '+m.level));
   grid.append(cell);
  }
  card.append(title,grid);content.append(card);
 }else content.append(el('p','online-ranking-party-unavailable','이 랭킹 기록의 포켓몬 정보는 서버에서 제공되지 않아 표시할 수 없습니다.'));
}

function openModal(snapshot,{onboarding=false}={}){
 if(overlay){overlay.remove();overlay=null;}
 overlay=el('div','online-ranking-overlay');overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','온라인 랭킹');
 const panel=el('section','online-ranking-panel');
 const head=el('div','online-ranking-head');head.append(el('h2','','📡 통신 · 랭킹'));
 const close=el('button','online-ranking-close','✕');close.type='button';close.setAttribute('aria-label','닫기');close.onclick=()=>{document.querySelector('.online-ranking-party-overlay')?.remove();overlay.remove();overlay=null;};head.append(close);panel.append(head);
 panel.append(el('p','online-ranking-intro',onboarding?'🎉 첫 모험을 시작했어! 트레이너 닉네임을 등록하면 온라인 랭킹에 참여할 수 있어. 연결이 안 돼도 게임은 계속할 수 있고, 나중에 랭킹 버튼에서 재시도할 수 있어.':'한번 정한 닉네임은 변경할 수 없습니다. 아래 업데이트 버튼을 누를 때만 내 기록이 서버로 전송됩니다.'));
 const tabs=el('div','online-ranking-tabs');
 for(const [key,label] of [['dex','도감'],['achievements','업적'],['hall','명예의 전당'],['hall2','명예의전당2']]){
  const b=el('button','',label);b.type='button';b.onclick=()=>{tab=key;refresh(snapshot);};b.dataset.tab=key;tabs.append(b);
 }
 panel.append(tabs);
 const control=el('div','online-ranking-starter');control.id='onlineRankingStarter';
 control.setAttribute('role','group');control.setAttribute('aria-label','스타팅 포켓몬 선택');
 for(const [id,name] of STARTERS){
  const button=el('button','online-ranking-starter-button',name);
  button.type='button';button.dataset.starter=id;
  button.onclick=()=>{if(selectedStarter===id)return;selectedStarter=id;refresh(snapshot);};
  control.append(button);
 }
 panel.append(control);
 const board=el('div','online-ranking-board');board.id='onlineRankingBoard';panel.append(board);
 const form=el('div','online-ranking-upload');
 form.append(el('h3','','내 정보 업데이트하기'));
 const name=el('input');name.id='onlineRankingName';name.placeholder='첫 참여 시 닉네임 (2~12자)';name.maxLength=12;name.value=localStorage.getItem(NAME_KEY)||'';name.setAttribute('aria-label','트레이너 닉네임');form.append(name);
 form.append(el('p','online-ranking-help','도감 등록 수, 완료 업적 수, 명예의전당 모든 회차(1~3마리)를 전송해. 같은 스타팅으로 여러 번 달성해도 각각 별도 랭킹 기록으로 등록돼.'));
 const send=el('button','online-ranking-submit',onboarding?'닉네임 등록하고 모험 시작하기':'내 정보 업데이트하기');send.type='button';send.onclick=()=>upload(snapshot,send,{onboarding});form.append(send);if(onboarding)panel.insertBefore(form,tabs);else panel.append(form);
 const n=el('p','online-ranking-notice','');n.setAttribute('role','status');panel.append(n);overlay.append(panel);document.body.append(overlay);
 refresh(snapshot);
}
async function refresh(snapshot){
 if(!overlay)return;
 overlay.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
 overlay.querySelector('#onlineRankingStarter').hidden=!['hall','hall2'].includes(tab);
 overlay.querySelectorAll('[data-starter]').forEach(b=>{
  const active=b.dataset.starter===selectedStarter;
  b.classList.toggle('active',active);
  b.setAttribute('aria-pressed',String(active));
 });
 const requestId=++rankingRequestId;
 const board=overlay.querySelector('#onlineRankingBoard');board.replaceChildren(el('p','online-ranking-loading','랭킹을 불러오는 중...'));
 if(!configured()){board.replaceChildren(el('p','online-ranking-empty','랭킹 화면 준비 완료 · 서버 설정 후 온라인 순위가 표시돼.'));notice('아직 서버 연결 정보가 등록되지 않았어.',true);return;}
 try{
  const db=await client();let response;
  if(tab==='hall2'||tab==='hall'){
   const second=tab==='hall2';
   const primary=second?'ranking_hall2_records_board':'ranking_hall_records_board';
   const fallback=second?'ranking_hall2_board':'ranking_hall_board';
   response=await db.from(primary).select('*').eq('starter',selectedStarter).order('level_sum',{ascending:true}).order('recorded_at',{ascending:true}).limit(100);
   if(response.error){
    const older=await db.from(fallback).select('*').eq('starter',selectedStarter).order('level_sum',{ascending:true}).order('recorded_at',{ascending:true}).limit(100);
    if(!older.error){response=older;notice('기존 랭킹을 표시하고 있어. 전체 회차 등록은 Supabase의 새 SQL 적용 후 가능해.',true);}
   }
  }
  else {
   const tieField=tab==='dex'?'updated_at':'achievement_reached_at';
   response=await db.from('ranking_profiles').select('user_id,nickname,dex_count,achievement_count').order(tab==='dex'?'dex_count':'achievement_count',{ascending:false}).order(tieField,{ascending:true}).limit(100);
   // Remain compatible with the old database until the one-time SQL migration is applied.
   if(response.error&&tab==='achievements'&&/achievement_reached_at/.test(response.error.message||'')){
    response=await db.from('ranking_profiles').select('user_id,nickname,dex_count,achievement_count').order('achievement_count',{ascending:false}).order('updated_at',{ascending:true}).limit(100);
    notice('업적 동점자 순위 고정 기능을 사용하려면 서버 SQL 업데이트가 필요해.',true);
   }
  }
  if(response.error)throw response.error;
  if(!overlay||requestId!==rankingRequestId)return;
  board.replaceChildren();const entries=response.data||[];
  if(!entries.length){board.append(el('p','online-ranking-empty','아직 등록된 기록이 없어. 첫 번째 트레이너가 되어봐!'));return;}
  const {data:{user}}=await db.auth.getUser();
  entries.forEach((item,i)=>{
   const entry=row(i+1,item.nickname,['hall','hall2'].includes(tab)?displayAverage(item.level_sum)+' Lv.':tab==='dex'?item.dex_count+'종':item.achievement_count+'개',user?.id===item.user_id);
   if(['hall','hall2'].includes(tab)){
    entry.classList.add('online-ranking-hall-row');
    const action=el('button','online-ranking-party-button','파티');action.type='button';
    action.setAttribute('aria-label',item.nickname+' 명예의전당 파티 보기');
    action.onclick=()=>showHallParty(item);
    entry.append(action);
   }
   board.append(entry);
  });
 }catch(e){if(!overlay||requestId!==rankingRequestId)return;board.replaceChildren(el('p','online-ranking-empty','순위를 불러오지 못했어.'));notice(e.message||'네트워크 오류',true);}
}
async function upload(getSnapshot,button,{onboarding=false}={}){
 const name=overlay?.querySelector('#onlineRankingName')?.value.trim()||'';
 if(name.length<2||name.length>12){notice('닉네임은 2~12자로 입력해줘.',true);return;}
 if(!configured()){notice('서버 연결이 완료되기 전에는 업로드할 수 없어. 기록은 기기에 그대로 보관돼.',true);return;}
 button.disabled=true;notice('기록을 전송하는 중...');
 try{
  const db=await client();
  let {data:{session}}=await db.auth.getSession();
  if(!session){const signed=await db.auth.signInAnonymously();if(signed.error)throw signed.error;session=signed.data.session;}
  if(!session)throw new Error('트레이너 ID 발급에 실패했어.');
  const record=getSnapshot();
  const hallCount=record.hall?.length||0,hall2Count=record.hall2?.length||0;
  if(!hallCount&&!hall2Count)console.warn('명예의전당 랭킹으로 전송할 유효한 파티 기록이 없습니다.');
  // The legacy RPC still owns nickname, Pokédex and achievement statistics.
  // Hall histories are sent to the new per-victory RPC without starter deduplication.
  const {error}=await db.rpc('upload_ranking',{p_nickname:name,p_dex_count:record.dexCount,p_achievement_count:record.achievementCount,p_hall:[]});
  if(error)throw error;
  let {error:hall2Error}=await db.rpc('upload_ranking_all_hall_records',{p_hall:record.hall,p_hall2:record.hall2});
  // If the new migration is absent, keep the prior Hall leaderboards functional.
  // This does not claim that all victories have been submitted.
  let usingLegacyHall=false;
  if(hall2Error){
   usingLegacyHall=true;
   const bestByStarter=records=>{
    const best=new Map();
    for(const entry of records||[]){
     const score=entry.party.reduce((sum,p)=>sum+p.level,0)/entry.party.length;
     const previous=best.get(entry.starter);
     if(!previous||score<previous.score)best.set(entry.starter,{starter:entry.starter,party:entry.party,score});
    }
    return [...best.values()].map(({starter,party})=>({starter,party}));
   };
   const legacy=await db.rpc('upload_ranking',{p_nickname:name,p_dex_count:record.dexCount,p_achievement_count:record.achievementCount,p_hall:bestByStarter(record.hall)});
   if(legacy.error)throw legacy.error;
   if(record.hall2?.length){
    const oldSecond=await db.rpc('upload_ranking_hall2',{p_hall2:bestByStarter(record.hall2)});
    if(oldSecond.error)console.warn('Legacy Red ranking upload failed',oldSecond.error);
   }
  }
  localStorage.setItem(NAME_KEY,name);
  if(overlay)overlay.querySelector('#onlineRankingName').readOnly=true;
  let savedHall=null,savedHall2=null,checkError=null;
  try{
   const {data:{user}}=await db.auth.getUser();
   if(user){
    const [first,second]=await Promise.all([
     db.from(usingLegacyHall?'ranking_hall':'ranking_hall_records').select('starter,level_sum,party'+(usingLegacyHall?'':',record_key')).eq('user_id',user.id),
     db.from(usingLegacyHall?'ranking_hall2':'ranking_hall2_records').select('starter,level_sum,party'+(usingLegacyHall?'':',record_key')).eq('user_id',user.id)
    ]);
    if(first.error||second.error)checkError=first.error?.message||second.error?.message;
    else{savedHall=first.data||[];savedHall2=second.data||[];}
   }
  }catch(e){checkError=e?.message||String(e);}
  const diagnostic=record.hallDiagnostics;
  const detail=diagnostic?(' · 보유 명전1 '+diagnostic.first.count+'개 / 명전2 '+diagnostic.second.count+'개'+
    (diagnostic.first.ignored.length||diagnostic.second.ignored.length?' · 제외 기록: '+[...diagnostic.first.ignored.map(x=>'명전1 '+x),...diagnostic.second.ignored.map(x=>'명전2 '+x)].join(' / '):'')):'';
  const sent='전송 대상: 명전1 '+hallCount+'개 / 명전2 '+hall2Count+'개';
  const stored=savedHall&&savedHall2?' · 서버 저장: 명전1 '+savedHall.length+'개 / 명전2 '+savedHall2.length+'개':'';
  const missingFirst=savedHall&&record.hall?.filter(x=>!savedHall.some(y=>y.record_key===x.record_key||y.record_key?.startsWith('legacy:')&&y.starter===x.starter&&JSON.stringify(y.party)===JSON.stringify(x.party)))||[];
  const missingSecond=savedHall2&&record.hall2?.filter(x=>!savedHall2.some(y=>y.record_key===x.record_key||y.record_key?.startsWith('legacy:')&&y.starter===x.starter&&JSON.stringify(y.party)===JSON.stringify(x.party)))||[];
  const warning=usingLegacyHall?' · 새 SQL 미적용: 현재는 스타팅별 최고 기록만 저장됨':missingFirst.length||missingSecond.length?' · 일부 기록 미등록: 명전1 '+missingFirst.length+'개 / 명전2 '+missingSecond.length+'개':'';
  notice((usingLegacyHall?'전체 회차 업로드를 위한 새 SQL이 아직 적용되지 않았거나 오류가 있어 기존 랭킹 방식으로 저장했어. ('+hall2Error.message+') · ':'')+
    (checkError?'서버 기록 조회 불가: '+checkError+' · ':'')+
    (hallCount+hall2Count===0?'전송할 유효한 명예의전당 기록이 없어. · ':'')+
    '업데이트 요청 완료 · '+sent+detail+stored+warning+
    (usingLegacyHall?' · 전체 회차 중복 등록은 아직 안 됐어.':' · 같은 스타팅의 여러 기록도 각각 등록돼.'),!!hall2Error||!!warning);
  if(onboarding){overlay?.remove();overlay=null;return;}
  await refresh(getSnapshot);
 }catch(e){notice(e.code==='23505'?'이미 사용 중인 닉네임이야. 다른 이름을 선택해줘.':e.message||'업데이트 실패',true);}
 finally{button.disabled=false;}
}
export function openOnlineRanking(getSnapshot,options){openModal(getSnapshot,options);}
