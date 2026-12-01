import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { adminGraphql, shopifyConfigurationStatus, createShopifyDraft } from './shopify.js';
import { readState, writeState } from './store.js';
const publicStore=JSON.parse(fs.readFileSync(path.join(process.cwd(),'public/content/catalogue-store.json'),'utf8'));

export const PRODUCT_FIELDS = `id title handle status updatedAt onlineStoreUrl descriptionHtml productType tags
  buildConfiguration:metafield(namespace:"pctg",key:"build_configuration"){jsonValue}
  media(first:20){nodes{id alt status ... on MediaImage{image{url}}}}
  variants(first:100){nodes{id title price sku selectedOptions{name value}media(first:10){nodes{id}}}}`;

async function storefront(query, variables={}) {
  const response=await fetch(`https://${publicStore.domain}/api/2026-07/graphql.json`,{method:'POST',headers:{'Content-Type':'application/json','X-Shopify-Storefront-Access-Token':publicStore.token},body:JSON.stringify({query,variables}),cache:'no-store',signal:AbortSignal.timeout(20000)});
  const result=await response.json().catch(()=>null);
  if(!response.ok || result?.errors?.length || !result?.data) throw new Error('The live catalogue could not be read from Shopify. Please retry.');
  return result.data;
}

export async function readCatalogue({after=null, search='', id=null, collection=null}={}) {
  const writable=shopifyConfigurationStatus().configured;
  if(collection&&!/^gid:\/\/shopify\/Collection\/\d+$/.test(collection))throw new Error('Choose a valid catalogue category.');
  const filteredSearch=collection?`collection_id:${collection.split('/').pop()}${search?` AND (${search})`:''}`:search;
  if(writable) {
    if(id){const data=await adminGraphql(`query CatalogueProduct($id:ID!){product(id:$id){${PRODUCT_FIELDS}}}`,{id});if(!data.product)throw new Error('Product not found.');return {product:data.product,canWrite:true};}
    const data=await adminGraphql(`query CataloguePage($after:String,$query:String){products(first:50,after:$after,query:$query,sortKey:TITLE){nodes{${PRODUCT_FIELDS}}pageInfo{hasNextPage endCursor}}collections(first:50){nodes{id title handle}}}`,{after,query:filteredSearch||null});
    return {...data,canWrite:true};
  }
  if(collection)throw new Error('Reconnect Shopify to filter the shared catalogue by category.');
  // Public catalogue access is deliberately read-only; it is not an Admin token.
  const fields=`id title handle descriptionHtml productType tags updatedAt images(first:20){nodes{id url altText}} variants(first:100){nodes{id title sku selectedOptions{name value}image{id url altText}price{amount currencyCode}}}`;
  const data=id?await storefront(`query PublicCatalogueProduct($id:ID!){node(id:$id){... on Product{${fields}}}}`,{id}):await storefront(`query PublicCatalogue($after:String,$query:String){products(first:50,after:$after,query:$query,sortKey:TITLE){nodes{${fields}}pageInfo{hasNextPage endCursor}}collections(first:50){nodes{id title handle}}}`,{after,query:search||null});
  const normalise=p=>({...p,status:'ACTIVE',variants:{nodes:p.variants.nodes.map(v=>({...v,price:v.price.amount,media:{nodes:v.image?[{id:v.image.id}]:[]}}))},media:{nodes:p.images.nodes.map(image=>({id:image.id,alt:image.altText,status:'READY',image:{url:image.url}}))}});
  return id?{product:data.node?normalise(data.node):null,canWrite:false}:{products:{...data.products,nodes:data.products.nodes.map(normalise)},collections:data.collections,canWrite:false};
}

function ensureWritable(){if(!shopifyConfigurationStatus().configured)throw new Error('Connect the Aigen Shopify app before applying changes to the shared catalogue. Your saved draft remains available.');}
function checkErrors(payload){for(const value of Object.values(payload)){const errors=value?.userErrors||value?.mediaUserErrors;if(errors?.length)throw new Error(errors.map(e=>e.message).join('; '));}}
const idPattern=/^gid:\/\/shopify\/Product\/\d+$/;

export async function catalogueDrafts(){return (await readState('catalogue-workbench'))||{drafts:{},history:[]};}
async function persistWorkbench(state){const result=await writeState('catalogue-workbench',state);if(!result?.ok)throw new Error('The catalogue draft could not be saved. Please retry before leaving this page.');}
export async function saveCatalogueDraft(input){
  const state=await catalogueDrafts();
  const key=input.id||'new-'+crypto.randomUUID();
  if(input.id&&!idPattern.test(input.id))throw new Error('Invalid product.');
  const title=String(input.title||'').trim();
  if(!title||title.length>255)throw new Error('Enter a product title of up to 255 characters.');
  const descriptionHtml=String(input.descriptionHtml||'');
  if(descriptionHtml.length>100000)throw new Error('The description is too long.');
  // Existing HTML descriptions may be retained, but owner-entered scripts cannot be saved.
  if(/<\s*(script|iframe|object|embed)|\bon\w+\s*=|javascript:/i.test(descriptionHtml))throw new Error('Use product description HTML without scripts, embeds or event handlers.');
  const draft={...input,title,descriptionHtml,draftKey:key,savedAt:new Date().toISOString()};
  state.drafts[key]=draft;
  await persistWorkbench(state);
  return draft;
}

export async function applyCatalogueDraft(draftKey){
  ensureWritable();
  const state=await catalogueDrafts(), draft=state.drafts[draftKey];
  if(!draft)throw new Error('Save a draft before applying it.');
  if(!draft.id){
    const first=draft.variants?.[0];
    const product=await createShopifyDraft({title:draft.title,description:draft.descriptionHtml.replace(/<[^>]*>/g,' '),sku:first?.sku,price:first?.price});
    state.history.unshift({at:new Date().toISOString(),action:'created-draft',productId:product.id,title:product.title});
    delete state.drafts[draftKey];await persistWorkbench(state);return {product:(await readCatalogue({id:product.id})).product,notice:'Created an unpublished product. Add imagery, availability and delivery before making it available.'};
  }
  const current=(await readCatalogue({id:draft.id})).product;
  if(current.updatedAt!==draft.updatedAt)throw new Error('This product changed in Shopify after you opened it. Refresh and review the current version before applying your draft.');
  const actual=new Map(current.variants.nodes.map(v=>[v.id,v]));
  const variants=(draft.variants||[]).map(v=>{
    if(!actual.has(v.id))throw new Error('A configuration changed in Shopify. Refresh this product.');
    const price=Number(v.price);if(!Number.isFinite(price)||price<=0||price>10000000)throw new Error('Every selling price must be greater than zero.');
    return {id:v.id,price:price.toFixed(2)};
  });
  const changesPrice=variants.some(v=>Number(v.price)!==Number(actual.get(v.id).price));
  const managed=current.tags.includes('pc-builder-price-linked');
  if(changesPrice&&managed&&!draft.manualPricing)throw new Error('For a builder-linked PC, enable manual pricing before changing its price. This prevents the automatic price checker overwriting your edit.');
  const tags=Array.from(new Set((draft.tags||current.tags).map(String).map(t=>t.trim()).filter(Boolean)));
  if(managed&&!tags.includes('pc-builder-price-linked'))tags.push('pc-builder-price-linked');
  const manualIndex=tags.indexOf('aigen-manual-price');
  if(draft.manualPricing&&manualIndex<0)tags.push('aigen-manual-price');
  if(!draft.manualPricing&&manualIndex>=0)tags.splice(manualIndex,1);
  const product={id:current.id,title:draft.title,descriptionHtml:draft.descriptionHtml,productType:String(draft.productType||''),tags,status:['ACTIVE','DRAFT'].includes(draft.status)?draft.status:current.status};
  const result=await adminGraphql(`mutation CatalogueSave($product:ProductUpdateInput!,$id:ID!,$variants:[ProductVariantsBulkInput!]!){productUpdate(product:$product){product{id updatedAt}userErrors{field message}}productVariantsBulkUpdate(productId:$id,variants:$variants){productVariants{id price}userErrors{field message}}}`,{product,id:current.id,variants});
  checkErrors(result);
  const verified=(await readCatalogue({id:current.id})).product;
  if(verified.title!==draft.title||variants.some(v=>Number(verified.variants.nodes.find(x=>x.id===v.id)?.price)!==Number(v.price)))throw new Error('Shopify did not confirm all changes. Reload the product before retrying.');
  state.history.unshift({at:new Date().toISOString(),action:'updated',productId:current.id,title:draft.title,previous:{title:current.title,descriptionHtml:current.descriptionHtml,tags:current.tags,variants:current.variants.nodes}});
  state.history=state.history.slice(0,100);delete state.drafts[draftKey];await persistWorkbench(state);
  return {product:verified,notice:'Saved in Shopify. The main-site and app catalogues read this same product. Connected channels apply their own sync and review times.'};
}

export async function addCatalogueImage({productId,source,alt}){
  ensureWritable();if(!idPattern.test(productId))throw new Error('Invalid product.');
  const url=new URL(source);if(url.protocol!=='https:'||![publicStore.domain,'aigen.pctechguy.app','studio.pctechguyonline.com','cdn.shopify.com'].some(h=>url.hostname===h||url.hostname.endsWith('.'+h)))throw new Error('Use a generated Aigen image or an existing Shopify product image.');
  const result=await adminGraphql(`mutation CatalogueImage($product:ProductUpdateInput!,$media:[CreateMediaInput!]){productUpdate(product:$product,media:$media){product{id media(first:30){nodes{id alt status}}}userErrors{field message}}}`,{product:{id:productId},media:[{originalSource:source,mediaContentType:'IMAGE',alt:String(alt||'Product illustration; refer to the listed specification.').slice(0,500)}]});checkErrors(result);return result.productUpdate.product;
}

export async function promoteCatalogueImage({productId,mediaId,variantId}){
  ensureWritable();if(!idPattern.test(productId)||!/^gid:\/\/shopify\/MediaImage\/\d+$/.test(mediaId))throw new Error('Invalid product image.');
  const current=(await readCatalogue({id:productId})).product;
  if(!current.media.nodes.some(m=>m.id===mediaId&&m.status==='READY'))throw new Error('Wait for this image to finish processing, then refresh.');
  const selectedVariants=variantId?current.variants.nodes.filter(v=>v.id===variantId):[];
  if(variantId&&!selectedVariants.length)throw new Error('Select an existing configuration.');
  const detach=selectedVariants.filter(v=>v.media.nodes.length).map(v=>({variantId:v.id,mediaIds:v.media.nodes.map(m=>m.id)}));
  const attach=selectedVariants.map(v=>({variantId:v.id,mediaIds:[mediaId]}));
  const data=await adminGraphql(`mutation CatalogueMainImage($id:ID!,$detach:[ProductVariantDetachMediaInput!]!,$attach:[ProductVariantAppendMediaInput!]!,$hasDetach:Boolean!,$hasAttach:Boolean!,$moves:[MoveInput!]!){productVariantDetachMedia(productId:$id,variantMedia:$detach)@include(if:$hasDetach){userErrors{field message}}productVariantAppendMedia(productId:$id,variantMedia:$attach)@include(if:$hasAttach){userErrors{field message}}productReorderMedia(id:$id,moves:$moves){job{id}mediaUserErrors{field message}}}`,{id:productId,detach,attach,hasDetach:!!detach.length,hasAttach:!!attach.length,moves:[{id:mediaId,newPosition:'0'}]});
  checkErrors(data);return {notice:'The main product image and selected configuration image have been updated. Shopify is finishing the gallery reorder; refresh to verify it. Previous pictures are retained in the gallery.'};
}

export function catalogueMarketingBrief(product,variant){
  const parts=product.descriptionHtml.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim();
  return `Create an organic PCTG marketing advert for ${product.title}.\nSelected configuration: ${variant?.title||'Standard'}. Price: GBP ${variant?.price||'confirm before publication'}.\nProduct link: https://pctechguyonline.myshopify.com/products/${product.handle}\nVerified catalogue description: ${parts}\nUse the attached product image faithfully. Preserve the case model, colour and cooler type; do not invent hardware or benchmark promises. Business systems must remain professional with minimal RGB. Use only the delivery estimate stated in this product description. Confirm price and stock again before posting.`;
}
