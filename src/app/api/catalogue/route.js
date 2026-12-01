import { NextResponse } from 'next/server';
import { hasValidSession } from '@/lib/apiUtils';
import { readCatalogue, catalogueDrafts, saveCatalogueDraft, applyCatalogueDraft, addCatalogueImage, promoteCatalogueImage } from '@/lib/catalogue';
import {prepareCampaign,createProductAdvert} from '@/lib/catalogueCampaign';
import {buildEditor,previewBuild,saveBuild} from '@/lib/catalogueBuild';
import { generateCatalogueImage } from '@/lib/catalogueImage';

export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=120;
async function gate(request){
  if(!await hasValidSession(request))return NextResponse.json({ok:false,error:'Sign in to Aigen to manage the catalogue.'},{status:401});
  if(request.method!=='GET'){
    const origin=request.headers.get('origin');
    const allowed=new Set([new URL(request.url).origin,'https://aigen.pctechguy.app','https://studio.pctechguyonline.com']);
    if(!origin||!allowed.has(origin))return NextResponse.json({ok:false,error:'Open the catalogue inside Aigen before saving changes.'},{status:403});
  }
  return null;
}
export async function GET(request){
  const denied=await gate(request);if(denied)return denied;
  try{
    const url=new URL(request.url);
    if(url.searchParams.get('buildProductId'))return NextResponse.json({ok:true,...await buildEditor(url.searchParams.get('buildProductId'))});
    const data=await readCatalogue({after:url.searchParams.get('after'),search:url.searchParams.get('q')||'',collection:url.searchParams.get('collection'),id:url.searchParams.get('id')});
    const workbench=await catalogueDrafts();return NextResponse.json({ok:true,...data,drafts:Object.values(workbench.drafts),history:workbench.history.slice(0,20)});
  }catch(error){return NextResponse.json({ok:false,error:error.message},{status:502});}
}
export async function POST(request){
  const denied=await gate(request);if(denied)return denied;
  const body=await request.json().catch(()=>null);if(!body)return NextResponse.json({ok:false,error:'Enter a valid catalogue update.'},{status:400});
  try{
    if(body.action==='campaign')return NextResponse.json({ok:true,...await prepareCampaign(body)});
    if(body.action==='product-advert')return NextResponse.json({ok:true,...await createProductAdvert(body)});
    if(body.action==='build-preview')return NextResponse.json({ok:true,preview:await previewBuild(body)});
    if(body.action==='build-save')return NextResponse.json({ok:true,...await saveBuild(body)});
    if(body.action==='draft')return NextResponse.json({ok:true,draft:await saveCatalogueDraft(body.product)});
    if(body.action==='apply')return NextResponse.json({ok:true,...await applyCatalogueDraft(body.draftKey)});
    if(body.action==='image')return NextResponse.json({ok:true,product:await addCatalogueImage(body)});
    if(body.action==='main-image')return NextResponse.json({ok:true,...await promoteCatalogueImage(body)});
    if(body.action==='generate-image')return NextResponse.json({ok:true,...await generateCatalogueImage(body)});
    return NextResponse.json({ok:false,error:'Unknown catalogue action.'},{status:400});
  }catch(error){return NextResponse.json({ok:false,error:error.message},{status:400});}
}
