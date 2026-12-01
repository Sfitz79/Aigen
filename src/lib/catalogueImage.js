import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { generatedDir } from './config.js';
import { readCatalogue } from './catalogue.js';

export async function generateCatalogueImage({productId,prompt,variantId}){
  if(!process.env.XAI_API_KEY)throw new Error('The configured image provider is unavailable. Set up Image Studio before generating a catalogue image.');
  const {product}=await readCatalogue({id:productId});
  const variant=product?.variants?.nodes?.find(v=>v.id===variantId);
  if(variantId&&!variant)throw new Error('Refresh and select a current configuration.');
  const mediaIds=new Set((variant?.media?.nodes||[]).map(m=>m.id));
  const source=product?.media?.nodes?.find(m=>mediaIds.has(m.id)&&m.image?.url)?.image.url||product?.media?.nodes?.find(m=>m.image?.url)?.image.url;
  if(!source)throw new Error('Add a real product or case reference photo before generating a catalogue illustration.');
  const instructions=String(prompt||'Clean white-background ecommerce product illustration.').trim().slice(0,4000);
  const body={model:'grok-imagine-image-2.0',prompt:`Edit this product reference for ${product.title}. Preserve exact case or laptop model, exterior colour, panel geometry and cooler type/size. Other internal components may be representative. Do not invent hardware, labels or performance claims. Business systems should be understated without coloured RGB. Requested visual update: ${instructions}. Return one product image without added text.`,image:{url:source,type:'image_url'},n:1,response_format:'b64_json'};
  const response=await fetch('https://api.x.ai/v1/images/edits',{method:'POST',headers:{Authorization:`Bearer ${process.env.XAI_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(110000)});
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data?.data?.[0]?.b64_json)throw new Error(`The image provider could not complete the reference-based edit (HTTP ${response.status}). No catalogue image was changed.`);
  const bytes=Buffer.from(data.data[0].b64_json,'base64');
  if(bytes.length<100||bytes.length>25*1024*1024)throw new Error('The image provider returned an invalid image.');
  const directory=generatedDir();await fs.mkdir(directory,{recursive:true});
  const name='catalogue-'+crypto.randomUUID()+'.png';await fs.writeFile(path.join(directory,name),bytes);
  return {url:'/generated/'+name,source,notice:'Candidate generated from the product reference. Review the case, colour, cooling and any visible text before adding it to the catalogue.'};
}
