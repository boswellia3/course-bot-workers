// Which problem of a solved paper a message means, whatever numbering the paper uses.
// Papers number their problems as 1, 問2, 問題3, 第1問, 設問1, (ii), II, A1, 問題一 …; people type 問2, 2問目, 第二問, 大問2, (2), ii, 2番, 最後の問題 ….
// Both sides are reduced to one key: an Arabic number, or the literal code (A1, B2) when the paper uses letters.
const KANJI={〇:0,零:0,一:1,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};
const ROMAN={i:1,ii:2,iii:3,iv:4,v:5,vi:6,vii:7,viii:8,ix:9,x:10,xi:11,xii:12};
const CIRCLED='①②③④⑤⑥⑦⑧⑨⑩⑪⑫';
export function kanjiNumber(s){
  s=String(s);if(!/^[〇零一二三四五六七八九十]+$/.test(s))return null;
  if(s==='十')return 10;const m=s.match(/^([一二三四五六七八九])?十([一二三四五六七八九])?$/);
  if(m)return (m[1]?KANJI[m[1]]:1)*10+(m[2]?KANJI[m[2]]:0);
  return s.length===1?KANJI[s]:null;
}
// The key of a number-like token: "2", "２", "二", "ii", "II", "(ii)", "②" → "2"; "A1" → "A1".
export function numberKey(tok){
  let s=String(tok??'').normalize('NFKC').trim().replace(/^[(（\[［]\s*|\s*[)）\]］]$/g,'').trim();
  if(!s)return null;
  const ci=CIRCLED.indexOf(String(tok).trim());if(ci>=0)return String(ci+1);
  if(/^\d{1,2}$/.test(s))return String(Number(s));
  const k=kanjiNumber(s);if(k!=null)return String(k);
  if(ROMAN[s.toLowerCase()]!=null&&/^[ivx]+$/i.test(s))return String(ROMAN[s.toLowerCase()]);
  if(/^[A-Za-z]\d{1,2}$/.test(s))return s.toUpperCase();
  if(/^[a-hA-H]$/.test(s))return s.toLowerCase();
  return null;
}
// A problem id as the paper wrote it → its key. "問題一" → "1", "第2問" → "2", "設問3" → "3", "(iv)" → "4", "B2" → "B2".
export function problemKey(id){
  const s=String(id??'').normalize('NFKC').trim();
  const m=s.match(/^(?:大問|問題|設問|問|第|Q|No\.?)?\s*([^\s問]+?)\s*(?:問|番)?$/i);
  return numberKey(m?m[1]:s)??numberKey(s)??s;
}
// How the id is shown: 「問2」「問題一」「第1問」「問(ii)」 — never 「問問題1」.
export const problemLabel=id=>{const s=String(id??'').trim();return /^(?:問|第|設問|大問|Q\d|No)/.test(s)?s:'問'+s};
export function findProblem(sol,key){
  if(key==null)return null;const ps=sol?.problems||[];
  if(key==='last')return ps[ps.length-1]||null;
  const hit=ps.find(p=>problemKey(p.id)===key||String(p.id)===key);
  if(hit)return hit;
  // A paper numbered A1, A2, B1 … still answers 「問3」 by position.
  if(/^\d+$/.test(key)&&!ps.some(p=>/^\d+$/.test(problemKey(p.id))))return ps[Number(key)-1]||null;
  return null;
}
// What a message asks of the paper on screen. Returns null when it does not point at a problem at all.
//   want: 'answer' (答えだけ), 'solution' (解説・解き方), 'statement' (問題文だけ), 'page' (the problem with its answer)
const NUM='(?:\\d{1,2}|[０-９]{1,2}|[〇一二三四五六七八九十]{1,3}|[ivxIVX]{1,4}|[A-Ha-h]\\d{0,2}|[①-⑫])';
const REF=new RegExp(`(?:^|[^\\w])(?:(?:大問|問題|設問|問|第|Q)\\s*[(（]?(${NUM})[)）]?\\s*(?:問|番)?|(${NUM})\\s*(?:問目|番目|番|問)|[(（](${NUM})[)）])`,'i');
export function parseProblemRef(query){
  // 「一番古いの」「いちばん新しい」 mean "most", not problem 1; 「一番」「一番目」「一番の答え」 stay a number.
  const q=String(query||'').normalize('NFKC').trim().replace(/(?:一番|いちばん)(?=[^目のはを\s\d?？])/g,'最も');
  let key=null;
  if(/(?:最後|ラスト)の(?:問題|問|大問)|^最後$|^ラスト$/.test(q))key='last';
  else if(/最初の(?:問題|問|大問)|^最初$/.test(q))key='1';
  else{const m=q.match(REF);if(m)key=numberKey(m[1]||m[2]||m[3]);
    // A bare number or numeral alone: 「2」「ii」「二」.
    else if(/^[(（]?(?:\d{1,2}|[ivx]{1,4}|[一二三四五六七八九十]{1,2})[)）]?(?:\s*(?:の)?(?:答え|こたえ|解答|解説|問題)?(?:だけ|を|は)?(?:ちょうだい|くれ|ください|見せて|教えて|送って|出して)?)?[?？]?$/i.test(q))key=numberKey(q.match(/[(（]?(\d{1,2}|[ivx]{1,4}|[一二三四五六七八九十]{1,2})/i)[1]);
    // A lettered code alone: 「A2」「B1の答え」.
    else{const l=q.match(/^([A-H]\d{1,2})(?:の(?:答え|こたえ|解答|解説|問題))?[?？]?$/i);if(l)key=numberKey(l[1])}
  }
  if(key==null)return null;
  const rest=q.replace(/(?:最後|ラスト|最初)の(?:問題|問|大問)/,'');
  const want=/解説|解き方|解法|途中|過程|詳しく|くわしく|なんで|なぜ|どうやって/.test(q)?'solution':/答え|こたえ|解答|正解|答|結果/.test(q)?'answer':/問題文|問題だけ|問題を|の問題$|文面|設問だけ/.test(rest)?'statement':'page';
  return {key,want};
}
