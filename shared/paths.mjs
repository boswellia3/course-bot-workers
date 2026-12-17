// Worker の束（worker/build.mjs）では、どのファイルの import.meta.url も同じ file:///bundle/worker/index.mjs になる。
// そのため深いフォルダのファイルが自分で '../../data/…' を組むと Worker の中でずれる。データ・画面の素材・プロンプトは必ずここで引く。
export const REPO=new URL('../',import.meta.url);
export const dataUrl=rel=>new URL('data/'+rel,REPO);
export const assetUrl=rel=>new URL('assets/'+rel,REPO);
export const promptUrl=rel=>new URL('prompts/'+rel,REPO);
// build が作って Worker にだけ入れるもの（例：built/hosted-media.json）。リポジトリには無く、Worker の外では読めない＝空として扱う。
export const builtUrl=rel=>new URL('built/'+rel,REPO);
