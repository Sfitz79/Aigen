import {wordpressRequest} from '../src/lib/wordpress.js';
const command=process.argv[2]||'status';
try {
 if(command==='status'){
 const me=await wordpressRequest('/wp/v2/users/me?context=edit');
 const pages=await wordpressRequest('/wp/v2/pages?context=edit&per_page=1');
 console.log(JSON.stringify({ok:true,site:'https://www.pctechguyonline.com',user:{id:me.data.id,name:me.data.name,roles:me.data.roles},canEditPages:!!me.data.capabilities?.edit_pages,canPublishPages:!!me.data.capabilities?.publish_pages,pagesTotal:pages.total,checkedAt:new Date().toISOString()},null,2));
 }else if(command==='pages'){
 console.log(JSON.stringify((await wordpressRequest('/wp/v2/pages?context=edit&per_page=100')).data.map(p=>({id:p.id,status:p.status,title:p.title.rendered,link:p.link})),null,2));
 }else throw Error('Use status or pages. Writes must use wordpressRequest with a reviewed payload.');
}catch(e){console.error(e.message);process.exitCode=1;}
