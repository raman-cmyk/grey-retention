import { createHash } from 'node:crypto'
import { z } from 'zod'
export function originalReferenceCode(input: {
  tenantId: string
  jobId: string
  pageId: string
  referenceId: string
  subject: string
  sourceHtml: string
  imageNodeId?: string
}) {
  z.uuid().parse(input.tenantId)
  z.uuid().parse(input.jobId)
  z.uuid().parse(input.referenceId)
  const d = {
    ...input,
    sourceHtml: undefined,
    digest: createHash('sha256').update(input.sourceHtml).digest('hex')
  }
  return String.raw`const d=${JSON.stringify(d)};if(figma.root.getSharedPluginData('gros','tenant')!==d.tenantId)throw new Error('wrong_brand_file');const page=await figma.getNodeByIdAsync(d.pageId);await figma.setCurrentPageAsync(page);const previous=page.children.find(n=>n.getSharedPluginData('gros','referenceJob')===d.jobId);if(previous)return {boardId:previous.id,existing:true,createdNodeIds:[]};await figma.loadFontAsync({family:'Inter',style:'Regular'});const ids=[],right=page.children.reduce((x,n)=>Math.max(x,n.x+n.width),0);const board=figma.createFrame();ids.push(board.id);page.appendChild(board);board.name='Source campaign / '+d.subject;board.layoutMode='VERTICAL';board.resize(720,100);board.primaryAxisSizingMode='AUTO';board.counterAxisSizingMode='FIXED';board.paddingTop=32;board.paddingBottom=32;board.paddingLeft=32;board.paddingRight=32;board.itemSpacing=24;board.x=right+100;board.y=120;for(const [value,size]of [['Selected campaign reference',24],[d.subject,20],['Reference: '+d.referenceId+'\nDesign job: '+d.jobId+'\nSource digest: '+d.digest,12]]){const n=figma.createText();ids.push(n.id);n.fontName={family:'Inter',style:'Regular'};n.fontSize=size;n.resize(656,1);n.textAutoResize='HEIGHT';n.characters=value;board.appendChild(n);}if(d.imageNodeId){const source=await figma.getNodeByIdAsync(d.imageNodeId);if(!source)throw new Error('reference_image_missing');const n=source.clone();ids.push(n.id);board.appendChild(n);const aspect=n.height/n.width;n.resize(656,Math.max(1,656*aspect));}else{const n=figma.createText();ids.push(n.id);n.fontName={family:'Inter',style:'Regular'};n.fontSize=13;n.resize(656,1);n.textAutoResize='HEIGHT';n.characters='The measured reference structure is retained on this page. The original bitmap was unavailable to this worker; review the original in GROS.';board.appendChild(n);}board.setSharedPluginData('gros','referenceJob',d.jobId);board.setSharedPluginData('gros','referenceId',d.referenceId);board.setSharedPluginData('gros','sourceDigest',d.digest);return {boardId:board.id,createdNodeIds:ids};`
}
