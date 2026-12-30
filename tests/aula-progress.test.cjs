const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../miembros/aula-v5.js'),'utf8');

function harness(){
 const nodes=new Map();
 class Node {
  constructor(tag='div'){this.tag=tag;this.children=[];this.attrs={};this.dataset={};this.style={};this.className='';this.hidden=false;this.disabled=false;this.scrollTop=0;this.clientHeight=0;this._text='';this.classList={toggle:(k,on)=>{const set=new Set(this.className.split(' ').filter(Boolean));if(on??!set.has(k))set.add(k);else set.delete(k);this.className=[...set].join(' ')}}}
  set textContent(v){this._text=String(v??'');this.children=[]}
  get textContent(){return this._text+this.children.map(x=>x.textContent).join('')}
  append(...n){this.children.push(...n)}
  replaceChildren(...n){this._text='';this.children=n}
  setAttribute(k,v){this.attrs[k]=String(v)}
  getAttribute(k){return this.attrs[k]??null}
  addEventListener(){}
  querySelectorAll(){return []}
  querySelector(){return null}
  closest(){return get('sidebar')}
  focus(){}
  getBoundingClientRect(){return {bottom:0,top:0}}
  scrollIntoView(){}
  get lastChild(){return this.children.at(-1)}
 }
 function get(id){if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id)}
 get('repeatLesson').append(new Node('span'),new Node('text'));
 const document={getElementById:get,createElement:tag=>new Node(tag),activeElement:null};
 const requests=[];let fail=false;const saved=new Map();
 const mockApi={progress:async(id,completed)=>{requests.push({id,completed});if(fail)throw Error('No se pudo guardar');return {lesson_id:id,completed}},load:async()=>fixture};
 const window={LspCourseAPI:mockApi,LspPlayer:{},addEventListener(){},innerHeight:1000};
 const injected=source.replace(/init\(\);\s*\}\)\(\);\s*$/,'window.testAPI={progress,summarizeProgress,nextStudyTarget,saveProgress,renderCurriculum,remainingText,done,setContentsExpanded,selectedAvatar,renderAvatar,set(v,c,m,l){data=v;course=c;module=m;lesson=l;view="lesson";openModules=new Set(v.modules.map(m=>m.id));}};})();');
 vm.runInNewContext(injected,{window,document,localStorage:{getItem(k){return saved.get(k)||null},setItem(k,v){saved.set(k,v)}},matchMedia:()=>({matches:true}),requestAnimationFrame:f=>f(),setTimeout:()=>0,clearTimeout(){},URL,Intl});
 const c={id:'c',title:'Curso',published:true},m={id:'m',course_id:'c',title:'Módulo 1',position:1,published:true},n={id:'n',course_id:'c',title:'Módulo 2',position:2,published:true};
 const a={id:'a',module_id:'m',title:'Primera',position:1,published:true,main_url:'https://example.test/a'},b={id:'b',module_id:'m',title:'Segunda',position:2,published:true,main_url:'https://example.test/b'},p={id:'p',module_id:'n',title:'En preparación',position:1,published:true};
 const draft={id:'d',module_id:'n',title:'Borrador',position:2,published:false,main_url:'https://example.test/d'};
 const fixture={user:'s',admin:false,courses:[c],modules:[m,n],lessons:[a,b,p,draft],resources:[],progress:[],enrollments:[]};
 const api=window.testAPI;api.set(fixture,c,m,a);
 return {get,api,saved,fixture,c,m,n,a,b,p,draft,requests,fail:()=>fail=true};
}

test('progress counts only published lessons and recommends the next playable one',()=>{
 const x=harness(),{api,fixture}=x;
 assert.equal(api.progress('c').total,3);
 assert.equal(api.progress('c').remaining,3);
 assert.equal(api.progress('c').waiting,1);
 assert.equal(api.nextStudyTarget('c','a').id,'b');
 fixture.progress.push({lesson_id:'b',completed:true});
 assert.equal(api.nextStudyTarget('c','a').id,'p');
 assert.equal(api.nextStudyTarget('c','p').id,'a');
 api.renderCurriculum();
 assert.equal(x.get('progressNum').textContent,'33%');
 assert.equal(x.get('progressRemaining').textContent,'Faltan 2 lecciones');
 assert.equal(x.get('progressTrack').attrs['aria-valuenow'],'33');
 assert.ok(x.get('moduleList').textContent.includes('1 de 2 completadas'));
 assert.ok(x.get('nextStudyCard').textContent.includes('En preparación'));
});
test('completion and undo persist, update counters and only celebrate after success',async()=>{
 const x=harness(),{api,fixture}=x;
 api.renderCurriculum();
 await api.saveProgress(true);
 assert.deepEqual(x.requests,[{id:'a',completed:true}]);
 assert.equal(api.done('a'),true);
 assert.equal(x.get('progressNum').textContent,'33%');
 assert.equal(x.get('undoComplete').hidden,false);
 assert.ok(x.get('celebration').textContent.includes('¡Lección completada!'));
 assert.ok(x.get('nextStudyCard').textContent.includes('Segunda'));
 await x.get('undoComplete').onclick();
 assert.deepEqual(x.requests,[{id:'a',completed:true},{id:'a',completed:false}]);
 assert.equal(api.done('a'),false);
 assert.equal(x.get('progressNum').textContent,'0%');
 assert.equal(x.get('celebration').hidden,true);
 assert.equal(x.get('undoComplete').hidden,true);
 assert.equal(x.get('complete').disabled,false);
 x.fail();await api.saveProgress(true);
 assert.equal(api.done('a'),false);
 assert.equal(x.get('celebration').hidden,true);
});
test('module milestone, complete course and unavailable lesson guard',async()=>{
 const x=harness(),{api,fixture,c,m,n,a,b,p}=x;
 fixture.progress.push({lesson_id:'a',completed:true});
 api.set(fixture,c,m,b);
 await api.saveProgress(true);
 assert.ok(x.get('celebration').textContent.includes('¡Módulo completado!'));
 api.set(fixture,c,n,p);await api.saveProgress(true);
 assert.equal(x.requests.length,1);
 p.main_url='https://example.test/p';await api.saveProgress(true);
 assert.equal(api.progress('c').percent,100);
 assert.ok(x.get('celebration').textContent.includes('Terminaste el curso'));
 assert.equal(x.get('progressRemaining').textContent,'¡Curso completado!');
});

test('mobile syllabus toggle keeps label, icon and expanded state in sync',()=>{
 const x=harness();
 x.api.setContentsExpanded(true);
 assert.equal(x.get('courseContentsToggle').getAttribute('aria-expanded'),'true');
 assert.equal(x.get('courseContentsLabel').textContent,'Ocultar temario');
 assert.equal(x.get('courseContentsGlyph').textContent,'−');
 assert.equal(x.get('sidebar').className,'expanded');
 x.get('courseContentsToggle').onclick();
 assert.equal(x.get('courseContentsLabel').textContent,'Ver contenido del curso');
 assert.equal(x.get('courseContentsGlyph').textContent,'+');
 assert.equal(x.get('sidebar').className,'');
});
test('avatar is scoped to user and rejects invalid saved values',()=>{
 const x=harness();
 assert.equal(x.api.selectedAvatar(),'person');
 x.saved.set('lsp-profile-avatar:s','woman2');
 x.api.renderAvatar();
 assert.equal(x.get('navAvatar').dataset.avatar,'woman2');
 assert.equal(x.get('profileAvatarPreview').dataset.avatar,'woman2');
 x.saved.set('lsp-profile-avatar:s','invalid');
 assert.equal(x.api.selectedAvatar(),'person');
});
