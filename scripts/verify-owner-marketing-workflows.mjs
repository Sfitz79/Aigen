import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import vm from 'node:vm';
import { findingWorkflow } from '../src/lib/rdWorkflow.js';

const now=Date.now();
for(const f of [{status:'suggested'},{status:'revise'},{status:'approved'},{status:'rejected',ceoGuidance:'No'},{status:'approved',ceoGuidance:'Yes',effort:'L'},{status:'approved',ceoGuidance:'Yes',effort:'Medium'}]) assert.equal(findingWorkflow(f,now).readyToImplement,false);
assert.equal(findingWorkflow({status:'approved',ceoSignedOffAt:new Date(now).toISOString(),effort:'M'},now).readyToImplement,true);
assert.equal(findingWorkflow({status:'approved',ceoGuidance:'Ship',effort:'S',engineerRefusedAtMs:now},now).lane,'engineering-blocked');
assert.equal(findingWorkflow({status:'revise'},now).needsCeoReview,true);
assert.equal(findingWorkflow({status:'rejected'},now).needsCeoReview,false);

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'aigen-campaign-proof-'));
let writes=0, calls=[], failBatches=true;
const states=()=>{try{return JSON.parse(fs.readFileSync(path.join(tmp,'auto-pilot.json'),'utf8'))}catch{return {}}};
const mocks={
 'node:fs':{default:fs}, 'node:path':{default:path},
 './config.js':{CONFIG:{autoPublishEnabled:'1',autoCampaignIntervalHours:'48',contentWindowStart:0,contentWindowEnd:24},dataFile:n=>path.join(tmp,n)},
 './schedule.js':{readSchedule:()=>[],writeSchedule:()=>{writes++},runDue:async()=>[],primeSchedule:async()=>{},flushSchedule:async()=>({ok:true})},
 './publisher.js':{publishPost:async()=>{throw Error('Must not publish')},readPublished:()=>[]},
 './socialAuth.js':{socialAuthStatus:()=>({connected:{facebook:true}})},
 './market.js':{readMarket:()=>({items:[{title:'Unrelated RTX 5090 laptop deal'}]})},
 './competitor.js':{readCompetitorItems:()=>[]},'./content.js':{readItems:()=>[]},
 './calendar.js':{upcomingEvents:()=>[],primeCalendar:async()=>{}}, './knowledge.js':{readRaw:()=>[]},
 './leadReplies.js':{fetchBuilderBuild:async()=>({all_in_total:1000,components:[{category:'cpu',name:'Verified CPU'},{category:'gpu',name:'Verified GPU'}]})},
 './mediaUrl.js':{absolutizeMedia:x=>x},
 './genieTools.js':{createPostsAndSchedule:async options=>{calls.push(options);if(failBatches)throw Error('Fixture brand proof rejected caption');return {drafts:[{id:'draft-'+calls.length}]}}},
};
try{
 const { verifyCeoReview } = await import('./ceo-review-test.mjs');
 await verifyCeoReview({ assert, fs, vm, path, tmp, findingWorkflow });
 const source=fs.readFileSync(new URL('../src/lib/autoPilot.js',import.meta.url),'utf8');
 const context=vm.createContext({console,process:{env:{}},Date,URL,AbortSignal,setTimeout,clearTimeout,fetch:()=>{throw Error('Unexpected network call')}});
 const mod=new vm.SourceTextModule(source,{context});
 await mod.link(specifier=>{
  const values=mocks[specifier];if(!values)throw Error('Unexpected import '+specifier);
  return new vm.SyntheticModule(Object.keys(values),function(){for(const [key,value] of Object.entries(values))this.setExport(key,value)},{context});
 });
 await mod.evaluate();
 const failed=await mod.namespace.runAutoCampaign({force:true,publishNow:false});
 assert.equal(failed.status,'error');assert.equal(failed.scheduledCount,0);assert.equal(states().lastCampaignAt,undefined,'Empty runs must not start the 48h success cooldown');assert.equal(states().campaigns,undefined);
 assert.match(failed.reason,/brand proof/);
 failBatches=false;calls=[];
 const success=await mod.namespace.runAutoCampaign({force:true,publishNow:false});
 assert.equal(success.draftedPosts.length,2);assert.equal(states().campaigns,1);assert.equal(writes,0,'Draft-only campaign must not modify publishing schedule');
 for(const options of calls){assert.equal(options.draftOnly,true);assert.ok(!options.topic.includes('RTX 5090'));assert.ok(options.topic.includes('Verified CPU'));assert.ok(options.specs.includes('Verified GPU'));}
 console.log('PASS: R&D readiness/CEO lanes, refusal cooldown, empty-campaign errors, no false success cooldown, grounded topics and draft-only campaign dispatch.');
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
