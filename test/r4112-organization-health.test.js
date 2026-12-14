'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../server/organization-health-r4112'),C=require('../public/insights/organization-health-r4112');
const now=Date.parse('2026-12-14T12:00:00+03:30');
const approved={scope:'organization',formula:'BFG-HEALTH-1',approved:true,completeCoverage:true,evidenceRef:'private evidence',start:'2026-11-01',end:'2026-12-01',values:{availability:80,pmCompliance:100,em:10,mttr:4,mtbf:100},targets:{em:5,mttr:2,mtbf:200}};
const env=(rows,enabled='true')=>({BFG_PUBLIC_HEALTH_ENABLED:enabled,BFG_HEALTH_APPROVED_SNAPSHOTS:JSON.stringify(rows)});
test('health score uses all five weighted components without fabricated substitutions',()=>{
 assert.equal(S.score(approved,now).value,71.5);
 for(const patch of [{approved:false},{completeCoverage:false},{evidenceRef:''},{values:{...approved.values,mtbf:null}},{values:{...approved.values,availability:101}},{targets:{...approved.targets,em:0}},{end:'2026-02-30'},{end:'2027-01-01'}])assert.equal(S.score({...approved,...patch},now),null);
});
test('public health is opt in and never exposes targets or source evidence',()=>{
 assert.equal(S.snapshot(env([approved],'false'),true,now).status,'not_published');
 assert.equal(S.snapshot(env([approved],'false'),false,now).score,71.5);
 const x=S.snapshot(env([approved]),true,now);assert.equal(x.score,71.5);
 assert.equal(JSON.stringify(x).includes('private evidence'),false);assert.equal('targets' in x,false);
 assert.equal(S.snapshot(env([approved,approved]),true,now).status,'unavailable');
 assert.equal(S.snapshot(env([approved,{...approved,start:'2026-10-02',end:'2026-11-01',targets:{...approved.targets,em:6}}]),true,now).status,'unavailable');
 assert.equal(S.snapshot(env([approved]),true,now+50*864e5).status,'stale');
 assert.equal(S.snapshot({},false,now).score,null);
});
test('login and dashboard share rendering, unavailable data never becomes zero',()=>{
 const x=S.snapshot(env([approved]),true,now);
 assert.equal(C.normalize(x).score,71.5);
 assert.equal(C.normalize({...x,score:101}).score,null);
 assert.equal(C.normalize({...x,trend:[{end:x.period.end,value:40}]}).score,null);
 assert.ok(C.markup(x).includes('stroke-dasharray="71.5 100"'));
 assert.ok(!C.markup(null).includes('bfg-health-ringvalue'));
 assert.ok(C.markup(S.snapshot({},true,now)).includes('انتشار عمومی شاخص فعال نیست'));
 assert.ok(!C.markup({...x,period:{start:'<script>',end:x.period.end}}).includes('<script>'));
});
