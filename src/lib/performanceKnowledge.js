import fs from 'node:fs';
import path from 'node:path';
import {dataFile} from './config.js';
import {webSearch} from './webIntel.js';

const registryPath=()=>path.join(process.cwd(),'public','knowledge','performance-knowledge.json');
export function readPerformanceKnowledge(){return JSON.parse(fs.readFileSync(registryPath(),'utf8'));}
const normalise=value=>String(value||'').toLowerCase().replace(/\b(amd|intel|nvidia|geforce)\b/g,'').replace(/[^a-z0-9]/g,'');
const clean=value=>String(value||'').replace(/[\r\n<>]/g,' ').trim().slice(0,120);
export async function performanceLookup({cpu='',gpu='',game='',resolution='1440P',live=false}={}){
 const data=readPerformanceKnowledge();
 const selected=data.games.find(item=>item.id===String(game)||item.name.toLowerCase()===String(game).toLowerCase());
 if(!selected)return {text:'Select a game by ID or exact name. These are the current coverage priorities; FPS coverage is separate from requirement coverage.',data:{checkedAt:data.checkedAt,selection:data.selection,games:data.games.map(({id,name,category})=>({id,name,category}))}};
 const matches=data.benchmarks.filter(row=>row.gameId===selected.id&&row.resolution===resolution&&normalise(row.gpu)===normalise(gpu)).map(row=>({...row,exactCpuMatch:normalise(row.cpu)===normalise(cpu)}));
 const result={checkedAt:data.checkedAt,game:selected,cpu:clean(cpu),gpu:clean(gpu),resolution,benchmarks:matches,exactPairCovered:matches.some(row=>row.exactCpuMatch),liveResearch:null,rules:['Only call a record exact-pair when CPU, GPU, resolution and settings match.','Different-CPU results are reference measurements, never FPS estimates for the selected build.','Search snippets are unverified leads, not accepted benchmark records. Open and verify the original test, its hardware, preset, RT, upscaling, frame generation, date and driver before quoting FPS.','Do not scale FPS across CPU/GPU combinations without a validated model. Never invent results to fill coverage gaps.']};
 if(live){
  if(!clean(cpu)||!clean(gpu))throw new Error('Live performance research needs both CPU and GPU model names.');
  const query=`${clean(cpu)} ${clean(gpu)} ${selected.name} ${['1080P','1440P','4K'].includes(resolution)?resolution:'1440P'} benchmark average FPS 1% low preset ray tracing upscaling driver`;
  const searchedAt=new Date().toISOString();
  try{const sources=await webSearch(query,{maxResults:6});result.liveResearch={searchedAt,query,status:'unverified-source-leads',sources};
   const file=dataFile('performance-research.json');let history=[];try{history=JSON.parse(fs.readFileSync(file,'utf8'));if(!Array.isArray(history))history=[];}catch{}
   history.push({searchedAt,query,gameId:selected.id,status:'unverified-source-leads',sources});fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(history.slice(-100),null,2));
  }catch(error){result.liveResearch={searchedAt,query,status:'failed',error:String(error.message||error)};}
 }
 return {text:JSON.stringify(result),data:result};
}
