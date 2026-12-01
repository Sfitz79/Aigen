import {runGenieTool,GENIE_TOOLS} from '../src/lib/genieTools.js';
const status=await runGenieTool('wordpress_status',{});
if(!status.ok||!status.canEditPages)throw Error(JSON.stringify(status));
const pages=await runGenieTool('wordpress_pages',{});
if(!pages.ok||!Array.isArray(pages.pages))throw Error('Page read failed');
console.log(JSON.stringify({tools:GENIE_TOOLS.filter(t=>t.name.startsWith('wordpress_')).map(t=>t.name),status,pagesRead:pages.pages.length}));
