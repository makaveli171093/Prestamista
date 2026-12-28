const test = require('node:test');
const assert = require('node:assert/strict');
const { reportEntries } = require('../app/src/main/assets/report');
const data = { loans: [
  {id:'L1',client:'Ana',history:[
    {id:'A',kind:'Entrega',amount:10000,time:'2026-12-03T12:00:00Z',terms:{start:'2026-11-29'}},
    {id:'B',kind:'Cobro',amount:2000,time:'2026-12-03T03:59:00Z'},
    {id:'C',kind:'Anulación',movement:'B',time:'2026-12-03T04:01:00Z'},
    {id:'D',kind:'Liquidación',amount:10000,time:'2026-12-04T13:00:00Z'}]},
  {id:'L2',client:'Ana',history:[{id:'E',kind:'Cambio de plan',time:'2026-12-03T12:00:00Z'}]},
  {id:'L3',client:'Luis',history:[{id:'F',kind:'Entrega',amount:900,time:'2026-12-03T12:00:00Z'}]}
]};
test('Historial completo por persona conserva sus dos préstamos',()=>{
  const result=reportEntries(data,{person:'Ana'});
  assert.equal(result.entries.length,5);assert.equal(result.delivered,10000);assert.equal(result.collected,10000);
});
test('Historial de un préstamo excluye los demás',()=>{
  assert.deepEqual(reportEntries(data,{loan:'L2'}).entries.map(x=>x.event.id),['E']);
});
test('Un día en Bolivia incluye ambos extremos y respeta anulaciones',()=>{
  const result=reportEntries(data,{from:'2026-12-02',to:'2026-12-02'});
  assert.equal(result.entries[0].event.id,'B');assert.equal(result.entries[0].voided,true);assert.equal(result.collected,0);
});
test('Entrega con fecha pactada y límites abiertos',()=>{
  assert.equal(reportEntries(data,{to:'2026-11-30'}).delivered,10000);
  assert.equal(reportEntries(data,{from:'2026-12-04'}).entries.length,1);
});
test('Rango invertido y búsqueda vacía',()=>{
  assert.throws(()=>reportEntries(data,{from:'2026-12-04',to:'2026-12-03'}));
  assert.equal(reportEntries(data,{loan:'L3',person:'Ana'}).entries.length,0);
});
