import fs from 'node:fs';
import { dataFile } from './config';
export async function wordpressRequest(resource, {method='GET',body,connectionFile=dataFile('wordpress-connection.json')}={}) {
 const c=JSON.parse(fs.readFileSync(connectionFile,'utf8').replace(/^\uFEFF/,''));
 const origin=new URL(c.origin);
 if(origin.protocol!=='https:'||origin.hostname!=='www.pctechguyonline.com')throw Error('WordPress origin is not the approved HTTPS website');
 if(!/^\/(?:wp\/v2|wc\/v3)\/[a-z0-9/_-]+(?:\?[^#]*)?$/i.test(resource))throw Error('Unsupported WordPress API resource');
 const r=await fetch(origin.origin+'/wp-json'+resource,{method,redirect:'error',signal:AbortSignal.timeout(25000),headers:{Authorization:'Basic '+Buffer.from(c.username+':'+c.applicationPassword.replace(/\s/g,'')).toString('base64'),Accept:'application/json',...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const data=await r.json();if(!r.ok)throw Error(`WordPress HTTP ${r.status}: ${data.code||'request_failed'} ${data.message||''}`);
 return {status:r.status,total:r.headers.get('x-wp-total'),data};
}
