// Public sample stub for bulk-download protection on media routes.
// Implement your own rate-limiting / signed-cookie policy here before deploying.
export const LIMITS={cookie:{minute:0,ten:0},shared:{minute:0,ten:0}};
export const counts=request=>request?.method==='GET';
export async function makeCookie(){return ''}
export async function readCookie(){return null}
export async function fileGuard(){return null}
