// Where an exam file came from, in one line (shown under every original link, in LINE and on the exam page).
export function provenance(e){
  if(!e)return '';
  if(e.relationship==='provided')return `出典：提供された過去問フォルダ「${e.folder||''}」（元の出所は不明）。`;
  if(e.relationship==='provided_note'){
    if(e.restricted)return '';
    const label=e.recordKind==='exam_scope_note'?'ユーザー提供の出題範囲メモ（問題原本ではありません）':'ユーザー提供の出題情報（配付原本ではありません）';
    return `出典：${label}。${e.attributionNote||''}`;
  }
  if(e.relationship==='web_teacher_page'){let host='';try{host=new URL(e.page||e.url).hostname}catch{}return `出典：${e.teacher||''}先生の公開ページ（${host}）。今年度の担当とは違う場合がある。`}
  const page=e.archiveCourseName?`「${e.archiveCourseName}」`:'';
  const why=e.relationship==='archive_renamed'?'旧科目名（推定）として紐付け。':e.relationship==='archive_qualifier_variant'?(e.confidence==='low'?'文系／理系の別科目の可能性あり。':'表記違いの同じ科目名として紐付け。'):e.relationship==='archive_numeral_variant'?'数字の表記違いとして紐付け。':e.relationship==='archive_exercise_variant'?'「及び演習」の有無だけ違う同じ科目として紐付け。':e.relationship==='historical_title_variant'?'学科の接尾辞を除いた同名科目として紐付け。':e.relationship==='archive_same_title'?'同じ科目名として紐付け。'
    :e.relationship==='archive_manual_same'?'表記違いの同じ科目として紐付け（手作業で確認）。'
    :e.relationship==='archive_manual_renamed'?'旧科目名として紐付け（手作業で確認）。'
    :e.relationship==='archive_manual_predecessor'?'旧課程の講義。今年度の講義の前身と判断した参考資料（手作業、確度は高くない）。':'';
  return `出典：${e.sourceLabel||'過去問アーカイブ'}${page}。${why}`;
}
