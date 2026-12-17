// Cloudflare Worker では秘密が呼ばれたときに process.env に入るので、毎回読み直す（起動時に覚えない）。
export const geminiKeys=()=>String(process.env.GEMINI_API_KEYS||process.env.GEMINI_API_KEY||'').split(',').map(k=>k.trim()).filter(Boolean);
export const sarashinaKey=()=>String(process.env.SARASHINA_API_KEY||'').trim();
export const plamoKey=()=>String(process.env.PLAMO_API_KEY||'').trim();
