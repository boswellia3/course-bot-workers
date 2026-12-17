// Public sample stub: add your own curated discussion topics here.
export const TOPICS=[
  {
    id:'sample_topic',
    label:'サンプル相談トピック',
    prompt:'サンプルの相談テーマについて考える',
    match:/^サンプル相談$/,
    thesis:['ここに基本となる論点や観点を箇条書きで配置します。'],
    counter:['ここに反対側の視点や留保事項を配置します。'],
    followUps:['どの点について詳しく知りたいですか？'],
  },
];

export const FRONTIER_LIMIT_NOTICE='ほかのユーザーの応答にリソースを割いているため、現在はモデルの性能を大幅に制限して返答しています。';

export function matchTopic(query){
  const q=String(query||'').normalize('NFKC').trim();
  if(!q||q.length>120)return null;
  for(const t of TOPICS)if(t.match.test(q))return t;
  return null;
}

export function topicById(id){
  return TOPICS.find(t=>t.id===id)||null;
}

export function topicReferenceText(topic){
  if(!topic)return '';
  return [
    `【テーマ】${topic.label}`,
    `【観点】\n${topic.thesis.map(x=>`- ${x}`).join('\n')}`,
    `【留保】\n${topic.counter.map(x=>`- ${x}`).join('\n')}`,
    `【深掘り例】${topic.followUps.join(' / ')}`,
  ].join('\n\n');
}
