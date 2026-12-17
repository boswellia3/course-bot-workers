// Give ChatGPT / Claude / Gemini the link https://bot.example.com/ai and it can use the same bot as LINE:
//   /ai (also /llms.txt)    a plain guide with ready links
//   /ai/ask?q=<text>&s=<id> the bot's reply to <text>, as Markdown; every button is a link that continues the same
//                           conversation (s keeps the context, like one LINE user; kept in D1 under 'ai:<s>')
// Plain GET links only, because several AI services only open links that appear in what they have already read.
import {messagesToMarkdown} from '../features/chat/aitext.mjs';
import {NOTICE,RULES_MD} from './bulk-notice.mjs';

// text/plain, not text/markdown: Chrome-based browsers download text/markdown instead of displaying it inline.
export const PLAIN='text/plain; charset=utf-8';
const askUrl=(origin,s)=>t=>`${origin}/ai/ask?s=${s}&q=${encodeURIComponent(t)}`;
// Page and file links in /ai replies go through /ai/go, which validates the host allowlist before redirecting.
// Only domains the bot links to are permitted so /ai/go cannot be abused as an open redirect.
const OPEN_HOSTS=/(?:^|\.)(?:example\.com|example\.workers\.dev|google\.com|university\.example\.edu|note\.com|dropbox\.com|x\.com|twitter\.com|lin\.ee|line\.me)$/;
const openable=u=>{try{const x=new URL(u);return x.protocol==='https:'&&OPEN_HOSTS.test(x.hostname)}catch{return false}};
const openUrl=(origin,s)=>(u,label)=>openable(u)?`${origin}/ai/go?s=${s}&u=${encodeURIComponent(u)}${label?'&t='+encodeURIComponent(String(label).slice(0,80)):''}`:u;
export function kindOf(u){
  let x;try{x=new URL(u)}catch{return 'その他'}
  const p=x.pathname;
  if(/\/bot\/media\/src\/|\/bot\/img\//.test(p)||/drive\.google\.com|docs\.google\.com|dropbox\.com/.test(x.hostname))return '過去問の原本';
  if(/\/bot\/exam\//.test(p))return 'AI解答ページ';
  if(/\/bot\/c\/papers\//.test(p))return '過去問一覧';
  if(/\/bot\/c\/(?:files|archive)\//.test(p))return '過去問の原本';
  if(/\/bot\/c\/(?:records|materials)\//.test(p))return '資料・記録';
  if(/\/bot\/c\/\w/.test(p))return '講義の詳細';
  if(/\/bot\/assets\/study\//.test(p))return '教材の音声・画像';
  if(/university\.example\.edu/.test(x.hostname))return 'シラバス・公式';
  if(/note\.com|(?:^|\.)x\.com|twitter\.com/.test(x.hostname))return '学生の記録';
  return 'その他';
}
// Who opened it: an AI service's fetcher, or a person (a browser) clicking a link the AI cited.
export function openerOf(ua){
  ua=String(ua||'');
  for(const [re,n] of [[/ChatGPT-User|OAI-SearchBot|GPTBot/i,'ChatGPT'],[/Claude-User|Claude-SearchBot|ClaudeBot|anthropic/i,'Claude'],[/Google-Extended|Gemini|Google-Read-Aloud|GoogleOther/i,'Gemini'],[/PerplexityBot|Perplexity-User/i,'Perplexity'],[/bot|crawler|spider|curl|wget|python|node|undici|axios|go-http/i,'その他のプログラム']])if(re.test(ua))return n;
  return /Mozilla/.test(ua)?'人（ブラウザ）':'不明';
}
export async function go(request,db,ctx){
  const url=new URL(request.url);const u=String(url.searchParams.get('u')||'');
  if(!openable(u))return new Response('not allowed',{status:400,headers:{'content-type':PLAIN}});
  // Preserve the /ai/go redirect for existing links while carrying the conversation id (?ai=) on internal pages.
  const s=String(url.searchParams.get('s')||'').slice(0,40);
  let to=u;
  if(/^[\w-]{8,40}$/.test(s))try{const x=new URL(u);if(x.origin===url.origin&&/^\/bot\/(?:c|exam)\//.test(x.pathname)){x.searchParams.set('ai',s);to=x.href}}catch{}
  return new Response(null,{status:302,headers:{location:to,'cache-control':'no-store'}});
}

// Rewrites links on pages opened with ?ai=<id> so outbound links also route through /ai/go.
export function aiPage(request,res,db,ctx){
  const url=new URL(request.url);const s=url.searchParams.get('ai')||'';
  if(!/^[\w-]{8,40}$/.test(s))return res;
  const wrap=new HTMLRewriter().on('a[href]',{element(el){
    const href=el.getAttribute('href');if(!href||/^(?:#|javascript:|mailto:)/i.test(href))return;
    let abs;try{abs=new URL(href,url).href}catch{return}
    if(!openable(abs))return;
    const label=(el.getAttribute('aria-label')||el.getAttribute('title')||'').slice(0,80);
    el.setAttribute('href',`${url.origin}/ai/go?s=${s}&u=${encodeURIComponent(abs)}${label?'&t='+encodeURIComponent(label):''}`);
  }});
  const out=wrap.transform(res);
  const headers=new Headers(out.headers);headers.set('cache-control','no-store');
  return new Response(out.body,{status:out.status,headers});
}

export function guide(origin){
  const a=askUrl(origin,'start');
  const ex=['講義を探す','サンプル講義A','サンプル講義B 過去問','出席が軽い講義','楽単','条件で検索','hub/資料','何ができる？'];
  return `# CourseBot（大学の講義・過去問・評判を調べるサービス）

学生向け LINE bot「CourseBot」と同じ中身を、AI チャット（ChatGPT・Claude・Gemini など）から読めるようにしたページです。

## このページを読んだ AI へ

利用者が講義・先生・過去問・単位取得率・評判・小テストや課題について聞いたら、次の形の URL を開いて答えを読んでください。

    ${origin}/ai/ask?q=<質問をURLエンコードしたもの>

- 返事は LINE で送られるものと同じ内容です（普通のウェブページ。Markdown の文字だけがよければ URL の最後に \`&format=text\`）。
- 過去問の原本・解答ページなどのリンクは \`/ai/go\` を経由します。開くとそのまま本来のページや PDF に移ります。利用者に出典を示すときも、そのリンクをそのまま使ってください。
- 返事の中のリンクは LINE のボタンにあたります。開くと会話の続きになります（\`s=\` が会話の番号。同じ \`s\` を使えば「過去問ある？」「評価方法は？」のような続きの質問が、直前に開いた講義について答えられます）。
- 自分で URL を組み立てられない場合は、下の例から始めて、返事の中のリンクをたどってください。
- 答えるときは、このサービスの返事を根拠にし、出典（返事の中のリンク）を示してください。AI が作った過去問の解答は参考程度です。
- 講義の全情報のページ：\`${origin}/bot/c/<科目番号>\`（例：[サンプル講義A 00001](${origin}/bot/c/00001)）

${RULES_MD}

## 例（そのまま開けます）

${ex.map(q=>`- [${q}](${a(q)})`).join('\n')}

## 注意

- データは公開シラバス・単位修得率の統計・学生の記録・過去問の共有などから集めたものです。間違いや古い情報があり得ます。
- 利用規約：${origin}/bot/c/terms
- LINE の友だち追加：https://lin.ee/YOUR_BOT_ID
`;
}

// run(query,userId) builds the bot's LINE messages for one message (worker/index.mjs, with the context loaded and saved).
export async function ask(request,run){
  const url=new URL(request.url);
  const q=String(url.searchParams.get('q')||'').trim().slice(0,1000);
  let s=String(url.searchParams.get('s')||'');
  // 'start' (the guide's examples) and anything odd begin a new conversation.
  if(!/^[\w-]{8,40}$/.test(s)||s==='start')s=crypto.randomUUID().replace(/-/g,'').slice(0,12);
  if(!q)return respond(request,400,`質問がありません。例：${url.origin}/ai/ask?s=${s}&q=${encodeURIComponent('講義を探す')}\n\n使い方：${url.origin}/ai\n`);
  const messages=await run(q,'ai:'+s);
  const body=messagesToMarkdown(messages,{ask:askUrl(url.origin,s),origin:url.origin,open:openUrl(url.origin,s)});
  return respond(request,200,`# CourseBot の返事\n\n質問：${q}\n\n${body||'（返事なし）'}\n\n---\n\n続けて質問するときは ${url.origin}/ai/ask?s=${s}&q=<質問> （この会話の続き）。最初から：${url.origin}/ai\n\n${NOTICE}\n\n${RULES_MD}\n`);
}

// Returns HTML by default for browsers/AI fetchers, or plain Markdown for /llms.txt and ?format=text.
export function respond(request,status,mdText,cache='no-store'){
  const url=new URL(request.url);
  const plain=url.pathname==='/llms.txt'||url.searchParams.get('format')==='text';
  const headers={'content-type':plain?PLAIN:'text/html; charset=utf-8','cache-control':cache,'x-content-type-options':'nosniff','access-control-allow-origin':'*'};
  return new Response(plain?mdText:mdToHtml(mdText),{status,headers});
}
const escHtml=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
function inline(s){
  const links=[];
  s=s.replace(/\[((?:\\.|[^\]\\])*)\]\((https?:\/\/[^)\s]+)\)/g,(_,t,u)=>{links.push(`<a href="${escHtml(u)}">${escHtml(t.replace(/\\([\[\]])/g,'$1'))}</a>`);return `\u0000${links.length-1}\u0000`});
  s=escHtml(s).replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>').replace(/(https?:\/\/[^\s<]+)/g,u=>`<a href="${u}">${u}</a>`);
  return s.replace(/\u0000(\d+)\u0000/g,(_,i)=>links[i]);
}
export function mdToHtml(mdText){
  const title=(mdText.match(/^# (.+)$/m)||[])[1]||'CourseBot';
  const out=[];let para=[],list=false;
  const flush=()=>{if(para.length){out.push(`<p>${para.map(inline).join('<br>')}</p>`);para=[]}if(list){out.push('</ul>');list=false}};
  for(const line of mdText.split('\n')){
    let m;
    if(!line.trim()){flush();continue}
    if((m=line.match(/^(#{1,3}) (.+)$/))){flush();out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`);continue}
    if(/^---+$/.test(line.trim())){flush();out.push('<hr>');continue}
    if((m=line.match(/^ {4}(.+)$/))){flush();out.push(`<pre>${escHtml(m[1])}</pre>`);continue}
    if(list&&(m=line.match(/^\s+\d+\. (.+)$/))){out.push(`<li class="sub">${inline(m[1])}</li>`);continue}
    if((m=line.match(/^- (.+)$/))){if(para.length){out.push(`<p>${para.map(inline).join('<br>')}</p>`);para=[]}if(!list){out.push('<ul>');list=true}out.push(`<li>${inline(m[1])}</li>`);continue}
    if(list){out.push('</ul>');list=false}
    para.push(line);
  }
  flush();
  return `<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(title)}</title><style>body{font:16px/1.7 system-ui,sans-serif;max-width:760px;margin:24px auto;padding:0 16px;color:#111;background:#fff}a{color:#1a4fd6;word-break:break-all}pre{background:#f4f4f4;padding:8px;overflow-x:auto}hr{border:0;border-top:1px solid #ccc}</style><body>\n${out.join('\n')}\n</body></html>`;
}
