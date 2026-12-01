export const CATALOGUE_HANDOFF_KEY='pctg.catalogue.handoff';
export function saveCatalogueHandoff(target,payload,storage=globalThis.sessionStorage){
 if(!['marketing','advert','editImage'].includes(target))throw new Error('Unknown catalogue destination.');
 storage.setItem(CATALOGUE_HANDOFF_KEY,JSON.stringify({target,payload,createdAt:Date.now()}));
}
export function takeCatalogueHandoff(target,storage=globalThis.sessionStorage){
 const raw=storage.getItem(CATALOGUE_HANDOFF_KEY);if(!raw)return null;
 let data;try{data=JSON.parse(raw);}catch{storage.removeItem(CATALOGUE_HANDOFF_KEY);return null;}
 if(!data?.createdAt||Date.now()-data.createdAt>30*60*1000){storage.removeItem(CATALOGUE_HANDOFF_KEY);return null;}
 if(data.target!==target)return null;
 storage.removeItem(CATALOGUE_HANDOFF_KEY);return data.payload;
}
