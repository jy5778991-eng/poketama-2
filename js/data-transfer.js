// Cross-device one-time game transfer. Uses the same anonymous Supabase
// identity as the leaderboard so the ranking profile can migrate too.
import {getRankingClient} from './online-ranking.js?v=20261212-transfer-client';

const SAVE_KEY='poketama-2-progress-v2';
const SENT_KEY='pota2-transfer-sent-v1';
const PENDING_KEY='pota2-transfer-pending-v1';
const isGameKey=k=>k.startsWith('poketama-2-');
const localGameKeys=()=>Object.keys(localStorage).filter(isGameKey);
const readJSON=(key)=>{try{return JSON.parse(localStorage.getItem(key)||'null');}catch{return null;}};
let busy=false;

function panel(title,body,actions=[],code=''){
 document.getElementById('pota2-transfer-overlay')?.remove();
 const backdrop=document.createElement('div');
 backdrop.id='pota2-transfer-overlay';
 Object.assign(backdrop.style,{position:'fixed',inset:'0',zIndex:'2147483600',background:'rgba(10,18,34,.76)',display:'flex',alignItems:'center',justifyContent:'center',padding:'16px',boxSizing:'border-box'});
 const content=document.createElement('section');
 content.className='party-summary-panel';
 Object.assign(content.style,{width:'min(440px,100%)',padding:'22px',maxHeight:'90vh',overflowY:'auto',boxSizing:'border-box'});
 content.setAttribute('role','dialog');content.setAttribute('aria-modal','true');
 const heading=document.createElement('h2');heading.textContent=title;
 const msg=document.createElement('p');msg.style.whiteSpace='pre-line';
 for(const part of body.split(/(\(주의\))/g)){
  if(part==='(주의)'){const warning=document.createElement('strong');warning.style.color='#c94b4b';warning.textContent=part;msg.append(warning);}
  else msg.append(document.createTextNode(part));
 }
 content.append(heading,msg);
 if(code){
  const field=document.createElement('input');
  field.readOnly=true;field.value=code;
  Object.assign(field.style,{width:'100%',padding:'12px',fontSize:'22px',fontWeight:'900',letterSpacing:'3px',textAlign:'center',boxSizing:'border-box'});
  content.append(field);
  actions=[{text:'코드 복사',action:async()=>{try{await navigator.clipboard.writeText(code);field.select();}catch{field.select();} }},...actions];
 }
 const buttons=document.createElement('div');buttons.style.cssText='display:flex;gap:9px;flex-wrap:wrap;margin-top:16px';
 for(const item of actions){
  const button=document.createElement('button');
  button.type='button';button.className='home-action';button.textContent=item.text;
  button.style.cssText='flex:1 1 125px;padding:12px;font-size:14px';
  button.onclick=()=>{if(busy)return;if(item.close!==false)backdrop.remove();item.action?.()};
  buttons.append(button);
 }
 if(!actions.length){const close=document.createElement('button');close.className='home-action';close.textContent='닫기';close.onclick=()=>backdrop.remove();buttons.append(close);}
 content.append(buttons);backdrop.append(content);document.body.append(backdrop);
 buttons.querySelector('button')?.focus();
 return backdrop;
}
function status(title,message){busy=false;panel(title,message,[{text:'확인'}]);}
function ask(title,body){return new Promise(resolve=>panel(title,body,[
 {text:'취소',action:()=>resolve(false)},
 {text:'계속',action:()=>resolve(true)}
]));}
async function signedClient(){
 const db=await getRankingClient();
 let {data:{session},error}=await db.auth.getSession();
 if(error)throw error;
 if(!session){
  const result=await db.auth.signInAnonymously();
  if(result.error)throw result.error;
  session=result.data.session;
 }
 if(!session?.user?.id)throw Error('서버 계정 연결에 실패했어.');
 return db;
}
function transferableData(){
 const out={};
 for(const key of localGameKeys())out[key]=localStorage.getItem(key);
 if(!out[SAVE_KEY])throw Error('전송할 게임 저장 데이터가 없어.');
 if(JSON.stringify(out).length>2900000)throw Error('저장 데이터가 너무 커서 이전할 수 없어.');
 return out;
}
async function send(){
 if(busy)return;
 if(!await ask('📤 데이터 서버로 보내기',
  '현재 기기의 포켓몬, 진행도, 도감, 업적, 명예의전당과 온라인 랭킹 계정을 다른 기기로 옮겨.\n전송 코드를 발급하면 현재 기기의 게임 저장 데이터가 지워지고, 코드는 7일간 1회만 사용할 수 있어.\n\n계속할까?'))return;
 busy=true;
 try{
  const payload=transferableData(),db=await signedClient();
  const {data,error}=await db.rpc('pota2_transfer_send',{p_payload:payload});
  if(error)throw error;
  const code=String(data||'').toUpperCase();
  if(!/^[A-F0-9]{12}$/.test(code))throw Error('서버가 올바른 이전 코드를 반환하지 않았어.');
  // Keep the issued code safely BEFORE erasing the origin device's save.
  localStorage.setItem(SENT_KEY,JSON.stringify({code,createdAt:Date.now()}));
  for(const key of localGameKeys())localStorage.removeItem(key);
  busy=false;
  panel('✅ 이전 코드 발급', '새 기기의 포케타마2에서 「데이터 이전 → 데이터 서버에서 받기」를 선택해.\n7일 안에 입력해야 해. 코드는 다른 사람에게 보여주지 마.\n현재 기기의 게임은 초기 화면으로 돌아가.',[
   {text:'초기 화면으로',action:()=>location.reload()}
  ],code);
 }catch(e){status('데이터 전송 실패',String(e.message||e)+'\n기존 게임 데이터는 삭제하지 않았어.');}
}
async function receive(){
 if(busy)return;
 const pending=readJSON(PENDING_KEY);
 if(!pending&&localGameKeys().length){
  const confirmed=await new Promise(resolve=>panel('⚠️ 데이터 이전 확인',
   '(주의) 현재 기기의 게임 데이터는 삭제되며, 이전받는 데이터로 대체됩니다.\n\n계속 진행하시겠습니까?',[
    {text:'취소',action:()=>resolve(false)},
    {text:'이전하기',action:()=>resolve(true)}
   ]));
  if(!confirmed)return;
 }
 let code=pending?.code||'';
 if(!code)code=prompt('기존 기기에서 발급한 12자리 데이터 이전 코드를 입력해 주세요.')||'';
 code=code.trim().toUpperCase();
 if(!code)return;
 if(!/^[A-F0-9]{12}$/.test(code)){status('코드 확인','영문 A~F와 숫자로 된 12자리 코드를 입력해 주세요.');return;}
 busy=true;
 let db,previousSession=null,rotated=false,claimed=!!pending;
 try{
  db=await signedClient();
  let payload=pending?.payload;
  if(!payload||pending.code!==code){
   const {data:{session},error:sessionError}=await db.auth.getSession();
   if(sessionError||!session)throw sessionError||Error('서버 계정 연결에 실패했습니다.');
   const profile=await db.from('ranking_profiles').select('user_id').eq('user_id',session.user.id).maybeSingle();
   if(profile.error)throw profile.error;
   if(profile.data){
    // Keep the existing ranking profile and its history under its original
    // anonymous user. A fresh anonymous identity receives the incoming profile.
    previousSession=session;
    const fresh=await db.auth.signInAnonymously();
    if(fresh.error)throw fresh.error;
    rotated=true;
    if(!fresh.data.session||fresh.data.session.user.id===session.user.id)throw Error('새 서버 계정을 생성하지 못했습니다.');
   }
   const result=await db.rpc('pota2_transfer_claim',{p_code:code});
   if(result.error)throw result.error;
   payload=result.data;
   const save=JSON.parse(payload?.[SAVE_KEY]||'null');
   if(!save||typeof save!=='object'||typeof save.id!=='string'||!Number.isInteger(save.level)||save.level<1||save.level>100)
    throw Error('서버의 포케타마2 저장 데이터가 올바르지 않습니다.');
   localStorage.setItem(PENDING_KEY,JSON.stringify({code,payload}));
   claimed=true;
  }
  const done=await db.rpc('pota2_transfer_finish',{p_code:code});
  if(done.error)throw done.error;
  if(done.data!==true)throw Error('서버 이전 완료 확인 실패');
  // Delete old game keys only after the server confirms the transfer.
  for(const key of localGameKeys())localStorage.removeItem(key);
  for(const [key,value] of Object.entries(payload)){
   if(isGameKey(key)&&typeof value==='string')localStorage.setItem(key,value);
  }
  localStorage.removeItem(PENDING_KEY);
  localStorage.removeItem(SENT_KEY);
  busy=false;
  panel('✅ 데이터 이전 완료','포켓몬·도감·업적·명예의전당·랭킹 계정이 이전되었습니다. 게임을 다시 불러옵니다.',[
   {text:'게임 시작',action:()=>location.reload()}
  ]);
 }catch(e){
  if(rotated&&!claimed&&previousSession){
   try{
    const restored=await db.auth.setSession({access_token:previousSession.access_token,refresh_token:previousSession.refresh_token});
    if(restored.error)throw restored.error;
   }catch(restoreError){
    status('계정 연결 확인 필요',String(e.message||e)+'\n기존 계정 연결을 복구하지 못했습니다. 게임 데이터는 삭제하지 않았습니다.');return;
   }
  }
  status('데이터 복원 실패',String(e.message||e)+'\n복원이 중단되었다면 같은 코드로 다시 시도해 주세요.');
 }
}
export function openPota2Transfer(){
 if(busy)return;
 const code=readJSON(SENT_KEY)?.code;
 const pending=readJSON(PENDING_KEY);
 const hasSave=!!localStorage.getItem(SAVE_KEY);
 panel('📦 기기 변경 · 데이터 이전',
  '기기 또는 브라우저를 변경하실 때 현재 게임 데이터를 다른 기기로 이전할 수 있습니다.\n세이브 데이터, 도감, 업적, 명예의전당, 랭킹 계정 정보가 함께 이전됩니다.\n\n(주의) 데이터를 서버로 보내면 현재 기기에서는 더 이상 해당 데이터를 사용하실 수 없습니다.\n\n(주의) 데이터 이전 코드는 1회만 사용 가능하며, 발급 후 7일 동안 유효합니다.\n\n(주의) 이전 완료 후 서버에 저장된 데이터는 삭제됩니다. 타인에게 이전 코드를 노출하지 마세요.',[
  ...(hasSave?[{text:'데이터 서버로 보내기',action:send}]:[]),
  {text:pending?'이전 이어받기':'데이터 서버에서 받기',action:receive},
  ...(code?[{text:'마지막 이전 코드 보기',action:()=>panel('발급한 이전 코드','새 기기에서 입력할 코드야.',[{text:'닫기'}],code)}]:[]),
  {text:'닫기'}
 ]);
}
