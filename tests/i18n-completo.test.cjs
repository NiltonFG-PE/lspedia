const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../js/i18n-completo.js'), 'utf8');

test('updated creator and classroom translate and restore Spanish', () => {
  let lang = 'en';
  const window = { LSPediaIdioma: { obtener: () => lang } };
  const document = { readyState: 'loading', addEventListener() {} };
  const instrumented = source.replace('window.LSPediaI18nCompleto = { aplicar: apply };',
    'window.LSPediaI18nCompleto = { aplicar: apply, translateTextNode, translateAttributes };');
  vm.runInNewContext(instrumented, { window, document, Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 } });
  const api = window.LSPediaI18nCompleto;
  const cases = [
    ['Creador audiovisual y vibecoder','Audiovisual creator and vibe coder'],
    ['Creador audiovisual y web no-code','Audiovisual and no-code web creator'],
    ['Aula virtual','Virtual classroom'],
    ['Accede a tus cursos y aprende a tu ritmo','Access your courses and learn at your own pace']
  ];
  for(const [es,en] of cases) {
    lang='en';
    const node = {nodeType:3,nodeValue:es,parentElement:{closest(){return null;}}};
    api.translateTextNode(node);
    assert.equal(node.nodeValue,en);
    api.translateTextNode(node);
    assert.equal(node.nodeValue,en);
    lang='es';
    api.translateTextNode(node);
    assert.equal(node.nodeValue,es);
  }
  const attrs = new Map([['title',cases[0][0]],['aria-label','Intérprete y traductor de LSP, Creador audiovisual y vibecoder']]);
  const el={nodeType:1,hasAttribute(k){return attrs.has(k)},getAttribute(k){return attrs.get(k)},setAttribute(k,v){attrs.set(k,v)}};
  lang='en'; api.translateAttributes(el);
  assert.equal(attrs.get('title'),cases[0][1]);
  assert.equal(attrs.get('aria-label'),'LSP interpreter and translator, audiovisual creator and vibe coder');
  lang='es'; api.translateAttributes(el);
  assert.equal(attrs.get('title'),cases[0][0]);
});
