// LIFF_ID comes from LINE Developers (LINE Login channel -> LIFF -> endpoint https://bot.example.com/bot/c/search).
// When empty, links fall back to the standard web search page. Set LINE_LIFF_ID in environment variables.
export const LIFF_ID=process.env.LINE_LIFF_ID||'';
const PAGE=(process.env.LINE_PAGE_BASE||'https://bot.example.com/bot/c/')+'search';
// Where LINE links to the interactive search page point.
export const searchUrl=()=>LIFF_ID?`https://liff.line.me/${LIFF_ID}`:PAGE;
