import { z } from 'zod'
const nativeId = z.string().regex(/^\d+:\d+$/)
/** Reads saved native values; graphics capture uses a temporary clone so original layers never become hidden. */
export function nativeHybridCaptureCode(input: {
  tenantId: string
  jobId: string
  pageId: string
  rootId: string
  sectionNodeId: string
  hideElementIds?: string[]
}) {
  z.object({
    tenantId: z.uuid(),
    jobId: z.uuid(),
    pageId: nativeId,
    rootId: nativeId,
    sectionNodeId: nativeId,
    hideElementIds: z.array(z.string().min(1).max(150)).max(300).optional()
  })
    .strict()
    .parse(input)
  return `const d=${JSON.stringify(input)};if(figma.root.getSharedPluginData('gros','tenant')!==d.tenantId)throw Error('wrong_brand_file');const page=await figma.getNodeByIdAsync(d.pageId);await figma.setCurrentPageAsync(page);const root=await figma.getNodeByIdAsync(d.rootId),section=await figma.getNodeByIdAsync(d.sectionNodeId);if(!root||root.getSharedPluginData('gros','cloneJob')!==d.jobId||!section||section.parent.id!==root.id)throw Error('clone_export_binding_changed');
const hex=c=>'#'+[c.r,c.g,c.b].map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join('');const box=n=>({x:n.x,y:n.y,width:n.width,height:n.height});const solid=n=>Array.isArray(n.fills)&&n.fills.length===1&&n.fills[0].type==='SOLID'&&(n.fills[0].opacity??1)===1?hex(n.fills[0].color):null;
const layers=section.children.map(n=>{const base={nodeId:n.id,id:n.getSharedPluginData('gros','elementId'),role:n.getSharedPluginData('gros','role'),box:box(n),rotation:-n.rotation,visible:n.visible,link:n.getSharedPluginData('gros','link')||null,alt:n.getSharedPluginData('gros','alt'),flag:n.getSharedPluginData('gros','flag')||null,type:n.type,asset:n.getSharedPluginData('gros','asset')||null,imageHashes:Array.isArray(n.fills)?n.fills.filter(f=>f.type==='IMAGE').map(f=>f.imageHash):[]};if(n.type!=='TEXT')return base;const runs=n.getStyledTextSegments(['fontName','fontSize','fills','lineHeight','letterSpacing','textDecoration']).map(r=>({text:r.characters,family:r.fontName.family,style:r.fontName.style,size:r.fontSize,decoration:r.textDecoration==='STRIKETHROUGH'?'line-through':'none',colour:Array.isArray(r.fills)&&r.fills.length===1&&r.fills[0].type==='SOLID'?hex(r.fills[0].color):null,lineHeight:r.lineHeight.unit==='PIXELS'?r.lineHeight.value:null,letterSpacing:r.letterSpacing.unit==='PIXELS'?r.letterSpacing.value:null}));return {...base,text:n.characters,align:n.textAlignHorizontal.toLowerCase().replace('justified','justify'),runs,solidText:solid(n)!==null,effects:n.effects.length};});
if(d.hideElementIds){const requested=new Set(d.hideElementIds);if(layers.filter(l=>requested.has(l.id)&&l.type==='TEXT').length!==requested.size)throw Error('clone_export_unknown_live_text');const copy=section.clone();page.appendChild(copy);copy.name='GROS temporary export / '+d.jobId;copy.x=-30000;copy.y=-30000;const createdNodeIds=[copy.id];try{for(const n of copy.children)if(requested.has(n.getSharedPluginData('gros','elementId')))n.visible=false;await copy.screenshot({scale:2,format:'png'});}finally{copy.remove();}return {sectionId:section.id,width:section.width,height:section.height,layers,background:solid(section),createdNodeIds,temporaryNodesRemoved:true};}
await section.screenshot({scale:2,format:'png'});return {sectionId:section.id,width:section.width,height:section.height,layers,background:solid(section),createdNodeIds:[]};`
}
