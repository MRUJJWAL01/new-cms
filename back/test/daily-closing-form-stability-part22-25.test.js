import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';
const root=path.resolve(process.cwd(),'../../../frontend/frontend/src');
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('daily closing uses historical stock movement endpoint and derived columns',()=>{const s=read('pages/DailyClosingPage.jsx');assert.match(s,/ingredients\/stock-history/);assert.match(s,/Opening/);assert.match(s,/Received/);assert.match(s,/Consumed/);assert.match(s,/Adjustment/);assert.match(s,/Closing = Opening \+ Received/)});
test('shared modal does not rerun focus setup when inline onClose identity changes',()=>{const s=read('components/UI.jsx');assert.match(s,/onCloseRef/);assert.match(s,/\},\[\]\);return/);assert.doesNotMatch(s,/\},\[onClose\]\)/)});
test('dynamic purchase and recipe rows use stable client keys rather than array indexes',()=>{const p=read('pages/CreatePurchasePage.jsx'),r=read('pages/RecipesPage.jsx');assert.match(p,/clientKey/);assert.match(p,/key=\{x\.clientKey\}/);assert.doesNotMatch(p,/key=\{i\} className="panel"/);assert.match(r,/clientKey/);assert.match(r,/key=\{x\.clientKey\}/)});
