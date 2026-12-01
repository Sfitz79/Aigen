import assert from 'node:assert/strict';
import {campaignFromProduct,validateProductPost} from '../src/lib/catalogueCampaign.js';
const product={id:'gid://shopify/Product/1',handle:'test-pc',title:'PCTG Test PC',status:'ACTIVE',updatedAt:'2026-11-04T00:00:00Z',onlineStoreUrl:'https://pctechguyonline.myshopify.com/products/test-pc',tags:['gaming'],media:{nodes:[]},variants:{nodes:[{id:'gid://shopify/ProductVariant/2',sku:'TEST',title:'Default Title',price:'2050.00',media:{nodes:[]}}]}};
const campaign=campaignFromProduct(product,'gid://shopify/ProductVariant/2');assert(campaign.product.url.endsWith('?variant=2'));assert(campaign.caption.includes('#PCTG'));assert(campaign.caption.includes('£2,050.00'));
const valid=await validateProductPost(campaign.product,'Test caption',{availability:async()=>true,read:async()=>({product})});assert(valid.message.includes(campaign.product.url));
await assert.rejects(validateProductPost(campaign.product,'Test caption',{availability:async()=>true,read:async()=>({product:{...product,status:'DRAFT'}})}),/not available/);
await assert.rejects(validateProductPost({...campaign.product,price:'2000.00'},'Test caption',{availability:async()=>true,read:async()=>({product})}),/price changed/);
await assert.rejects(validateProductPost({...campaign.product,updatedAt:'2025-01-01'},'Test caption',{availability:async()=>true,read:async()=>({product})}),/changed after/);
assert.throws(()=>campaignFromProduct(product,'gid://shopify/ProductVariant/99'),/current product configuration/);
console.log('PASS: exact-variant link, product hashtags, caption price, missing variant, draft-listing guard, changed-price and stale-advert guards');

await assert.rejects(validateProductPost(campaign.product,'Test caption',{availability:async()=>false,read:async()=>({product})}),/not currently available/);
