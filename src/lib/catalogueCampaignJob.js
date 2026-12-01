import {readCatalogue} from './catalogue.js';
import {prepareCampaign,createProductAdvert} from './catalogueCampaign.js';
import {primeInbox,readInbox,queueDraft,updateDraftMedia,flushInbox} from './bossInbox.js';
const londonDay=date=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(date));
export function advertPreparedToday(drafts,now=Date.now()){return drafts.find(d=>d.kind==='product-advert'&&d.createdAt&&londonDay(d.createdAt)===londonDay(now));}
export async function runDailyProductAdvert(){
 await primeInbox();const existing=advertPreparedToday(readInbox());
 if(existing)return {status:'ok',prepared:0,note:'Today’s product advert is already prepared in Marketing Drafts.',draftId:existing.id,assetUrl:existing.imageUrl};
 const page=await readCatalogue({search:'status:active'});const candidates=page.products.nodes.filter(p=>p.status==='ACTIVE'&&p.onlineStoreUrl&&p.variants.nodes.length===1&&p.media.nodes.some(m=>m.image?.url)&&!p.tags.some(t=>/pricing-review-required|catalogue-image-review-required|restricted/i.test(t)));
 const reasons=[];
 for(const product of candidates.slice(0,12)){
  const variant=product.variants.nodes[0];
  try{
   const campaign=await prepareCampaign({productId:product.id,variantId:variant.id});if(!campaign.product.available){reasons.push(product.handle+': unavailable for purchase');continue;}
   const advert=await createProductAdvert({productId:product.id,variantId:variant.id});
   const draft=queueDraft({kind:'product-advert',topic:product.title,message:advert.caption,platforms:['facebook-page','instagram','threads'],catalogueProduct:advert.product,note:'CPU-rendered product advert. Review the existing product photograph, complete price and purchase link before approving. Native product tags are attempted only where the connected shop supports an exact match.'});
   const media=updateDraftMedia(draft.id,{imageUrl:advert.url,videoUrl:''});if(media?.error)throw new Error(media.error);
   const persisted=await flushInbox();if(!persisted?.ok)throw new Error('The product advert could not be saved to the durable review queue.');
   return {status:'ok',prepared:1,draftId:draft.id,assetUrl:advert.url,productId:product.id,note:'A tangible product image advert, caption and exact-configuration purchase link are ready in Marketing Drafts. Nothing has been published.'};
  }catch(error){reasons.push(product.handle+': '+error.message);}
 }
 return {status:'blocked',prepared:0,note:'No verified purchasable product could be prepared for marketing. '+(reasons.slice(0,3).join('; ')||'Products need a public listing, current availability and a reviewed photo.')};
}
