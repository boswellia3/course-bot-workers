// Public sample stub for optional request attribution / access logging.
// Implement your own privacy-compliant access metrics here if needed.
export const OUR_HOSTS=new Set(['bot.example.com']);
export async function ensureSchema(){}
export async function ensurePerson(){return null}
export function tagLinks(messages){return messages}
export function accessKind(){return null}
export async function identify(){return {person:null,setCode:null,alt:null}}
export function withPersonCookie(res){return res}
export async function recordAccess(){}
