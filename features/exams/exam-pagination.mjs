// Packs ordered exam records into LINE Flex carousels without dropping any.
// The returned nextOffset is the first record not included in this reply.
const bytes=value=>Buffer.byteLength(JSON.stringify(value),'utf8');

export function paginateExamEntries(entries,{offset=0,buildBubble,maxMessages=5,maxBubbles=12,maxEntriesPerBubble=12,maxBubbleBytes=27_000,maxCarouselBytes=46_000}={}){
  const list=Array.isArray(entries)?entries:[];
  const start=Math.max(0,Math.min(list.length,Number(offset)||0));
  if(typeof buildBubble!=='function')throw new TypeError('buildBubble is required');
  const pages=[];let current=[],index=start;
  const shell=contents=>({type:'carousel',contents});
  const finish=()=>{if(current.length){pages.push(current);current=[]}};
  while(index<list.length&&pages.length<maxMessages){
    let end=index+1,bubble=buildBubble(list.slice(index,end),index,end);
    if(bytes(bubble)>maxBubbleBytes)throw new RangeError(`exam bubble exceeds ${maxBubbleBytes} bytes at item ${index}`);
    while(end<list.length){
      if(end-index>=maxEntriesPerBubble)break;
      const next=buildBubble(list.slice(index,end+1),index,end+1);
      if(bytes(next)>maxBubbleBytes)break;
      if(current.length>=maxBubbles)break;
      if(bytes(shell([...current,next]))>maxCarouselBytes)break;
      bubble=next;end++;
    }
    if(current.length&&bytes(shell([...current,bubble]))>maxCarouselBytes){finish();if(pages.length>=maxMessages)break;continue}
    if(current.length>=maxBubbles){finish();continue}
    current.push(bubble);index=end;
    if(current.length>=maxBubbles||bytes(shell(current))>=maxCarouselBytes)finish();
  }
  finish();
  const hasMore=index<list.length;
  return {pages,offset:start,nextOffset:index,consumed:index-start,total:list.length,hasMore};
}
