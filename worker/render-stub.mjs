// The Worker does not draw problem images (LINE_RENDER_IMAGES is off and MathJax/sharp do not fit); only the id helper is used.
export const renderId=(sourceId,pid)=>`r_${sourceId}_${String(pid).replace(/[^\w-]/g,'')}`;
export function problemPage(){return null}
export async function renderProblem(){throw Error('render_unavailable')}
