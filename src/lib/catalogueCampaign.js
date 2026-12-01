import fs from 'node:fs/promises';
import syncFs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import {readCatalogue} from './catalogue.js';
import {generatedDir} from './config.js';
import {getSocialToken} from './socialAuth.js';

export function campaignFromProduct(product,variantId){
 const variant=product.variants.nodes.find(v=>v.id===variantId);
 if(!variant)throw new Error('Choose a current product configuration.');
 const url=new URL(product.onlineStoreUrl||'https://pctechguyonline.myshopify.com/products/'+product.handle);
 url.searchParams.set('variant',variant.id.split('/').pop());
 const tag=product.tags.some(t=>/business/i.test(t))?'#BusinessPCs':product.tags.some(t=>/laptop/i.test(t))?'#Laptops':'#GamingPC #CustomPC';
 const price=Number(variant.price);if(!Number.isFinite(price)||price<=0)throw new Error('The product has no valid selling price.');
 const context={productId:product.id,variantId:variant.id,title:product.title,sku:variant.sku,price:price.toFixed(2),updatedAt:product.updatedAt,url:url.href,available:product.status==='ACTIVE'&&!!product.onlineStoreUrl};
 const option=variant.title&&variant.title!=='Default Title'?'\nConfiguration: '+variant.title:'';
 const hook=product.tags.some(t=>/laptop/i.test(t))?'Your next laptop? Find the right fit.':"Your next setup starts here.";
 const caption=hook+'\n\n'+product.title+option+'\n\n£'+price.toLocaleString('en-GB',{minimumFractionDigits:2})+'\n\nTake a closer look at the full specification and order below. Not sure it is right for you? Message PCTechGuy Online and tell us what you need - we will help you choose.\n'+url.href+'\n\n#PCTG #PCTechGuyOnline #UKTech '+tag;

 const mediaIds=new Set((variant.media?.nodes||[]).map(m=>m.id));
 const photo=product.media.nodes.find(m=>mediaIds.has(m.id)&&m.image?.url)?.image.url||product.media.nodes.find(m=>m.image?.url)?.image.url;
 return {product:context,caption,photo,notice:context.available?'Product link and price checked against Shopify.':'Preview only: this product is a draft or has no public Online Store link. Publishing is blocked until the listing is available.'};
}
const store=JSON.parse(syncFs.readFileSync(path.join(process.cwd(),'public/content/catalogue-store.json'),'utf8'));
export async function livePurchaseAvailability(variantId){
 const response=await fetch('https://'+store.domain+'/api/2026-07/graphql.json',{method:'POST',headers:{'Content-Type':'application/json','X-Shopify-Storefront-Access-Token':store.token},body:JSON.stringify({query:'query ProductAdvertAvailability($id:ID!){node(id:$id){... on ProductVariant{id availableForSale}}}',variables:{id:variantId}}),cache:'no-store',signal:AbortSignal.timeout(20000)});
 const result=await response.json();if(!response.ok||result.errors?.length)throw new Error('The public product availability check failed. Retry before posting.');return result.data?.node?.availableForSale===true;
}
export async function prepareCampaign({productId,variantId}){const {product}=await readCatalogue({id:productId});const campaign=campaignFromProduct(product,variantId);if(campaign.product.available&&!await livePurchaseAvailability(variantId)){campaign.product.available=false;campaign.notice='Preview only: this configuration is not currently available for purchase in the public store.';}return campaign;}
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function lines(text,width){const result=[];for(const word of String(text).split(/\s+/)){if(!result.length||result.at(-1).length+word.length+1>width)result.push(word);else result[result.length-1]+=' '+word;}return result;}
export async function createProductAdvert(input){
 const campaign=await prepareCampaign(input);if(!campaign.photo)throw new Error('Add a reviewed product image before creating an advert.');
 const source=new URL(campaign.photo);if(source.protocol!=='https:'||source.hostname!=='cdn.shopify.com')throw new Error('Use a reviewed Shopify product image for this advert.');
 const response=await fetch(source,{signal:AbortSignal.timeout(30000)});if(!response.ok)throw new Error('The product photo could not be loaded.');
 if(Number(response.headers.get('content-length'))>20*1024*1024)throw new Error('The product photo is too large.');
 const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>20*1024*1024)throw new Error('The product photo is too large.');
 const photo=await sharp(bytes).rotate().resize(960,690,{fit:'contain',background:'#ffffff'}).png().toBuffer();
 const headline=lines(campaign.product.title,47).slice(0,4);
 const overlay=Buffer.from(`<svg width="1080" height="1350" xmlns="http://www.w3.org/2000/svg"><rect width="1080" height="1350" fill="#080c12"/><rect x="26" y="26" width="1028" height="1298" rx="25" fill="none" stroke="#b2ff16" stroke-width="3"/><text x="60" y="100" fill="#b2ff16" font-family="DejaVu Sans,sans-serif" font-size="48" font-weight="bold">PCTG</text><text x="1020" y="96" text-anchor="end" fill="#e9edf4" font-family="DejaVu Sans,sans-serif" font-size="22">THE GAMER’S EDGE</text>${headline.map((line,i)=>`<text x="60" y="165" dy="${i*44}" fill="white" font-family="DejaVu Sans,sans-serif" font-size="32" font-weight="bold">${escape(line)}</text>`).join('')}<text x="60" y="1140" fill="#b2ff16" font-family="DejaVu Sans,sans-serif" font-size="76" font-weight="bold">£${Number(campaign.product.price).toLocaleString('en-GB',{minimumFractionDigits:2})}</text><text x="60" y="1200" fill="white" font-family="DejaVu Sans,sans-serif" font-size="27">VIEW THE FULL SPECIFICATION</text><text x="60" y="1262" fill="#b9c3d2" font-family="DejaVu Sans,sans-serif" font-size="25">PCTECHGUYONLINE.COM</text></svg>`);
 const image=await sharp(overlay).composite([{input:photo,left:60,top:350}]).png().toBuffer();
 const directory=generatedDir();await fs.mkdir(directory,{recursive:true});const name='product-advert-'+crypto.randomUUID()+'.png';await fs.writeFile(path.join(directory,name),image);
 return {...campaign,url:'/generated/'+name,notice:campaign.notice+' Advert created from the existing product image; review before posting.'};
}
export async function validateProductPost(context,message,{read=readCatalogue,availability=livePurchaseAvailability}={}){
 if(!context?.productId||!context?.variantId)throw new Error('The product reference is missing. Prepare the post from the catalogue again.');
 const {product}=await read({id:context.productId});const campaign=campaignFromProduct(product,context.variantId);
 if(!campaign.product.available)throw new Error('This product is not available in the Online Store. Publish and verify its listing before posting an advert with a purchase link.');
 if(!await availability(context.variantId))throw new Error('This configuration is not currently available for purchase. Refresh stock and catalogue availability before advertising it.');
 if(context.updatedAt!==product.updatedAt||Number(context.price)!==Number(campaign.product.price))throw new Error('The product or price changed after this advert was prepared. Refresh the catalogue and review a new advert before posting.');
 return {...campaign,message:String(message).includes(campaign.product.url)?String(message):String(message).trim()+'\n\n'+campaign.product.url};
}
async function instagramRead(account,path,params={}){
 const url=new URL('https://graph.facebook.com/v21.0/'+path);for(const [key,value] of Object.entries(params))url.searchParams.set(key,value);
 const response=await fetch(url,{headers:{Authorization:'Bearer '+account.token},signal:AbortSignal.timeout(20000)});const data=await response.json();
 if(!response.ok||data.error)throw new Error('Instagram shopping access is unavailable. Check the connected shop and product-tagging permissions.');return data;
}
export async function instagramProductTag(product){
 const account=await getSocialToken('instagram');if(!account?.accountId)throw new Error('Connect the Instagram business account and its shop first.');
 const catalogs=await instagramRead(account,account.accountId+'/available_catalogs',{fields:'id,name'});
 const productId=product.productId.split('/').pop(),variantId=product.variantId.split('/').pop();
 const retailerIds=new Set([product.sku,'shopify_GB_'+productId+'_'+variantId,product.variantId].filter(Boolean));
 for(const catalog of (catalogs.data||[]).slice(0,10)){
  const search=await instagramRead(account,account.accountId+'/catalog_product_search',{catalog_id:catalog.id,q:product.sku||variantId});
  const matches=(search.data||[]).filter(p=>retailerIds.has(p.retailer_id)&&/^\d+$/.test(String(p.product_id||p.id||'')));
  if(matches.length===1)return {product_id:String(matches[0].product_id||matches[0].id),x:0.5,y:0.5};
 }
 throw new Error('No unique Instagram shop product matches this exact SKU/configuration. Connect or sync the product in Commerce Manager first.');
}
