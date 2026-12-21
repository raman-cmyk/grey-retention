import { createHash } from 'node:crypto'
import { z } from 'zod'
const assetSchema = z.strictObject({
  id: z.string().min(1).max(100),
  kind: z.enum(['logo', 'product', 'brand_photo', 'cutout']),
  label: z.string().max(300),
  url: z.url().max(3000),
  active: z.boolean(),
  details: z.record(z.string(), z.json()).default({})
})
export const brandArchiveSchema = z.strictObject({
  tenantId: z.uuid(),
  name: z.string().min(1).max(120),
  assets: z.array(assetSchema).max(10000),
  knowledge: z.record(z.string(), z.json())
})
export type BrandArchive = z.infer<typeof brandArchiveSchema>
export function archiveRevision(input: BrandArchive) {
  return createHash('sha256')
    .update(JSON.stringify(brandArchiveSchema.parse(input)))
    .digest('hex')
}
export function archiveUrls(input: BrandArchive) {
  return [...new Set(input.assets.map((a) => a.url))]
}
/** Related asset records are retained even when several point at one uploaded image. */
export function archiveCanvasCode(
  input: BrandArchive,
  cache: Record<string, { nodeId: string }>,
  offset = 0,
  limit = 12
) {
  const archive = brandArchiveSchema.parse(input),
    revision = archiveRevision(archive),
    urls = archiveUrls(archive),
    batch = urls.slice(offset, offset + limit)
  const entries = batch.map((url, i) => ({
    url,
    index: offset + i,
    key: createHash('sha256').update(url).digest('hex'),
    nodeId: cache[url]?.nodeId ?? null,
    records: archive.assets.filter((a) => a.url === url)
  }))
  return String.raw`const d=${JSON.stringify({ tenantId: archive.tenantId, name: archive.name, revision, entries, total: urls.length, records: archive.assets.length })};
if(figma.root.getSharedPluginData('gros','tenant')!==d.tenantId)throw new Error('wrong_brand_file');
const createdNodeIds=[],mutatedNodeIds=[];let page=figma.root.children.find(p=>p.name==='04 Brand Assets');if(!page){page=figma.createPage();page.name='04 Brand Assets';createdNodeIds.push(page.id);}await figma.setCurrentPageAsync(page);await figma.loadFontAsync({family:'Inter',style:'Regular'});
for(const a of d.entries){let card=page.children.find(n=>n.getSharedPluginData('gros','assetKey')===a.key);if(card&&card.getSharedPluginData('gros','revision')===JSON.stringify(a.records))continue;if(!card){card=figma.createFrame();createdNodeIds.push(card.id);page.appendChild(card);}else mutatedNodeIds.push(card.id);card.name=a.records[0].kind+' / '+a.records[0].label;card.resize(300,280);card.x=120+(a.index%4)*340;card.y=120+Math.floor(a.index/4)*480;card.fills=[{type:'SOLID',color:{r:.98,g:.97,b:.94}}];card.setSharedPluginData('gros','assetKey',a.key);card.setSharedPluginData('gros','records',JSON.stringify(a.records));card.setSharedPluginData('gros','source',a.url);
const original=a.nodeId?await figma.getNodeByIdAsync(a.nodeId):null;let source=null;if(original&&(original.type==='FRAME'||original.type==='RECTANGLE')){let ancestor=original;while(ancestor.parent&&ancestor.type!=='PAGE')ancestor=ancestor.parent;if(ancestor.id!==page.id)throw Error('asset_source_outside_brand_archive');source=original;if(source.parent!==card){source=original.clone();createdNodeIds.push(source.id);}}if(source&&'resize' in source){card.appendChild(source);source.resize(268,190);source.x=16;source.y=12;if('fills' in source&&Array.isArray(source.fills))source.fills=source.fills.map(f=>f.type==='IMAGE'?{...f,scaleMode:'FIT'}:f);mutatedNodeIds.push(source.id);}let label=card.children.find(n=>n.type==='TEXT');if(!label){label=figma.createText();createdNodeIds.push(label.id);}else mutatedNodeIds.push(label.id);label.fontName={family:'Inter',style:'Regular'};label.fontSize=13;label.resize(268,1);label.textAutoResize='HEIGHT';label.characters=(source?'':'Image unavailable — ')+a.records.slice(0,3).map(r=>r.kind+': '+r.label.slice(0,70)+(r.active?'':' (archived)')).join('\n')+(a.records.length>3?'\nAdditional records: '+(a.records.length-3):'');card.appendChild(label);label.x=16;label.y=214;card.resize(300,Math.max(280,label.y+label.height+16));card.setSharedPluginData('gros','revision',JSON.stringify(a.records));}
page.setSharedPluginData('gros','archiveRevision',d.revision);page.setSharedPluginData('gros','assetRecordCount',String(d.records));page.setSharedPluginData('gros','uniqueImageCount',String(d.total));mutatedNodeIds.push(page.id);return {pageId:page.id,revision:d.revision,processed:d.entries.length,records:d.records,total:d.total,createdNodeIds,mutatedNodeIds};`
}
export function knowledgeParts(input: BrandArchive) {
  const archive = brandArchiveSchema.parse(input)
  return Object.keys(archive.knowledge)
    .sort()
    .flatMap((key) => {
      const value = JSON.stringify(archive.knowledge[key], null, 2)
      const chunks = []
      for (let chunk = 0; chunk * 6000 < value.length; chunk++)
        chunks.push({
          key,
          chunk,
          text: value.slice(chunk * 6000, (chunk + 1) * 6000),
          id: createHash('sha256')
            .update(key + ':' + chunk + ':' + value)
            .digest('hex')
        })
      return chunks
    })
}
export function knowledgeCanvasCode(
  input: BrandArchive,
  offset = 0,
  limit = 4
) {
  const archive = brandArchiveSchema.parse(input),
    chunks = knowledgeParts(archive).slice(offset, offset + limit)
  return String.raw`const d=${JSON.stringify({ tenantId: archive.tenantId, chunks })};if(figma.root.getSharedPluginData('gros','tenant')!==d.tenantId)throw new Error('wrong_brand_file');const page=figma.root.children.find(p=>p.name==='01 Brand Guidelines');await figma.setCurrentPageAsync(page);await figma.loadFontAsync({family:'Inter',style:'Regular'});const createdNodeIds=[],boards=[];for(const chunk of d.chunks){const old=page.children.find(n=>n.getSharedPluginData('gros','knowledgeKey')===chunk.id);if(old){boards.push(old.id);continue;}const right=page.children.reduce((x,n)=>Math.max(x,n.x+n.width),0);const board=figma.createFrame();board.name=chunk.key+' / '+(chunk.chunk+1);board.layoutMode='VERTICAL';board.resize(860,100);board.primaryAxisSizingMode='AUTO';board.counterAxisSizingMode='FIXED';board.paddingTop=32;board.paddingBottom=32;board.paddingLeft=32;board.paddingRight=32;board.itemSpacing=24;page.appendChild(board);board.x=right+80;board.y=120;createdNodeIds.push(board.id);for(const [text,size]of [[chunk.key+' · part '+(chunk.chunk+1),28],[chunk.text,14]]){const n=figma.createText();createdNodeIds.push(n.id);n.fontName={family:'Inter',style:'Regular'};n.fontSize=size;n.resize(796,1);n.textAutoResize='HEIGHT';n.characters=text;board.appendChild(n);}board.setSharedPluginData('gros','knowledgeKey',chunk.id);boards.push(board.id);}return {boards,processed:d.chunks.length,createdNodeIds};`
}
