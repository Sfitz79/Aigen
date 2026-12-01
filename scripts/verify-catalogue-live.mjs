import assert from 'node:assert/strict';
import fs from 'node:fs';
import {adminGraphql} from '../src/lib/shopify.js';
import {previewBuild,saveBuild,buildEditor,liveComponents} from '../src/lib/catalogueBuild.js';
import {readCatalogue} from '../src/lib/catalogue.js';
const CREATE=`mutation ComponentEditorTestCreate($input:ProductSetInput!){productSet(input:$input,synchronous:true){product{id handle status variants(first:1){nodes{id}}}userErrors{field message}}}`;
const DELETE=`mutation ComponentEditorTestDelete($input:ProductDeleteInput!){productDelete(input:$input){deletedProductId userErrors{field message}}}`;
const handle='pctg-component-editor-test-'+Date.now();let id=null;
try{
 const data=await adminGraphql(CREATE,{input:{title:'PCTG COMPONENT EDITOR TEST ? DO NOT PUBLISH',handle,status:'DRAFT',tags:['aigen-component-integration-test'],productOptions:[{name:'Title',values:[{name:'Default Title'}]}],variants:[{sku:handle,price:'2050.00',taxable:false,inventoryPolicy:'CONTINUE',inventoryItem:{tracked:false},optionValues:[{optionName:'Title',name:'Default Title'}]}]}});
 if(data.productSet.userErrors.length)throw new Error(JSON.stringify(data.productSet.userErrors));id=data.productSet.product.id;
 fs.writeFileSync('.local/component-test-product.json',JSON.stringify({id,handle}));
 const selection={cpu:{id:198},gpu:{id:140},ram:{id:35},storage:{id:180},psu:{id:138},case:{id:1},motherboard:{id:123},cooler:{id:100}};
 const catalogue=await liveComponents();let preview=null;
 for(const ram of catalogue.ram.filter(r=>r.id!==35)){
  try{selection.ram={id:ram.id};preview=await previewBuild({productId:id,selection});break;}catch(error){if(!error.message.includes('Compatibility'))throw error;}
 }
 assert(preview,'No compatible alternative RAM could be verified');
 let result;
 for(let attempt=0;attempt<4;attempt++){
  try{result=await saveBuild({productId:id,selection,expectedPrice:preview.price,expectedUpdatedAt:preview.updatedAt});break;}
  catch(error){if(!/changed since|changed during/.test(error.message)||attempt===3)throw error;await new Promise(resolve=>setTimeout(resolve,1500));preview=await previewBuild({productId:id,selection});}
 }
 assert(result,'The product did not settle after Shopify creation');
 assert.equal(result.product.status,'DRAFT');assert.equal(result.product.variants.nodes[0].price,preview.price);assert.equal(result.product.buildConfiguration.jsonValue.selection.ram.id,selection.ram.id);
 const reopened=await buildEditor(id);assert.equal(reopened.selection.ram.id,selection.ram.id);
 await assert.rejects(saveBuild({productId:id,selection,expectedPrice:preview.price,expectedUpdatedAt:'2000-01-01T00:00:00Z'}),/changed since|changed during/);
 const saved=(await readCatalogue({id})).product;
 console.log(JSON.stringify({verified:true,source:'https://pctechguy.app',ramId:selection.ram.id,price:saved.variants.nodes[0].price,configurationPersisted:!!saved.buildConfiguration?.jsonValue,productStatus:saved.status,realProductsChanged:0,published:false}));
}finally{
 if(id){const current=(await readCatalogue({id})).product;if(current.handle!==handle||current.status!=='DRAFT'||!current.tags.includes('aigen-component-integration-test'))throw new Error('Test-product cleanup identity check failed');const result=await adminGraphql(DELETE,{input:{id}});assert.equal(result.productDelete.deletedProductId,id);console.log('Temporary unpublished test product removed.');}
}
