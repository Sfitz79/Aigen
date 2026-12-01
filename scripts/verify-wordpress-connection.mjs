import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {wordpressRequest} from '../src/lib/wordpress.js';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'aigen-wp-test-'));const file=path.join(dir,'connection.json');
const originalFetch=globalThis.fetch;
try {
 fs.writeFileSync(file,JSON.stringify({origin:'https://www.pctechguyonline.com',username:'test',applicationPassword:'fake password'}));
 let called=0;
 globalThis.fetch=async(url,options)=>{called++;assert.equal(url,'https://www.pctechguyonline.com/wp-json/wp/v2/users/me?context=edit');assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,'Basic '+Buffer.from('test:fakepassword').toString('base64'));return new Response(JSON.stringify({id:1}),{status:200,headers:{'content-type':'application/json'}})};
 assert.equal((await wordpressRequest('/wp/v2/users/me?context=edit',{connectionFile:file})).data.id,1);
 await assert.rejects(wordpressRequest('https://other.example/',{connectionFile:file}),/Unsupported/);
 fs.writeFileSync(file,JSON.stringify({origin:'http://other.example',username:'test',applicationPassword:'fake'}));
 await assert.rejects(wordpressRequest('/wp/v2/pages',{connectionFile:file}),/approved HTTPS/);
 assert.equal(called,1);console.log('PASS: WordPress credentials restricted to approved HTTPS origin, redirects refused, API paths validated.');
}finally{globalThis.fetch=originalFetch;fs.rmSync(dir,{recursive:true,force:true});}
