import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {readCatalogue} from './catalogue.js';
import {adminGraphql} from './shopify.js';

export const BUILDER_ORIGIN='https://pctechguy.app';
export const BUILD_CATEGORIES=['cpu','motherboard','gpu','ram','storage','psu','case','cooler'];
const CHECKS=['cpuMotherboard','ramSupported','powerEnough','gpuClearance','coolerMount','storageSupported','pcieSlot','ramSpeedOptimal','gpuPowerConnector','formFactorFits','selectionValid'];
const LABELS={cpu:'Processor',motherboard:'Motherboard',gpu:'Graphics',ram:'Memory',storage:'Storage',psu:'Power supply',case:'Case',cooler:'CPU cooling'};
const seeds=JSON.parse(fs.readFileSync(path.join(process.cwd(),'src/lib/catalogueBuildSeeds.json'),'utf8'));
const saving=new Set();
export function partName(item){
  let name=String(item.name||'');const brand=String(item.manufacturer||'');const specs=item.specs||{};
  if(brand&&!name.toLowerCase().includes(brand.toLowerCase()))name=brand+' '+name;
  const mpn=item.model_number||specs.mpn||specs.model_number||specs.part_number;
  if(mpn&&!name.toLowerCase().includes(String(mpn).toLowerCase()))name+=' — '+mpn;
  const extra=specs.module_config||/^DDR[345]$/i.test(String(specs.type||''))
    ? [specs.capacity,specs.module_config,specs.speed||specs.type]
    : specs.storage_type ? [specs.capacity_raw||specs.capacity,specs.storage_type,specs.interface] : [];
  for(const value of extra){if(value!==undefined&&value!==null){const text=String(value).trim();if(text&&!name.replace(/\s+/g,'').toLowerCase().includes(text.replace(/\s+/g,'').toLowerCase()))name+=' - '+text;}}
  const cl=specs.casLatency||specs.cas_latency||specs.cl;
  if(cl&&!/\bCL\s*\d+/i.test(name)){const n=String(cl).match(/\d+/);if(n)name+=' — CL'+n[0];}
  return name;
}
export async function liveComponents(){
  const response=await fetch(BUILDER_ORIGIN+'/builder/catalog',{cache:'no-store',signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new Error('The live Vercel component catalogue is unavailable. No changes were saved.');
  const catalogue=await response.json();
  for(const category of BUILD_CATEGORIES){
    if(!Array.isArray(catalogue[category]))throw new Error('The live component catalogue is incomplete.');
    catalogue[category]=catalogue[category].filter(p=>Number(p.stock)>0&&Number(p.price)>0).map(p=>({...p,label:partName(p)})).sort((a,b)=>Number(a.price)-Number(b.price));
  }
  return catalogue;
}
async function builderSession(){
  const page=await fetch(BUILDER_ORIGIN+'/builder/manual',{cache:'no-store',signal:AbortSignal.timeout(30000)});
  const html=await page.text();const token=html.match(/<meta\s+name=["']csrf-token["']\s+content=["']([^"']+)/)?.[1];
  if(!page.ok||!token)throw new Error('The live Vercel builder session could not start.');
  const cookies=page.headers.getSetCookie().map(v=>v.split(';')[0]).join('; ');
  return async(endpoint,selection)=>{
    const response=await fetch(BUILDER_ORIGIN+endpoint,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json','X-CSRF-TOKEN':token,Cookie:cookies,Origin:BUILDER_ORIGIN,Referer:BUILDER_ORIGIN+'/builder/manual'},body:JSON.stringify({selection}),cache:'no-store',signal:AbortSignal.timeout(30000)});
    const result=await response.json().catch(()=>null);
    if(!response.ok||!result)throw new Error('The live Vercel builder could not validate this selection. Refresh and retry.');
    return result;
  };
}
export function storedBuild(product){
  const saved=product.buildConfiguration?.jsonValue;
  if(saved){
    if(saved.version!==1||saved.source!==BUILDER_ORIGIN||!saved.selection||saved.variantId!==product.variants.nodes[0]?.id)throw new Error('This saved component configuration needs review.');
    return saved;
  }
  return seeds[product.handle]||null;
}
export async function buildEditor(productId){
  const {product,canWrite}=await readCatalogue({id:productId});
  if(!canWrite)throw new Error('Reconnect Shopify before changing system components.');
  if(product.variants.nodes.length!==1)throw new Error('This product has multiple configurations. Component editing currently supports the current single-configuration system range.');
  return {components:await liveComponents(),selection:storedBuild(product)?.selection||{},updatedAt:product.updatedAt,variantId:product.variants.nodes[0].id};
}
export async function quoteSelection(input,{catalogue,request}={}){
  catalogue??=await liveComponents();const selection={},parts=[];
  if(!input||Object.keys(input).length!==8||Object.keys(input).some(k=>!BUILD_CATEGORIES.includes(k)))throw new Error('Choose one component in each of the eight categories.');
  for(const category of BUILD_CATEGORIES){
    const id=Number(input[category]?.id);const matches=catalogue[category].filter(p=>Number(p.id)===id);
    if(!Number.isSafeInteger(id)||id<=0||matches.length!==1)throw new Error('Choose an available '+LABELS[category].toLowerCase()+' from the live catalogue.');
    const p=matches[0];selection[category]={id};parts.push({category,id,slug:p.slug,name:partName(p)});
  }
  if(new Set(parts.map(p=>p.id)).size!==8)throw new Error('A component cannot be selected in two categories.');
  request??=await builderSession();const validation=await request('/builder/validate',selection);
  const failed=CHECKS.filter(key=>validation[key]!==true);
  if(failed.length)throw new Error('Compatibility check failed: '+failed.join(', ')+'. Adjust the selected components before saving.');
  const quote=await request('/builder/price',selection);
  const partsTotal=Number(quote.parts_total),total=Number(quote.total);
  if(!Number.isFinite(partsTotal)||partsTotal<=0||!Number.isFinite(total)||total<=partsTotal||Number(quote.complete_price)!==total||Number(quote.build_delivery)!==0)throw new Error('The live quote has an unexpected price or delivery structure.');
  const agreed=Math.round(((partsTotal+250)*1.05/.97+Number.EPSILON)*100)/100;
  if(Math.abs(total-agreed)>.001)throw new Error('The live builder pricing policy changed. Review it before saving.');
  const price=(Math.ceil((Math.round(total*100))/1000)*10).toFixed(2);
  return {selection,parts,validation,price,source:BUILDER_ORIGIN,pricedAt:new Date().toISOString(),signature:crypto.createHash('sha256').update(JSON.stringify(selection)).digest('hex')};
}
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function buildDescription(product,parts){
  const table='<h2>Full system specification</h2><table>'+parts.map(p=>'<tr><th scope="row">'+LABELS[p.category]+'</th><td>'+escape(p.name)+'</td></tr>').join('')+'</table>';
  let html=product.descriptionHtml||'';const existing=/<h2>\s*(?:Full system specification|Standard system specification)\s*<\/h2>\s*<table>[\s\S]*?<\/table>/i;
  html=existing.test(html)?html.replace(existing,table):table+html;
  const expected='<h2>Expected performance</h2><p>This is a custom component configuration. Performance depends on the game or application, settings, resolution, ray tracing, upscaling and drivers. No fixed frame rate is guaranteed. Ask PCTG to confirm suitability for your intended games or workload before ordering.</p>';
  html=html.replace(/<h2>\s*Expected performance\s*<\/h2>[\s\S]*?(?=<h2>|$)/i,expected);
  html=html.replace(/<h2>\s*Best use case\s*<\/h2>[\s\S]*?(?=<h2>|$)/i,'<h2>Best use case</h2><p>A custom PC configured for your intended games, creative applications or business workload. Confirm your requirements with PCTG before ordering.</p>');
  return html;
}
export async function previewBuild({productId,selection}){
  const {product,canWrite}=await readCatalogue({id:productId});
  if(!canWrite)throw new Error('Reconnect Shopify before editing components.');
  if(product.variants.nodes.length!==1)throw new Error('Choose a single-configuration system before editing components.');
  const preview=await quoteSelection(selection);const before=storedBuild(product)?.selection;
  const imageryReview=!before||['case','cooler'].some(k=>Number(before[k]?.id)!==preview.selection[k].id);
  return {...preview,updatedAt:product.updatedAt,variantId:product.variants.nodes[0].id,imageryReview,title:('PCTG Custom PC — '+preview.parts.find(p=>p.category==='cpu').name+' / '+preview.parts.find(p=>p.category==='gpu').name).slice(0,255)};
}
export const SAVE_BUILD_MUTATION=`mutation CatalogueBuildSave($identifier:ProductSetIdentifiers!,$input:ProductSetInput!){productSet(identifier:$identifier,input:$input,synchronous:true){product{id handle status updatedAt}userErrors{field message}}}`;
export async function saveBuild({productId,selection,expectedPrice,expectedUpdatedAt}){
  if(saving.has(productId))throw new Error('This system is already being saved.');saving.add(productId);
  try{
    const preview=await previewBuild({productId,selection});
    if(preview.updatedAt!==expectedUpdatedAt)throw new Error('This product changed since your preview. Refresh and review it before saving.');
    if(preview.price!==String(expectedPrice))throw new Error('The live price changed since your preview. Check the new price before saving.');
    const {product}=await readCatalogue({id:productId});
    if(product.updatedAt!==expectedUpdatedAt)throw new Error('This product changed during validation. Refresh before saving.');
    const variant=product.variants.nodes[0];const config={version:1,variantId:variant.id,selection:preview.selection,parts:preview.parts,source:BUILDER_ORIGIN,price:preview.price,pricedAt:preview.pricedAt,signature:preview.signature};
    const tags=Array.from(new Set(product.tags.filter(t=>t!=='aigen-manual-price').concat(['pc-builder-price-linked','aigen-build-configured',...(preview.imageryReview?['catalogue-image-review-required']:[])])));
    const options=variant.selectedOptions;
    const input={title:preview.title,descriptionHtml:buildDescription(product,preview.parts),status:preview.imageryReview?'DRAFT':product.status,tags,metafields:[{namespace:'pctg',key:'build_configuration',type:'json',value:JSON.stringify(config)}],productOptions:options.map(o=>({name:o.name,values:[{name:o.value}]})),variants:[{id:variant.id,sku:variant.sku,price:preview.price,optionValues:options.map(o=>({optionName:o.name,name:o.value}))}]};
    const result=await adminGraphql(SAVE_BUILD_MUTATION,{identifier:{id:productId},input});
    if(result.productSet?.userErrors?.length)throw new Error(result.productSet.userErrors.map(e=>e.message).join('; '));
    const verified=(await readCatalogue({id:productId})).product;
    if(verified.buildConfiguration?.jsonValue?.signature!==preview.signature||Number(verified.variants.nodes[0].price)!==Number(preview.price)||verified.descriptionHtml!==input.descriptionHtml&&verified.descriptionHtml.replace(/>\s+</g,'><')!==input.descriptionHtml.replace(/>\s+</g,'><'))throw new Error('Shopify did not confirm the complete configuration. Refresh this product before retrying.');
    return {product:verified,notice:preview.imageryReview?'Components and complete price saved. The product is held as a draft until its case and cooler imagery are checked.':'Components, specifications and complete price saved to the shared catalogue. Automatic price checks will use this configuration.'};
  }finally{saving.delete(productId);}
}
