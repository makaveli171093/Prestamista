const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
function preview(rows=[],history=[]){
 const elements=new Map();
 const document={getElementById(id){if(!elements.has(id))elements.set(id,{value:'',innerHTML:''});return elements.get(id)}};
 const data={clients:[{id:'C',name:'María',phone:'+591 7123-4567',ci:'123 LP'}],loans:[{id:'L',label:'Contrato',client:'C',rows,history}]};
 class FixedDate extends Date{constructor(...args){super(...(args.length?args:['2026-12-29T02:00:00Z']))}}
 const ctx=vm.createContext({Date:FixedDate,document,Android:{read:()=>JSON.stringify(data)}});
 vm.runInContext(fs.readFileSync(__dirname+'/../app/src/main/assets/app.js','utf8'),ctx);
 return {ctx,document,html:()=>document.getElementById('view').innerHTML};
}
test('Buscar por nombre, celular y carnet mientras se escribe',()=>{
 const {ctx,document}=preview();ctx.clients();
 const input=document.getElementById('findClient'),results=document.getElementById('clientResults');
 for(const query of ['maria','71234567','123lp','']){input.value=query;input.oninput();assert.match(results.innerHTML,/María/)}
 input.value='otro';input.oninput();assert.doesNotMatch(results.innerHTML,/María/);
});
test('Agenda semanal entre años usa mañana y el séptimo día de Bolivia',()=>{
 const dates=['2026-12-27','2026-12-28','2026-12-29','2027-01-04','2027-01-05'];
 const {ctx,html}=preview(dates.map(date=>({date,capital:100,interest:20})).concat({date:'2026-12-31',capital:0,interest:0}));
 ctx.agenda(true);assert.match(html(),/Por cobrar · Bs 2.40/);
 for(const date of dates.slice(2,4))assert.ok(html().includes(ctx.readableDates(date)));
 for(const date of [dates[0],dates[1],dates[4],'2026-12-31'])assert.ok(!html().includes(ctx.readableDates(date)));
 ctx.agenda();assert.ok(html().includes(ctx.readableDates(dates[0]))&&html().includes(ctx.readableDates(dates[1])));
});
test('Solo aparecen entregas y cobros vigentes pendientes de foto',()=>{
 const events=['Entrega','Cobro','Liquidación','Cobro','Cambio de acuerdo','Anulación'].map((kind,i)=>({kind,id:'e'+i,time:'2026-12-01T13:00:00Z',amount:100}));
 events[1].photo='foto.jpg';events[5].movement='e3';
 const {ctx,html}=preview([],events);ctx.missingReceipts();
 assert.equal((html().match(/Adjuntar comprobante/g)||[]).length,2);
 assert.ok(html().includes("Android.attach('L','e0')")&&html().includes("Android.attach('L','e2')"));
});

test('Fecha escrita y hora boliviana al cruzar medianoche UTC',()=>{
 const {ctx}=preview();
 assert.equal(ctx.readableDates('2027-01-02'),'2 de enero 2027');
 assert.equal(ctx.readableDates('Préstamo · 2026-12-04'),'Préstamo · 4 de diciembre 2026');
 assert.equal(ctx.movementDate('2026-12-05T02:15:00Z',true),'4 de diciembre 2026 · 22:15');
});
test('La lupa abre el campo y al cerrarlo restablece la lista',()=>{
 const {ctx,document,html}=preview();ctx.clients();
 assert.match(html(),/id="clientSearch" hidden/);
 const panel=document.getElementById('clientSearch'),toggle=document.getElementById('toggleFind'),input=document.getElementById('findClient');
 panel.hidden=true;
 toggle.setAttribute=(key,value)=>{toggle[key]=value};
 toggle.focus=()=>{toggle.focused=true};input.focus=()=>{input.focused=true};
 toggle.onclick();assert.equal(panel.hidden,false);assert.equal(input.focused,true);
 input.value='zzz';input.oninput();toggle.onclick();
 assert.equal(panel.hidden,true);assert.equal(toggle['aria-expanded'],'false');assert.equal(input.value,'');
 assert.match(document.getElementById('clientResults').innerHTML,/María/);
});
