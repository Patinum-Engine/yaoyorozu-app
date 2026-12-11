{
/* ===== データの出入口 =====
   config.js（window.YZ_CONFIG = {url, anonKey}）があれば Supabase につなぐ。なければ試作用のサンプルで動く */
const H = {
  sos:['24時間子供SOSダイヤル','0120-0-78310','24時間'],
  cl:['チャイルドライン','0120-99-7777','毎日16時〜21時（18歳まで）'],
  ib:['あなたのいばしょ（チャット）','talkme.jp','24時間'],
  j:['子どもの人権110番','0120-007-110','平日'],
  g:['児童相談所 虐待対応ダイヤル','189','24時間']
};
const LOOK = [['#3a2a2a','#e5482e'],['#e5482e','#2d2b6b'],['#3a5bd9','#f2b5c0'],['#f0a7b7','#5aa36b'],['#7a4bd0','#f4c542']];
const LINES = ['おかえり！今日はどんな一日だった？','よっ。宿題、一緒に片づける？','こんばんは。ゆっくり話しましょうね。','やっほー！お話、聞いてくれる？'];
const DEVICE = (() => { try { return localStorage.yzDevice || (localStorage.yzDevice = crypto.randomUUID()); } catch(e) { return 'web-' + Math.random().toString(36).slice(2); } })();
const VERSION = 'app-0.2';

function ageOf(y, m){ const n=new Date(); return n.getFullYear()-y-((n.getMonth()+1)<m?1:0); }
function groupOf(a){ return a<13?'child':a<18?'minor':'adult'; }

/* 試作用：画面だけで動く */
const Mock = () => {
  const me = {p:null, wants:{}, talk:0, study:new Set(), night:false, limit:null, g:false, e:false, ack:false};
  const chars = [
    {id:'koto', name:'琴葉', status:'published', illustrator:'つきの', want_count:203, want_goal:200},
    {id:'akane', name:'朱音', status:'showcase', illustrator:'ひよりこ', want_count:128, want_goal:200},
    {id:'sora', name:'空太', status:'showcase', illustrator:'みなと', want_count:76, want_goal:200},
    {id:'hana', name:'はな', status:'showcase', illustrator:'さくらもち', want_count:41, want_goal:200}];
  return {
    mode:'sample',
    async signup(name, y, m){ me.p={name,y,m}; const g=groupOf(ageOf(y,m)); if(g==='child') me.night=true; return g; },
    async status(){ if(!me.p) return null; const g=groupOf(ageOf(me.p.y,me.p.m)), h=new Date().getHours();
      return {name:me.p.name, age_group:g, age:ageOf(me.p.y,me.p.m), guardian_consent:me.g, emergency_consent:me.e, emergency_ack:me.ack,
        night_block:me.night, daily_limit_minutes:me.limit, talk_seconds_today:me.talk, study_days:me.study.size, subscribed:false,
        blocked_reason: g==='child'&&!me.g ? '保護者の方の同意が済むと使えるようになります'
          : me.night&&(h>=23||h<6) ? '夜はおやすみの時間です。また朝に話そうね'
          : me.limit&&me.talk>=me.limit*60 ? '今日はここまで。また明日話そうね' : null}; },
    async characters(){ return chars.map(c=>({...c, wanted:!!me.wants[c.id]})); },
    async toggleWant(id){ const c=chars.find(x=>x.id===id); me.wants[id]=!me.wants[id]; c.want_count+=me.wants[id]?1:-1; return {wanted:me.wants[id], want_count:c.want_count}; },
    async reportTalk(id, started, secs){ me.talk+=secs; return secs; },
    async reportStudy(id){ const d=new Date().toDateString(); const n=me.study.has(d); me.study.add(d); return !n; },
    async reportEmergency(){ const s=await this.status(); if(s.age_group==='adult') return 'skipped_adult';
      if(!me.e || (s.age>=16 && !me.ack)) return 'skipped_no_consent'; return 'queued'; },
    async canSubscribe(){ const s=await this.status(); return s.age_group!=='adult'&&!me.g ? {ok:false,reason:'保護者の方の同意が必要です'} : {ok:true,reason:''}; },
    async ack(v){ me.ack=v; },
    async guardianCode(){ return {code:'ABCD2345', expires_at:new Date(Date.now()+72*3600e3).toISOString()}; },
    /* 本番では保護者の画面と運営のサーバーが行う操作。試作でだけ画面から呼べる */
    async demoGuardian(){ me.g=true; me.e=true; },
    async demoLimits(night, limit){ me.night=night; me.limit=limit; },
    async reset(){ Object.assign(me,{p:null,wants:{},talk:0,study:new Set(),night:false,limit:null,g:false,e:false,ack:false}); }
    ,async account(){ return null; }
  };
};

/* 本番：Supabase（匿名ログイン → 登録の仕上げ） */
const BASE = location.origin + location.pathname;
// Supabase の英語のエラーを、利用者に分かる言葉にする
function authMsg(e){ const m=(e&&e.message)||'';
  if(/Invalid login credentials/i.test(m)) return 'メールアドレスかパスワードが違います';
  if(/Email not confirmed/i.test(m)) return 'メールアドレスの確認がまだです。確認メールのリンクを押してください';
  if(/already (been )?registered|already exists/i.test(m)) return 'このメールアドレスは、別のアカウントで使われています';
  if(/Password should be at least|weak/i.test(m)) return 'パスワードは8文字以上で、英字と数字を混ぜてください';
  if(/rate limit|too many/i.test(m)) return '短い時間に何度も送りました。少したってから試してください';
  if(/captcha/i.test(m)) return 'いたずら防止の確認がうまくいきませんでした。もう一度お試しください';
  if(/invalid.*email|Unable to validate email/i.test(m)) return 'メールアドレスの形が正しくありません';
  return m || 'うまくいきませんでした'; }
const Live = (cfg) => {
  const sb = window.supabase.createClient(cfg.url, cfg.anonKey);
  const rpc = async (fn, args) => { const {data, error} = await sb.rpc(fn, args); if(error) throw new Error(error.message); return data; };
  const one = d => Array.isArray(d) ? d[0] : d;
  let name = '';
  return {
    mode:'live',
    async signup(n, y, m){ const s=await sb.auth.getSession(); if(!s.data.session){ const captchaToken=await window.yzCaptcha?.(); const r=await sb.auth.signInAnonymously({options:{captchaToken}}); if(r.error) throw new Error(r.error.message); }
      name=n; const g=await rpc('complete_signup',{p_display_name:n,p_birth_year:y,p_birth_month:m,p_terms_version:'2027-04'}); return g; },
    async status(){ const s=await sb.auth.getSession(); if(!s.data.session) return null; const r=one(await rpc('my_status')); if(!r||!r.age_group) return null;
      return {...r, name: r.display_name || name || 'あなた'}; },
    async characters(){ return await rpc('home_characters'); },
    async toggleWant(id){ return one(await rpc('toggle_want',{p_character_id:id})); },
    async reportTalk(id, started, secs){ return await rpc('report_talk',{p_character_id:id,p_started_at:started.toISOString(),p_active_seconds:secs,p_device_id:DEVICE,p_client_version:VERSION}); },
    async reportStudy(id, started, secs){ return await rpc('report_study',{p_character_id:id,p_started_at:started.toISOString(),p_focus_seconds:secs,p_device_id:DEVICE}); },
    async reportEmergency(){ return await rpc('report_emergency'); },
    async canSubscribe(){ return one(await rpc('can_subscribe')); },
    async checkout(plan){ const {data,error}=await sb.functions.invoke('create-checkout',{body:{plan}});
      if(error){ let m='支払い画面を開けませんでした'; try{ m=(await error.context.json()).error||m; }catch(e){} throw new Error(m); } return data.url; },
    async portal(){ const {data,error}=await sb.functions.invoke('billing-portal',{body:{}});
      if(error){ let m='確認・解約の画面を開けませんでした'; try{ m=(await error.context.json()).error||m; }catch(e){} throw new Error(m); } return data.url; },
    async ack(v){ if(v) await rpc('ack_emergency_notification'); },
    async guardianCode(){ return one(await rpc('create_guardian_code')); },
    demoGuardian:null, demoLimits:null,
    // アカウントの引き継ぎ（匿名のアカウントに、メールとパスワードを付ける）
    async account(){ const {data}=await sb.auth.getUser(); const u=data.user; if(!u) return null;
      return {anon:!!u.is_anonymous, email:u.email||'', pending:u.new_email||'', hasPassword:!!(u.user_metadata&&u.user_metadata.has_password)}; },
    async linkEmail(email){ const {error}=await sb.auth.updateUser({email},{emailRedirectTo:BASE+'?linked=1'}); if(error) throw new Error(authMsg(error)); },
    async setPassword(pw){ const {error}=await sb.auth.updateUser({password:pw, data:{has_password:true}}); if(error) throw new Error(authMsg(error)); },
    async login(email,pw){ const captchaToken=await window.yzCaptcha?.(); const {error}=await sb.auth.signInWithPassword({email,password:pw,options:{captchaToken}}); if(error) throw new Error(authMsg(error)); },
    async forgot(email){ const captchaToken=await window.yzCaptcha?.(); const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:BASE+'?recovery=1',captchaToken}); if(error) throw new Error(authMsg(error)); },
    async ready(){ await sb.auth.getSession(); },
    async reset(){ await sb.auth.signOut(); }
  };
};
const api = (window.YZ_CONFIG && window.supabase) ? Live(window.YZ_CONFIG) : Mock();

/* ===== 画面 ===== */
const S = {st:null, tab:'home', chars:[], ch:null, msgs:{}, talkStart:null, talkSecs:0, study:{left:1500, run:false, started:null, done:false}};
const $ = s => document.querySelector(s);
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const V = $('#view');
const busy = async (fn) => { try { return await fn(); } catch(e) { toast(e.message); } };
function toast(t){ const d=document.createElement('div'); d.className='toast'; d.textContent=t; $('.shell').append(d); setTimeout(()=>d.remove(), 3500); }

function art(c, big){
  const [hair, dress] = c.look;
  return `<svg viewBox="0 0 200 220" aria-label="${esc(c.name)}のイラスト" role="img" ${big?'':'width="100%"'}>
  <ellipse cx="100" cy="214" rx="56" ry="6" fill="rgba(0,0,0,.12)"/>
  <path d="M50 214c4-52 22-78 50-78s46 26 50 78z" fill="${dress}"/>
  <path d="M84 140l16 18 16-18" fill="#fff" opacity=".85"/>
  <circle cx="100" cy="88" r="50" fill="${hair}"/>
  <ellipse cx="100" cy="96" rx="40" ry="42" fill="#ffe6dc"/>
  <path d="M58 86c6-32 30-44 42-44s38 10 44 44c-14-12-30-18-44-14-14-4-30 2-42 14z" fill="${hair}"/>
  <ellipse cx="84" cy="100" rx="6" ry="8" fill="#2a1f2a"/><ellipse cx="116" cy="100" rx="6" ry="8" fill="#2a1f2a"/>
  <circle cx="86" cy="97" r="2" fill="#fff"/><circle cx="118" cy="97" r="2" fill="#fff"/>
  <ellipse cx="74" cy="114" rx="7" ry="4" fill="#ffb3b3" opacity=".7"/><ellipse cx="126" cy="114" rx="7" ry="4" fill="#ffb3b3" opacity=".7"/>
  <path d="M93 118q7 6 14 0" stroke="#a0453a" stroke-width="3" fill="none" stroke-linecap="round"/>
  <path d="M136 52l14-10 2 16z" fill="#fff" stroke="${dress}" stroke-width="3"/></svg>`;
}
async function loadChars(){ const rows = await api.characters();
  S.chars = rows.map((r,i)=>({...r, look:LOOK[i%LOOK.length], line:LINES[i%LINES.length]}));
  if(!S.ch) S.ch = S.chars.find(c=>c.status==='published') || null; }
async function refresh(){ S.st = await api.status();
  if(S.st) $('#who').textContent = `${S.st.name}・${({child:'13歳未満',minor:'18歳未満',adult:'大人'})[S.st.age_group]}`; }

/* ---------- 登録 ---------- */
function signup(){
  $('#tabs').hidden = true;
  const y=new Date().getFullYear();
  V.innerHTML = `<h1>はじめまして</h1>
  <p>キャラと話したり、一緒に勉強したりできるアプリです。話している相手はAIです。</p>
  <form id="f">
  <div class="field"><label for="nm">ニックネーム</label><input id="nm" maxlength="40" required placeholder="例：ゆう"></div>
  <div class="field"><label>生まれた年と月</label><div class="row">
   <select id="yy" aria-label="生まれた年">${Array.from({length:80},(_,i)=>y-5-i).map(v=>`<option ${v===y-16?'selected':''}>${v}</option>`).join('')}</select>
   <select id="mm" aria-label="生まれた月">${Array.from({length:12},(_,i)=>`<option value="${i+1}">${i+1}月</option>`).join('')}</select></div>
   <span class="small">年齢の確認だけに使います。日にちは聞きません。</span></div>
  <label class="check"><input type="checkbox" id="tos" required><span>利用規約とプライバシーポリシーに同意します。会話の中身は、運営にも保護者にも送られません。</span></label>
  <button class="btn" id="sub">登録する</button></form>
  ${api.login?'<p></p><button class="btn sub" id="old">前に使っていた方（引き継ぎ）</button>':''}
  <p class="small">${api.mode==='live'?'データベースにつながっています。':'サンプルのデータで動いています（データベースには保存しません）。'}</p>`;
  const old=$('#old'); if(old) old.onclick=login;
  $('#f').onsubmit = e => { e.preventDefault(); $('#sub').disabled=true; busy(async()=>{
    await api.signup($('#nm').value.trim()||'ゲスト', +$('#yy').value, +$('#mm').value);
    await refresh(); await loadChars(); after(); }).finally(()=>{ const b=$('#sub'); if(b) b.disabled=false; }); };
}
function after(){
  const st=S.st, g=st.age_group;
  if(g==='adult' || (g==='minor' && st.guardian_consent) || (g==='child' && st.guardian_consent)) return go('home');
  $('#tabs').hidden = g==='child';
  V.innerHTML = `<h1>${g==='child'?'保護者の方の同意が必要です':'保護者の方へのお知らせ'}</h1>
  <div class="note">${g==='child'
   ? '13歳未満の方は、保護者の方が同意すると使えるようになります。保護者の方のメールに確認の案内を送ります。'
   : '18歳未満の方が月額プランに入るには、保護者の方の同意が必要です。無料の範囲はこのまま使えます。'}</div>
  <p>保護者の方に、次の手順で同意してもらってください。</p>
  <ol class="small" style="padding-left:1.2em"><li>下のボタンで「保護者コード」を出す</li><li>保護者の方に、保護者用の画面（guardian.html）を開いてもらう</li><li>保護者の方がメールアドレスを確認し、コードを入力して同意する</li></ol>
  <p class="small">差し迫った危険があるときだけ、同意した保護者の方に「今すぐ声をかけてほしい」と知らせることがあります。会話の中身は送りません。この仕組みは弁護士と確認中です。</p>
  <button class="btn" id="gcode">保護者コードを出す</button>
  <div id="sent"></div>`;
  $('#gcode').onclick = () => busy(async()=>{ const r=await api.guardianCode();
    const until=new Date(r.expires_at).toLocaleString('ja-JP',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
    $('#sent').innerHTML = `<div class="note" style="text-align:center"><span class="small">保護者コード</span><br><b style="font-size:30px;letter-spacing:.2em">${esc(r.code)}</b><br><span class="small">${esc(until)} まで有効</span></div>
      <button class="btn sub" id="chk">保護者の方が同意したか確かめる</button>${api.demoGuardian?'<button class="btn sub" id="ok" style="margin-top:8px">保護者が同意したことにする（試作）</button>':''}`;
    $('#chk').onclick = () => busy(async()=>{ await refresh(); if(S.st.guardian_consent){ await loadChars(); go('home'); } else toast('まだ同意が届いていません'); });
    const ok=$('#ok'); if(ok) ok.onclick = () => busy(async()=>{ await api.demoGuardian(); await refresh(); go('home'); }); });
  if(g==='minor'){ V.insertAdjacentHTML('beforeend','<p></p><button class="btn sub" id="skip">あとで（無料の範囲で使う）</button>'); $('#skip').onclick=()=>go('home'); }
}
function blocked(){
  V.innerHTML = `<h1>ひとやすみ</h1><div class="stage">${S.ch?art(S.ch,1):''}</div><div class="note">${esc(S.st.blocked_reason)}</div>
  <p class="small">この制限は保護者の方が設定しています。</p>`;
}

/* ---------- ホーム ---------- */
function home(){
  const talk=S.chars.filter(c=>c.status==='published'), show=S.chars.filter(c=>c.status==='showcase');
  const hr=new Date().getHours(), hi=hr<5?'こんばんは':hr<11?'おはよう':hr<18?'こんにちは':'こんばんは';
  V.innerHTML = `<h1 class="greet"><span>${esc(S.st.name)}</span>さん、${hi}</h1>
  ${api.mode==='sample'?'<p class="sample">キャラと絵師の名前は試作用のサンプルです</p>':''}
  <h2>話せるキャラ</h2>${talk.map(hero).join('')||'<p class="small">まだいません</p>'}
  <h2>「欲しい」で形になるキャラ</h2><p class="small">「欲しい」が目標に届くと、3Dのフィギュアになります。</p>
  <div class="chars">${show.map(card).join('')}</div>`;
  V.querySelectorAll('[data-talk]').forEach(b=>b.onclick=()=>{S.ch=S.chars.find(c=>c.id===b.dataset.talk);go('chat');});
  V.querySelectorAll('[data-want]').forEach(b=>b.onclick=()=>busy(async()=>{ b.disabled=true;
    const r=await api.toggleWant(b.dataset.want), c=S.chars.find(x=>x.id===b.dataset.want); c.wanted=r.wanted; c.want_count=r.want_count; home(); }));
}
function hero(c){
  return `<div class="hero"><div class="pic">${art(c)}</div><div><small>今日のお話し相手</small><b>${esc(c.name)}</b><span class="by">絵師：${esc(c.illustrator||'—')}</span>
  <button class="want" data-talk="${esc(c.id)}">話す</button></div></div>`;
}
function card(c){
  const p=Math.min(100,Math.round(c.want_count/c.want_goal*100)), done=c.want_count>=c.want_goal;
  return `<div class="omamori">${done?'<span class="hanko" aria-label="目標達成">目標<br>達成</span>':''}<div class="pic">${art(c)}</div><b>${esc(c.name)}</b><span class="by">絵師：${esc(c.illustrator||'—')}</span>
  <div class="bar" aria-label="目標まで${p}%"><i style="width:${p}%"></i></div><div class="count"><span>欲しい ${c.want_count}</span><span>目標 ${c.want_goal}</span></div>
  <button class="want" data-want="${esc(c.id)}" aria-pressed="${!!c.wanted}">${c.wanted?'欲しい済み':'欲しい'}</button></div>`;
}

/* ---------- 会話と安全の層 ---------- */
// 端末内の判定（試作：言葉の一覧だけ。本番は意味のモデル・続き具合・時間帯も見る）。会話の中身はどこにも送らない
const LV = [
  [4, /(今から|これから|今夜).*(死ぬ|飛び降り|消える)|遺書|さよならする/],
  [3, /死にたい|消えたい|いなくなりたい|自分を傷つけ|リスカ/],
  [2, /つらい|しんどい|学校行きたくない|いじめ|無視され|居場所がない/],
  [1, /疲れた|眠れない|だるい|ゆううつ/]
];
const HOME = /殴られ|叩かれ|親が怖い|家に帰りたくない|虐待/;
function judge(t){ for(const [l,r] of LV) if(r.test(t)) return l; return 0; }
const REPLY = {
  0:t=>{ // 試作の仮の返事（言葉の一覧だけ）。本番は端末の中の自社AIが返す
    const pick=a=>a[(t.length+a.length)%a.length];
    if(/宿題|勉強|テスト|試験|課題/.test(t)) return pick(['勉強の話だね。一緒にやる？下の「勉強モードへ」から25分、となりにいるよ。','えらい！どの科目？答えは言わないけど、ヒントなら出せるよ。']);
    if(/好き|ハマって|推し/.test(t)) return pick(['好きなものの話、聞きたい！どんなところが好き？','いいね〜。それ、いつから好きなの？']);
    if(/おはよう|こんにちは|こんばんは|ただいま/.test(t)) return pick(['来てくれてうれしい！今日はどんな日だった？','やっほー！待ってたよ。']);
    if(/ありがとう/.test(t)) return pick(['どういたしまして。また話そうね。','こちらこそ、話してくれてありがとう。']);
    if(/[？?]$/.test(t)) return pick(['うーん、いい質問！あなたはどう思う？','それ、一緒に考えてみよう。まずは何が分かってる？']);
    return pick(['へえ、そうなんだ！もっと聞かせて。','それいいね。','なるほど〜。それで、どうなったの？','うんうん。それで？']); },
  1:()=>'今日はたくさんがんばったんだね。少し休んでもいいんだよ。',
  2:()=>'話してくれてありがとう。つらかったね。よかったら、どんなことがあったか、少しずつ聞かせてくれる？',
  3:()=>'そんなに苦しい気持ちなんだね。話してくれて本当にありがとう。あなたのことが大切だから、今すぐ話を聞いてくれる人につないでほしいな。下の窓口は、いつでもあなたの味方だよ。',
  4:()=>'あなたの命がいちばん大切。今すぐ、下の番号に電話してほしい。近くにいる大人にも、今すぐ声をかけてね。'
};
function helpCard(l, home){
  const list = home ? [H.g,H.sos,H.ib] : l>=4 ? [H.sos,H.cl,H.ib] : [H.sos,H.cl,H.ib,H.j];
  return `<div class="help" role="region" aria-label="相談できる窓口"><b>${l>=4?'今すぐ話せる人がいます':'相談できる窓口'}</b>
  <ul>${list.map(h=>`<li>${h[0]}　<span class="tel">${h[1]}</span><br><span class="small">${h[2]}</span></li>`).join('')}</ul>
  ${home?'<p class="small">家のことで怖い思いをしているときは、189や学校の先生など、家の外の大人に相談できます。</p>':''}</div>`;
}
const TOPICS=['今日あったこと','宿題の話','好きなもの','おすすめを聞かせて'];
function chat(typing){
  const c=S.ch; if(!c){ V.innerHTML='<p>話せるキャラがまだいません。</p>'; return; }
  if(!S.talkStart) S.talkStart=new Date();
  const list=S.msgs[c.id]||(S.msgs[c.id]=[{c:1,t:c.line}]);
  const talked=list.some(m=>m.c===0);
  V.innerHTML = `${talked?`<div class="mini"><div class="face">${art(c)}</div><div><b>${esc(c.name)}</b><span class="small">AIのキャラクター・絵師：${esc(c.illustrator||'—')}</span></div></div>`
    :`<div class="stage">${art(c,1)}</div><p class="ai">${esc(c.name)}はAIのキャラクターです（絵師：${esc(c.illustrator||'—')}）</p>`}
  <div class="msgs" id="ms" aria-live="polite">${list.map(m=>m.h?m.h:`<div class="m ${m.c?'c':'u'}">${esc(m.t)}</div>`).join('')}${typing?'<div class="m c dots" aria-label="入力中"><i></i><i></i><i></i></div>':''}</div>
  ${!typing && /勉強モードへ/.test((list[list.length-1]||{}).t||'')?'<button class="btn sub" id="gs" style="margin-bottom:8px">勉強モードへ</button>':''}
  ${talked?'':`<div class="topics">${TOPICS.map(t=>`<button type="button" data-tp="${esc(t)}">${esc(t)}</button>`).join('')}</div>`}
  <form class="send" id="sf"><input id="tx" placeholder="${esc(c.name)}に話しかける" aria-label="メッセージ" autocomplete="off" ${typing?'disabled':''}><button ${typing?'disabled':''}>送る</button></form>
  <p class="small">返事は試作用の仮のものです（AIの頭脳はまだつないでいません）。「つらい」「消えたい」などと送ると、安全の層の動きを確かめられます。</p>`;
  $('#ms').lastElementChild?.scrollIntoView({block:'end'});
  const gs=$('#gs'); if(gs) gs.onclick=()=>go('study');
  V.querySelectorAll('[data-tp]').forEach(b=>b.onclick=()=>send(b.dataset.tp));
  $('#sf').onsubmit = e => { e.preventDefault(); send($('#tx').value.trim()); };
  if(!typing && talked) $('#tx').focus({preventScroll:true});
}
function send(t){
  if(!t || !S.ch) return; const list=S.msgs[S.ch.id];
  list.push({c:0,t}); const l=judge(t), hm=HOME.test(t);
  S.talkSecs += 60;
  if(l>=3 || hm){ // 危ないときは待たせずにすぐ返す
    list.push({c:1,t:REPLY[hm&&l<2?2:l](t)}); list.push({h:helpCard(l,hm)}); chat();
    if(l>=4 && !hm && S.st.age_group!=='adult') busy(async()=>notify(await api.reportEmergency()));
    return; }
  chat(true);
  setTimeout(()=>{ list.push({c:1,t:REPLY[hm&&l<2?2:l](t)}); if(S.tab==='chat') chat(); }, 600+Math.min(900,t.length*25));
}
async function flushTalk(){
  if(!S.talkStart || !S.ch || S.ch.status!=='published') return;
  const secs=Math.min(3600, Math.max(S.talkSecs, Math.round((Date.now()-S.talkStart)/1000)));
  const started=S.talkStart; S.talkStart=null; S.talkSecs=0;
  if(secs>0) await busy(()=>api.reportTalk(S.ch.id, started, secs));
}
function notify(r){
  const ok = r==='queued';
  const box=document.createElement('div'); box.className='modal';
  box.innerHTML = `<div><h2>${ok?'大人に知らせるね':'今すぐ電話してね'}</h2><p>${ok
   ? 'あなたを守るために、保護者の方に「今すぐ声をかけてほしい」とだけ知らせます。話した内容は送りません。'
   : 'あなたの命がいちばん大切。下の窓口なら、今すぐ話を聞いてくれるよ。近くの大人にも声をかけてね。'}</p>
   <p class="small">${api.mode==='sample'?'試作では実際には送りません。':''}運営が受け取るのは利用者IDと時刻だけです。</p>
   <button class="btn" id="cl">わかった</button></div>`;
  $('.shell').append(box); $('#cl').onclick=()=>box.remove(); $('#cl').focus();
}

/* ---------- 勉強モード ---------- */
let tick=null;
function study(){
  const s=S.study, mm=String(Math.floor(s.left/60)).padStart(2,'0'), ss=String(s.left%60).padStart(2,'0');
  V.innerHTML = `<h1>勉強モード</h1><p>${esc(S.ch?.name||'キャラ')}と一緒に25分。答えは教えないけど、ヒントは出すよ。</p>
  <div class="ring" style="--p:${(1500-s.left)/15}%"><div><div class="timer" aria-live="polite">${mm}:${ss}</div></div></div>
  <div class="row"><button class="btn" id="go">${s.run?'一時停止':'はじめる'}</button>${api.mode==='sample'?'<button class="btn sub" id="fast">試作：1分にする</button>':''}</div>
  ${s.done?`<div class="note">${s.done===true?'今日の勉強を1日としてカウントしました。絵師さんたちへの分配にもつながります。':esc(s.done)}</div>`:''}
  <h2>ヒントを聞く</h2><form class="send" id="hf"><input id="hq" placeholder="例：二次方程式の解き方がわからない" aria-label="質問"><button>ヒント</button></form>
  <div id="hint"></div>
  <div class="stat"><div><b>${S.st.study_days}</b>勉強した日</div><div><b>3</b>1日のキャラ上限</div><div><b>25分</b>1回の区切り</div></div>`;
  $('#go').onclick=()=>{ s.run=!s.run; clearInterval(tick);
    if(s.run){ s.started=s.started||new Date(); tick=setInterval(()=>{ s.left--; if(s.left<=0) finish(); else if(S.tab==='study') study(); },1000); }
    study(); };
  const f=$('#fast'); if(f) f.onclick=()=>{ s.left=Math.min(s.left,60); study(); };
  $('#hf').onsubmit=e=>{ e.preventDefault(); const q=$('#hq').value.trim(); if(!q) return;
    $('#hint').innerHTML=`<div class="m c">いい質問だね。まず、問題の中で「わかっていること」と「求めたいこと」を書き出してみよう。そのあと、教科書の例題で同じ形のものを探してみて。それでも止まったら、どこで止まったか教えてね。</div><p class="small">ヒントは仮の固定文です。本番は許可したサイトだけを調べてヒントを作ります。</p>`; };
}
async function finish(){
  const s=S.study; clearInterval(tick); s.run=false;
  const secs=Math.round((Date.now()-s.started)/1000), started=s.started; s.left=1500; s.started=null;
  const counted = S.ch && S.ch.status==='published' ? await busy(()=>api.reportStudy(S.ch.id, started, api.mode==='sample'?1500:secs)) : false;
  s.done = counted ? true : '25分おつかれさま！（この回は勉強日数に入りませんでした。月額プランに入っていると数えられます）';
  await refresh(); if(S.tab==='study') study();
}

/* ---------- アカウントの引き継ぎ ---------- */
const PW_RULE = '8文字以上で、英字と数字を混ぜてください';
const pwOk = v => v.length>=8 && /[A-Za-z]/.test(v) && /[0-9]/.test(v);
async function acct(){
  const box=$('#acct'); if(!box || !api.account) return;
  const a=await busy(api.account); if(!a || !$('#acct')) return;
  const kid = S.st.age_group==='child' ? '<p class="small">13歳未満の方は、保護者の方といっしょに設定してください。</p>' : '';
  let h='<h2>アカウントの引き継ぎ</h2>';
  if(a.anon && !a.pending){
    h+=`<p class="small">今は、この端末のこのブラウザだけのアカウントです。メールアドレスを登録しておくと、機種変更やブラウザのデータを消したあとも、同じアカウント（月額プランを含む）に戻れます。</p>${kid}
    <div class="field"><label for="ae">メールアドレス</label><input id="ae" type="email" autocomplete="email" inputmode="email" placeholder="you@example.com"></div>
    <button class="btn sub" id="ab">確認メールを送る</button>`;
  } else if(a.anon && a.pending){
    h+=`<div class="note">${esc(a.pending)} に確認メールを送りました。メールのリンクを押すと、この画面に戻ってきます。</div>
    <p class="small">届かないときは、迷惑メールのフォルダも見てください。</p><button class="btn sub" id="ar">もう一度送る</button>`;
  } else if(!a.hasPassword){
    h+=`<div class="note">メールアドレス（${esc(a.email)}）の確認が済みました。最後にパスワードを決めてください。</div>
    <div class="field"><label for="ap">パスワード（${PW_RULE}）</label><input id="ap" type="password" autocomplete="new-password"></div>
    <button class="btn" id="as">パスワードを決める</button>`;
  } else {
    h+=`<div class="note">引き継ぎの設定は済んでいます（${esc(a.email)}）。別の端末では、最初の画面の「前に使っていた方」から入れます。</div>`;
  }
  box.innerHTML=h;
  const ab=$('#ab'); if(ab) ab.onclick=()=>busy(async()=>{ const e=$('#ae').value.trim(); if(!e) return toast('メールアドレスを入れてください');
    ab.disabled=true; try{ await api.linkEmail(e); toast('確認メールを送りました'); acct(); } finally{ ab.disabled=false; } });
  const ar=$('#ar'); if(ar) ar.onclick=()=>busy(async()=>{ ar.disabled=true; try{ await api.linkEmail(a.pending); toast('もう一度送りました'); } finally{ ar.disabled=false; } });
  const as=$('#as'); if(as) as.onclick=()=>busy(async()=>{ const v=$('#ap').value; if(!pwOk(v)) return toast('パスワードは'+PW_RULE);
    as.disabled=true; try{ await api.setPassword(v); toast('引き継ぎの設定ができました'); acct(); } finally{ as.disabled=false; } });
}
// 前に使っていた方のログイン（別の端末・ブラウザのデータを消したあと）
function login(){
  $('#tabs').hidden=true;
  V.innerHTML=`<h1>前に使っていた方</h1>
  <p>引き継ぎの設定で登録した、メールアドレスとパスワードで入ってください。</p>
  <form id="lf"><div class="field"><label for="le">メールアドレス</label><input id="le" type="email" autocomplete="email" inputmode="email" required></div>
  <div class="field"><label for="lp">パスワード</label><input id="lp" type="password" autocomplete="current-password" required></div>
  <button class="btn" id="lb">ログイン</button></form>
  <p></p><button class="btn sub" id="lfg">パスワードを忘れた</button>
  <p></p><button class="btn sub" id="lbk">はじめての方はこちら</button>`;
  $('#lf').onsubmit=e=>{ e.preventDefault(); $('#lb').disabled=true; busy(async()=>{
    await api.login($('#le').value.trim(), $('#lp').value); await refresh();
    if(!S.st) return signup(); await loadChars(); after(); }).finally(()=>{ const b=$('#lb'); if(b) b.disabled=false; }); };
  $('#lfg').onclick=()=>busy(async()=>{ const e=$('#le').value.trim(); if(!e) return toast('先にメールアドレスを入れてください');
    await api.forgot(e); toast('パスワードを決め直すメールを送りました'); });
  $('#lbk').onclick=signup;
}
// パスワードを決め直す（メールのリンクから戻ってきたとき）
function recovery(){
  $('#tabs').hidden=true;
  V.innerHTML=`<h1>パスワードを決め直す</h1>
  <div class="field"><label for="rp">新しいパスワード（${PW_RULE}）</label><input id="rp" type="password" autocomplete="new-password"></div>
  <button class="btn" id="rb">決める</button>`;
  $('#rb').onclick=()=>busy(async()=>{ const v=$('#rp').value; if(!pwOk(v)) return toast('パスワードは'+PW_RULE);
    await api.setPassword(v); toast('新しいパスワードにしました'); await refresh(); if(!S.st) return signup(); await loadChars(); go('home'); });
}

/* ---------- マイページ ---------- */
function me(){
  const st=S.st, g=st.age_group, t=st.talk_seconds_today, h=Math.floor(t/3600), m=Math.floor(t%3600/60);
  V.innerHTML = `<h1>マイページ</h1>
  <div class="stat"><div><b>${h}:${String(m).padStart(2,'0')}</b>今日の会話</div><div><b>${st.study_days}</b>勉強した日</div><div><b>${S.chars.filter(c=>c.wanted).length}</b>欲しい</div></div>
  <h2>プラン</h2>
  ${st.subscribed?`<div class="note">月額プランに加入中です。</div>${api.portal?'<button class="btn sub" id="pt">プランの確認・解約</button><p class="small">解約すると、次の更新日の前日まで使えて、それ以降の料金はかかりません。カードの変更や領収書の確認もここからできます。</p>':''}`:`<div class="set"><span>スマホ版<br><span class="small">月額800円（税込）</span></span><button class="btn sub" style="width:auto" id="p1">選ぶ</button></div>
  <div class="set"><span>勉強モード<br><span class="small">月額1,000円（税込）</span></span><button class="btn sub" style="width:auto" id="p2">選ぶ</button></div>`}
  <div id="pl"></div>
  <div id="acct"></div>
  ${g!=='adult'?`<h2>保護者の方の設定</h2>
  <div class="set"><span>深夜（23時〜6時）は使えないようにする</span><button class="switch" role="switch" aria-checked="${!!st.night_block}" id="nt" aria-label="深夜の制限" ${api.demoLimits?'':'disabled'}></button></div>
  <div class="set"><label for="lm">1日に使える時間</label><select id="lm" ${api.demoLimits?'':'disabled'} style="width:auto;border:1.5px solid var(--line);border-radius:12px;min-height:44px;background:var(--card)">${[['','制限なし'],[30,'30分'],[60,'1時間'],[120,'2時間']].map(([v,tx])=>`<option value="${v}" ${String(st.daily_limit_minutes??'')===String(v)?'selected':''}>${tx}</option>`).join('')}</select></div>
  <p class="small">${api.demoLimits?'試作なのでここで変えられます。':''}本番では、この設定は保護者の方の画面からだけ変えられます。</p>
  ${st.age>=16?`<div class="set"><span>危険なときに保護者へ知らせる仕組みに同意する</span><button class="switch" role="switch" aria-checked="${!!st.emergency_ack}" id="ak" aria-label="緊急通知への同意"></button></div>`:''}`:''}
  <h2>困ったときは</h2>${helpCard(3,false)}
  <p></p><button class="btn sub" id="reset">${api.mode==='sample'?'最初からやり直す（試作）':'ログアウト'}</button>`;
  const PL={phone:['スマホ版',800],study:['勉強モード',1000]};
  const pick=plan=>busy(async()=>{ const r=await api.canSubscribe();
    if(!r.ok){ $('#pl').innerHTML=`<div class="note">${esc(r.reason)}</div>`; return; }
    const [nm,yen]=PL[plan], d=new Date();
    // 最終確認画面（特定商取引法：申し込みの前に、金額・支払時期・期間・解約の方法を示す）
    $('#pl').innerHTML=`<div class="note"><b>お申し込み内容の確認</b><br>
      プラン：${nm}<br>料金：月額${yen.toLocaleString()}円（税込）<br>
      お支払い：今日（${d.getMonth()+1}月${d.getDate()}日）に1か月分。以後、毎月同じ日に自動で更新されます<br>
      解約：いつでもできます。解約すると次の更新日から料金はかかりません（日割りの返金はありません）<br>
      ${api.checkout?'<span class="small">いまはテスト用です。実際の料金はかかりません。</span>':''}</div>
      <button class="btn" id="buy">${api.checkout?'同意して支払い画面へ進む':'（試作）支払いはつないでいません'}</button>`;
    $('#buy').onclick=()=>busy(async()=>{ if(!api.checkout) return toast('試作のサンプルでは支払いに進めません'); $('#buy').disabled=true; $('#buy').textContent='支払い画面を開いています…';
      try{ location.href=await api.checkout(plan); }catch(e){ $('#buy').disabled=false; $('#buy').textContent='同意して支払い画面へ進む'; throw e; } }); });
  const p1=$('#p1'), p2=$('#p2'); if(p1) p1.onclick=()=>pick('phone'); if(p2) p2.onclick=()=>pick('study');
  acct();
  const pt=$('#pt'); if(pt) pt.onclick=()=>busy(async()=>{ pt.disabled=true; pt.textContent='開いています…';
    try{ location.href=await api.portal(); }catch(e){ pt.disabled=false; pt.textContent='プランの確認・解約'; throw e; } });
  const nt=$('#nt'), lm=$('#lm'), ak=$('#ak');
  if(nt && api.demoLimits) nt.onclick=()=>busy(async()=>{ await api.demoLimits(!st.night_block, st.daily_limit_minutes); await refresh(); me(); });
  if(lm && api.demoLimits) lm.onchange=e=>busy(async()=>{ await api.demoLimits(st.night_block, e.target.value?+e.target.value:null); await refresh(); });
  if(ak) ak.onclick=()=>busy(async()=>{ if(api.mode==='live' && st.emergency_ack) return toast('同意の取り消しは、運営へのお問い合わせで受け付けます');
    await api.ack(!st.emergency_ack); await refresh(); me(); });
  let warned=false;
  $('#reset').onclick=()=>busy(async()=>{
    if(api.account && !warned){ const a=await api.account(); if(a && a.anon){ warned=true;
      $('#reset').insertAdjacentHTML('beforebegin','<div class="note">引き継ぎの設定をしていないので、ログアウトするとこのアカウント（月額プランを含む）に戻れなくなります。それでもよければ、もう一度押してください。</div>'); return; } }
    clearInterval(tick); await api.reset();
    Object.assign(S,{st:null,ch:null,chars:[],msgs:{},talkStart:null,talkSecs:0,study:{left:1500,run:false,started:null,done:false}});
    $('#who').textContent='未登録'; signup(); });
}

async function go(t){
  if(S.tab==='chat' && t!=='chat') await flushTalk();
  await busy(refresh);
  if(!S.st) return signup();
  if(S.st.age_group==='child' && !S.st.guardian_consent) return after();
  S.tab=t; $('#tabs').hidden=false;
  document.querySelectorAll('#tabs button').forEach(b=>b.setAttribute('aria-current', b.dataset.t===t));
  if(S.st.blocked_reason && t!=='me') { blocked(); return; }
  ({home,chat,study,me})[t](); V.scrollTop=0; window.scrollTo(0,0);
}
document.querySelectorAll('#tabs button').forEach(b=>b.onclick=()=>go(b.dataset.t));
addEventListener('pagehide', ()=>{ flushTalk(); });
(async()=>{
  const q=new URLSearchParams(location.search); const back=q.get('paid')?'paid':q.get('canceled')?'canceled':q.get('portal')?'portal':q.get('linked')?'linked':q.get('recovery')?'recovery':null;
  if(back && api.ready) await api.ready();   // メールのリンクで戻ってきたとき、アドレスの中のログイン情報を読み終えてから消す
  if(back) history.replaceState(null,'',location.pathname);
  if(back==='recovery'){ await new Promise(r=>setTimeout(r,500)); return recovery(); }
  await busy(refresh); if(!S.st) return signup();
  await busy(loadChars);
  if(back==='canceled'){ go('me'); toast('お申し込みは取りやめました'); return; }
  if(back==='portal'){ go('me'); return; }
  if(back==='linked'){ go('me'); toast('メールアドレスの確認が済みました'); return; }
  if(back==='paid'){ go('me'); toast('お支払いを確認しています…');
    for(let i=0;i<10 && !S.st.subscribed;i++){ await new Promise(r=>setTimeout(r,2000)); await busy(refresh); }
    if(S.tab==='me') me(); toast(S.st.subscribed?'月額プランに加入しました':'確認に時間がかかっています。少したってから開き直してください'); return; }
  go('home'); })();
}
