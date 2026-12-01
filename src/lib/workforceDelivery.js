export const BUSINESS_TARGETS = Object.freeze([
  Object.freeze({ id: 'paid-built-pcs', label: 'Paid and built PCs', target: 4, cadence: 'week', current: null, reason: 'Connect paid PC orders to completed builds.' }),
  Object.freeze({ id: 'optimizer-sales', label: 'PCTG Optimizer sales', target: 2, cadence: 'day', current: null, reason: 'Connect paid Optimizer purchases.' }),
  Object.freeze({ id: 'crimson-subscriptions', label: 'CRM / CrimsonCore subscriptions', target: 1, cadence: 'week', current: null, reason: 'Connect confirmed CrimsonCore subscriptions.' }),
]);

export function deliveryOutcome(id,result,finding=null){
 if(!result)return {state:'not-run',summary:'No result has been recorded.'};
 if(id==='app-engineer'&&result.findingId&&finding?.id===result.findingId&&finding.status==='implemented'&&finding.implementedAt&&(finding.engineer?.applied===true||finding.implementationEvidence?.length))return {state:'resolved',summary:`Previous engineering blocker resolved: ${finding.title || finding.id} was implemented on ${finding.implementedAt}. The last run remains in history.`};
 const note=String(result.note||result.error||'').slice(0,400);
 function nestedError(value,depth=0){if(!value||typeof value!=='object'||depth>6)return '';for(const [key,item] of Object.entries(value)){if(key==='error'&&typeof item==='string'&&item.trim())return item.slice(0,250);if(item&&typeof item==='object'){const found=nestedError(item,depth+1);if(found)return found;}}return '';}
 const error=nestedError(result);
 if(result.status==='error'||result.ok===false)return {state:'failed',summary:error||note||'The job failed; no delivery is confirmed.'};
 if(id==='citation-monitor'&&result.status==='partial'&&Number(result.probes)>0)return {state:'partial',summary:note};
 if(error)return {state:'blocked',summary:error};
 if(result.status==='skipped')return {state:'deferred',summary:note||'The job deferred its work.'};
 if(result.status==='blocked')return {state:'blocked',summary:note||'The job needs action before delivery.'};
 if(id==='catalogue-product-advert')return {state:Number(result.prepared)>0?'prepared':'no-change',summary:note||'No new product advert was prepared.'};
 if(result.status==='degraded')return {state:'blocked',summary:note||'Checks found unresolved problems.'};
 if(id==='app-engineer'){
  if(Number(result.applied)>0)return {state:'prepared',summary:'A code change was applied and checked. A deployed release is not confirmed by this result.'};
  return {state:/refus|rolled back|failed|no usable patch|auto-skipped/i.test(note)?'blocked':'no-change',summary:note||'No code changes were applied.'};
 }
 if(id==='outreach-send'){
  if(Number(result.sent)>0||Number(result.commentsPosted)>0)return {state:'delivered',summary:`${Number(result.sent)||0} message(s) sent; ${Number(result.commentsPosted)||0} comment(s) posted.`};
  return {state:Number(result.commentsParked)>0?'blocked':'no-change',summary:note||'No outreach was sent.'};
 }
 if(id==='auto-campaign'||id==='creator-repost'){
  const published=(Array.isArray(result.published)?result.published:[]).filter(p=>p.ok!==false&&(p.id||p.url||p.postId));
  if(published.length)return {state:'delivered',summary:`${published.length} published result(s) recorded.`};
  if(Number(result.scheduledCount||result.scheduled)>0||result.draftedPosts?.length)return {state:'prepared',summary:note||'Content is prepared or queued; publication is not confirmed.'};
  return {state:'no-change',summary:note||'No new marketing asset or publication was confirmed.'};
 }
 if(id==='learning-refresh')return {state:'research',summary:note||'Read-only learning and improvement reports completed.'};
 if(id==='ideation'||id==='self-plan'||id==='rd-scout')return {state:'research',summary:note||'Research or planning completed; this is not a deployed change or published campaign.'};
 return {state:'monitoring',summary:note||'The check completed; no customer-facing delivery is confirmed.'};
}
export function businessDeliverySummary(jobs,posts,now=Date.now()){
 const recent=posts.filter(p=>p.id&&Date.parse(p.date)>=now-7*86400000&&p.platform!=='quality-gate-override');
 const byPlatform=recent.reduce((out,p)=>(out[p.platform]=(out[p.platform]||0)+1,out),{});
 const lastPublishedAt=posts.filter(p=>p.id&&p.platform!=='quality-gate-override').map(p=>p.date).sort().at(-1)||null;
 const outcomes=Object.entries(jobs).map(([id,j])=>({id,name:j.name,lastRunAt:j.lastRunAt||null,...(j.delivery||deliveryOutcome(id,j.lastResult))}));
 return {targets:BUSINESS_TARGETS,recordedPublications7Days:recent.length,byPlatform,lastPublishedAt,blockers:outcomes.filter(o=>['failed','blocked','deferred','partial'].includes(o.state)),prepared:outcomes.filter(o=>o.state==='prepared').length,notice:'Publication records include manual and automated work. Finished job runs, plans and ideas are counted separately from business deliveries.'};
}
