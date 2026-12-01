// Called from verify-owner-marketing-workflows.mjs with isolated fs/data helpers.
export async function verifyCeoReview({ assert, fs, vm, path, tmp, findingWorkflow }) {
  let state={ findings:[
    {id:'other',title:'Other pending item',status:'suggested',effort:'S',action:'Other action'},
    {id:'target',title:'Requested revised item',status:'revise',effort:'M',action:'Old action',revisedAction:'Concrete revised action'},
    {id:'rejected',title:'Rejected item',status:'rejected',ceoGuidance:'No',effort:'S'},
  ]};
  const source=fs.readFileSync(new URL('../src/lib/rdScout.js',import.meta.url),'utf8');
  const mocks={
    './rdWorkflow.js':{findingWorkflow}, 'node:fs':{default:fs},'node:path':{default:path},'node:crypto':{default:{}},
    './llm.js':{generateText:async ({prompt})=>{assert.ok(prompt.includes('Requested revised item'));assert.ok(prompt.includes('Concrete revised action'));assert.ok(!prompt.includes('Other pending item'));return JSON.stringify({verdicts:[{index:1,verdict:'approve',guidance:'Implement the revised action.'}]})},extractJson:JSON.parse},
    './webIntel.js':{webSearch:async()=>[]},'./config.js':{dataFile:n=>path.join(tmp,n)},
    './durable.js':{makeDurable:()=>({read:()=>state,write:s=>{state=s;return {ok:true}},prime:async()=>{},flush:async()=>({ok:true})})},
  };
  const context=vm.createContext({console,process:{env:{VERCEL:'1'},cwd:()=>tmp},Date,setTimeout,clearTimeout,URL});
  const mod=new vm.SourceTextModule(source,{context});
  await mod.link(spec=>{const values=mocks[spec];if(!values)throw Error('Unexpected review import '+spec);return new vm.SyntheticModule(Object.keys(values),function(){for(const [key,value]of Object.entries(values))this.setExport(key,value)},{context})});
  await mod.evaluate();
  const result=await mod.namespace.ceoReviewFindings({limit:1,findingIds:['target']});
  assert.equal(result.reviewed,1);assert.equal(state.findings.find(f=>f.id==='target').status,'approved');
  assert.equal(state.findings.find(f=>f.id==='target').action,'Concrete revised action');
  assert.equal(state.findings.find(f=>f.id==='other').status,'suggested');assert.equal(state.findings.find(f=>f.id==='rejected').status,'rejected');
  const denied=await mod.namespace.implementFinding('rejected');assert.equal(denied.ok,false);assert.match(denied.error,/No|Rejected/);
  console.log('PASS: targeted CEO review, revised action, durable write path and rejected implementation guard.');
}
