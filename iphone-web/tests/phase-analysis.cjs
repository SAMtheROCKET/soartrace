const assert=require('node:assert/strict');
const {analyze}=require('../dist/phase-analysis.js');

const start=Date.UTC(2026,10,14,1,0);
const fixes=[];
for(let i=0;i<100;i++){
  let alt=100,speed=0;
  if(i>=6&&i<9){alt=100;speed=12;}
  if(i>=9&&i<41){alt=100+(i-8)*10;speed=24;}
  if(i>=41&&i<61){alt=420;speed=27;}
  if(i>=61&&i<87){alt=420-(i-60)*12;speed=25;}
  if(i>=87&&i<91){alt=105;speed=8;}
  if(i>=91){alt=100;speed=0;}
  fixes.push({t:start+i*5000,lat:36+i*.0001,lon:139+i*.0001,alt,groundSpeed:speed,segmentStart:i===0});
}
const calibration={confirmed:true,fieldElevationM:100,launchType:'winch'};
const events=analyze(fixes,calibration,[{type:'tow_release',label:'Tow or cable release',t:fixes[42].t}]);
const types=events.map(event=>event.type);
for(const type of ['ground_reference','ground_roll','liftoff','launch_climb','approach','touchdown','stop','tow_release'])assert.ok(types.includes(type),`Missing ${type}`);
assert.equal(events.find(event=>event.type==='tow_release').confidence,'pilot marked');
assert.ok(events.every((event,i)=>i===0||event.t>=events[i-1].t));
const noAltitude=fixes.map(fix=>({...fix,alt:null}));
const uncertain=analyze(noAltitude,{confirmed:true,fieldElevationM:100,launchType:'aerotow'});
assert.ok(!uncertain.some(event=>['liftoff','approach','touchdown'].includes(event.type)));
console.log('Flight phase estimation checks passed');
