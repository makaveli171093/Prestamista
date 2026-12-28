const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
test('Crear y editar perfil sobre datos anteriores con identificación opcional en reportes',()=>{
  const ctx=vm.createContext({document:{getElementById:()=>({dataset:{}})},state:{clients:[{id:'c'}],loans:[{id:'l'}]},save(){},esc:s=>s.replaceAll('<','&lt;')});
  vm.runInContext(fs.readFileSync(__dirname+'/../app/src/main/assets/profile.js','utf8'),ctx);
  assert.equal(ctx.reportOwner(),'');
  const values={name:'  María López  ',business:'Mi negocio',phone:'77777777',tone:'Café'};
  assert.throws(()=>ctx.storeOwner({...values,name:'  '}));
  ctx.storeOwner(values);
  assert.equal(ctx.initials(ctx.state.profile.name),'ML');
  assert.equal(ctx.reportOwner(),'');
  ctx.storeOwner({...values,business:'<Nuevo>',showOnReport:'on'});
  assert.match(ctx.reportOwner(),/María López/);
  assert.match(ctx.reportOwner(),/&lt;Nuevo/);
  assert.ok(!ctx.reportOwner().includes(values.phone));
  assert.equal(ctx.state.loans[0].id,'l');
  assert.equal(ctx.state.clients[0].id,'c');
});
function onboarding(profile, pin, completed=false) {
  const view={innerHTML:''};
  const classes=new Set();
  const form={elements:{name:{},business:{},phone:{}}};
  const document={body:{classList:{add:x=>classes.add(x),remove:x=>classes.delete(x)}},
    getElementById:k=>k==='ownerForm'?form:{dataset:{}}};
  const ctx=vm.createContext({view,document,state:{profile},esc:String,field:()=>'',button:text=>text,
    Android:{initialSetupDone:()=>completed,hasAccessPin:()=>pin,finishInitialSetup(){completed=true;return true}},
    agenda(){view.innerHTML='Agenda'}});
  vm.runInContext(fs.readFileSync(__dirname+'/../app/src/main/assets/profile.js','utf8'),ctx);
  return {ctx,view,classes};
}
test('Primera apertura ofrece perfil y PIN y se puede posponer cada paso',()=>{
  const {ctx,view,classes}=onboarding(null,false);
  assert.match(view.innerHTML,/Configura tu perfil/);
  ctx.initialPinStep();assert.match(view.innerHTML,/Crear PIN/);
  ctx.finishSetup();assert.equal(view.innerHTML,'Agenda');assert.equal(classes.size,0);
  ctx.beginInitialSetup();assert.equal(view.innerHTML,'Agenda');
});
test('En una actualización ofrece solo la configuración que falta',()=>{
  const person={name:'Ana'};
  const onlyPin=onboarding(person,false);
  assert.match(onlyPin.view.innerHTML,/Crear PIN/);onlyPin.ctx.pinSetupSaved();assert.equal(onlyPin.view.innerHTML,'Agenda');
  const onlyProfile=onboarding(null,true);assert.match(onlyProfile.view.innerHTML,/Configura tu perfil/);
  onlyProfile.ctx.initialPinStep();assert.equal(onlyProfile.view.innerHTML,'Agenda');
  assert.equal(onboarding(person,true).view.innerHTML,'Agenda');
  assert.equal(onboarding(null,false,true).classes.size,0);
});
