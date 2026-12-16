const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const ctx = vm.createContext({localTime: s=>s});
vm.runInContext(fs.readFileSync(path.join(__dirname,'../docs/weekly.js'),'utf8'),ctx);
const away = {date:'2026-12-14',on_duty:'0630',off_duty:'1732',
  dep:'04664',arr:'04690',craft:'AE',pool:'SW'};
const home = {...away,date:'2026-12-15',on_duty:'1400',off_duty:null,dep:'04690',arr:'04664'};
function label(time,tickets=[away],changes={}){
  const me = {home_terminal:'OT',tickets,board_position:{
    board:'SW POOLS IN KC  POSITION',captured_at:time},...changes};
  const rows = tickets.length===1?[['REST','Rested']]:[['STATUS','CALLED']];
  ctx.hotelRest(me,rows,Date.parse(time));
  return rows.at(-1)[1];
}
test('start and elapsed time follow overnight Central tie-up, not phone time',()=>{
  assert.match(label('2026-12-15T15:31Z'),/starts at 2026-12-15T15:32/);
  assert.match(label('2026-12-15T15:32Z'),/0h 00m held away/);
  assert.match(label('2026-12-15T16:43Z'),/1h 11m held away/);
  assert.match(label('2026-12-16T22:15Z',[{...away,on_duty:'2301',off_duty:'0015'}]),/24h 00m held away/);
});
test('a call is not duty, and no time carries home',()=>{
  assert.match(label('2026-12-15T19:59Z',[home,away]),/4h 27m held away/);
  assert.equal(label('2026-12-15T20:00Z',[home,away]),'CALLED');
  assert.equal(label('2026-12-15T14:00Z',[{...home,on_duty:'0900'},away]),'CALLED');
  assert.equal(label('2026-12-16T04:30Z',[{...home,off_duty:'2204'},away]),'CALLED');
});
test('no estimate without recent hotel evidence, known layover or valid clock',()=>{
  const at='2026-12-15T18:30Z';
  for(const change of [{board_position:null},{bookoff:{}},{eligibility_conflict:true},
    {home_terminal:'DA'},{board_position:{board:'OTTUMWA',captured_at:at}},
    {board_position:{board:'SW POOLS IN KC POSITION',captured_at:'2026-12-15T18:10Z'}}])
    assert.equal(label(at,[away],change),'Rested');
  for(const change of [{pool:'OB'},{off_duty:null},{dep:'00000'},{arr:'04664'},{off_duty:'2600'}])
    assert.equal(label(at,[{...away,...change}]),'Rested');
  assert.ok(Number.isNaN(ctx.hotelClock('2026-11-01','0130')));
  assert.ok(Number.isNaN(ctx.hotelClock('2026-03-08','0230')));
});
