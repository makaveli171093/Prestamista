const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {plan,money,dateAt}=require('../app/src/main/assets/ledger');
test('Capital e interés en centavos sin perder residuos',()=>{
 const rows=plan(money('100,01'),3,5,'Por todo el plazo','Mensual','2028-01-31',[]);
 assert.equal(rows.reduce((a,q)=>a+q.capital,0),10001);assert.equal(rows.reduce((a,q)=>a+q.interest,0),500);assert.equal(rows[1].date,'2028-02-29');assert.equal(rows[2].date,'2028-03-31');
});
test('Interés mensual y devolución final del capital',()=>assert.deepEqual(plan(100000,3,5,'Solo interés','Mensual','2026-12-01',[]).map(q=>q.capital+q.interest),[5000,5000,105000]));
test('Interés sobre saldo decreciente',()=>assert.deepEqual(plan(100000,2,5,'Sobre saldo','Mensual','2026-12-01',[]).map(q=>q.interest),[5000,2500]));
test('Dos días fijos al mes y cierre de febrero',()=>assert.deepEqual([0,1,2].map(i=>dateAt('2027-02-01',i,'Quincenal',[15,31])),['2027-02-15','2027-02-28','2027-03-15']));
test('Validar centavos y fecha fija',()=>{assert.throws(()=>money('12.001'));assert.throws(()=>plan(100,2,0,'Solo interés','Fecha fija','2026-12-01',[]));});
function app(){
 let store=JSON.stringify({clients:[{id:'c',name:'Prueba'}],loans:[{id:'l',client:'c',label:'Préstamo',rows:[{date:'2027-01-01',capital:10000,interest:2000},{date:'2027-02-01',capital:10000,interest:2000}],history:[{id:'e',kind:'Entrega',time:'2026-12-01'}]}]});
 const el={};const env=vm.createContext({document:{getElementById:k=>el[k]??=( {showModal(){},close(){}})},Android:{read:()=>store,save:s=>{store=s;return true}},crypto:{randomUUID:require('node:crypto').randomUUID},confirm:()=>true,FormData:class{constructor(){return Object.entries(env.values)}}});
 for(const file of ['ledger','app'])vm.runInContext(fs.readFileSync(__dirname+'/../app/src/main/assets/'+file+'.js','utf8'),env);
 env.detail('l');return {env,submit(v){env.values=v;el.form.onsubmit({preventDefault(){}});assert.equal(el.error.textContent,'')},loan:()=>JSON.parse(store).loans[0]};
}
for(const action of ['Dejar pendiente','Reprogramar','Perdonar'])test('Cobro parcial · '+action,()=>{const a=app();a.env.pay(0);a.submit({c:'80',a:'20',extra:'0',target:'Capital',date:'2027-01-15',action});const l=a.loan();assert.equal(l.history.at(-1).amount,10000);assert.equal(l.rows[0].capital,action==='Perdonar'?0:2000);assert.equal(l.rows[0].date,action==='Reprogramar'?'2027-01-15':'2027-01-01')});
test('Excedente, comprobante posterior y anulación',()=>{const a=app();a.env.pay(0);a.submit({c:'100',a:'20',extra:'50',target:'Capital',action:'Dejar pendiente'});const l=a.loan();assert.equal(l.rows[1].capital,5000);a.env.attached('l',l.history.at(-1).id,'prueba.jpg');assert.equal(a.loan().history.at(-2).amount,17000);a.env.undo();a.submit({note:'Cobro de prueba'});assert.equal(a.loan().rows[0].capital,10000);assert.equal(a.loan().rows[1].capital,10000)});
test('Liquidación con interés perdonado',()=>{const a=app();a.env.settle();a.submit({a:'10'});const l=a.loan();assert.equal(l.history.at(-1).amount,21000);assert.equal(l.history.at(-1).forgiven,3000);assert.deepEqual(l.rows,[])});

test('Cambiar el comprobante de entrega conserva la primera foto y el saldo',()=>{
  const a=app();
  const rows=a.loan().rows;
  a.env.attached('l','e','a.jpg');
  a.env.attached('l','e','b.jpg');
  a.env.attached('l','e','b.jpg');
  const loan=a.loan();
  assert.deepEqual(loan.rows,rows);
  assert.equal(loan.history[0].photo,'b.jpg');
  assert.deepEqual(loan.history.slice(1).map(e=>[e.kind,e.photo]),[
    ['Comprobante adjuntado','a.jpg'],['Comprobante cambiado','b.jpg']
  ]);
  assert.match(a.env.historyRow(loan.history[0]),/Cambiar/);
  assert.doesNotMatch(a.env.historyRow(loan.history[0]),/<details open/);
});
