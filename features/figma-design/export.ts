import { z } from 'zod'
import {
  blueprintSchema,
  type Blueprint
} from '@/features/email/design-engine/blueprint'
import { drawBlueprint } from '@/features/email/design-engine/render'
import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'

function exportedLinks(html: string) {
  const links = new Set<string>()
  function visit(node: T.Node) {
    if ('tagName' in node && node.tagName === 'a') {
      const href = node.attrs.find((a) => a.name === 'href')?.value
      if (href && /^https:\/\//i.test(href)) links.add(href)
    }
    if ('childNodes' in node) for (const child of node.childNodes) visit(child)
  }
  visit(parse(html))
  return [...links]
}

/** Limit native commands to the already validated plan's owned image sources. */
export function plannedImageUrls(
  document: unknown,
  allowed: readonly string[]
) {
  if (!document) return [...allowed]
  const used = new Set<string>()
  function walk(value: unknown) {
    if (Array.isArray(value)) {
      value.forEach(walk)
      return
    }
    if (!value || typeof value !== 'object') return
    const item = value as Record<string, unknown>
    if (item.type === 'image' && typeof item.src === 'string')
      used.add(item.src)
    Object.values(item).forEach(walk)
  }
  walk(document)
  return [...new Set(allowed)].filter((url) => used.has(url))
}

/** Read actual saved native values; never pass the pre-Figma HTML off as an exported design. */
export function nativeExportCode(input: {
  tenantId: string
  frameId: string
  pageId: string
  allowedImages: string[]
  screenshots?: string[]
  artworkUrls?: Record<string, string>
}) {
  z.uuid().parse(input.tenantId)
  for (const id of [input.frameId, input.pageId, ...(input.screenshots ?? [])])
    z.string()
      .regex(/^\d+:\d+$/)
      .parse(id)
  return String.raw`const d=${JSON.stringify(input)};if(figma.root.getSharedPluginData('gros','tenant')!==d.tenantId)throw new Error('wrong_brand_file');const page=await figma.getNodeByIdAsync(d.pageId);await figma.setCurrentPageAsync(page);const root=await figma.getNodeByIdAsync(d.frameId);if(!root||root.type!=='FRAME')throw new Error('frame_missing');const bp=JSON.parse(root.getSharedPluginData('gros','blueprint')||'null');if(!bp)throw new Error('native_document_missing');
const hex=c=>'#'+[c.r,c.g,c.b].map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join('');const fill=n=>{const f=Array.isArray(n.fills)?n.fills.find(f=>f.type==='SOLID'&&f.visible!==false):null;return f?hex(f.color):null;};
function font(t,p){if(typeof t.fontName!=='object'||!t.fontName.family||typeof t.fontSize!=='number')throw new Error('mixed_text_requires_review');return {...p.font,family:t.fontName.family,size:t.fontSize,weight:/bold/i.test(t.fontName.style)?700:/medium/i.test(t.fontName.style)?500:400,lineHeight:t.lineHeight.unit==='PIXELS'?t.lineHeight.value:t.lineHeight.unit==='PERCENT'?t.fontSize*t.lineHeight.value/100:t.fontSize*1.5,letterSpacing:t.letterSpacing.unit==='PIXELS'?t.letterSpacing.value:t.fontSize*t.letterSpacing.value/100,transform:'none'};}
async function readItems(parent){const items=[];let bottom=0;for(const n of parent.children){if(!n.visible)throw new Error('hidden_design_part_requires_review');const row=n.getSharedPluginData('gros','row');if(row){const cols=[];for(const c of n.children){if(c.type!=='FRAME')throw new Error('unmanaged_column');const content=await readItems(c);cols.push({x:c.x,y:c.y,width:c.width,height:c.height,background:fill(c),radius:typeof c.cornerRadius==='number'?c.cornerRadius:0,border:null,items:content.items,bottom:Math.max(0,c.height-content.bottom)});}items.push({type:'row',gapBefore:n.y-bottom,height:n.height,keepOnPhone:JSON.parse(row).keepOnPhone,columns:cols});bottom=n.y+n.height;continue;}const meta=n.getSharedPluginData('gros','part');if(!meta)throw new Error('unmanaged_design_part');const p=JSON.parse(meta);p.x=n.x;p.width=n.width;p.height=n.height;p.gapBefore=n.y-bottom;
if(p.type==='text'){const original=p.runs.map(r=>r.text).join('');if(n.characters!==original)p.runs=[{text:n.characters}];p.font=font(n,p);p.color=fill(n)||p.color;p.align=n.textAlignHorizontal==='JUSTIFIED'?'justify':n.textAlignHorizontal.toLowerCase();p.lines=Math.max(1,Math.round(n.height/p.font.lineHeight));}
if(p.type==='button'){const t=n.children.find(c=>c.type==='TEXT');if(!t)throw new Error('button_label_missing');p.label=t.characters;p.font=font(t,p);p.color=fill(t)||p.color;p.background=fill(n);p.radius=typeof n.cornerRadius==='number'?n.cornerRadius:0;p.href=n.getSharedPluginData('gros','href')||null;p.lines=Math.max(1,Math.round(t.height/p.font.lineHeight));}
if(p.type==='image'&&n.getSharedPluginData('gros','artwork')){const url=d.artworkUrls?.[n.id];if(!url)throw Error('native_artwork_export_required');p.src=url;}
else if(p.type==='image'){const f=Array.isArray(n.fills)?n.fills.find(f=>f.type==='IMAGE'):null;const url=n.getSharedPluginData('gros','asset');if(!f||!d.allowedImages.includes(url)||f.imageHash!==n.getSharedPluginData('gros','imageHash'))throw new Error('changed_image_requires_hosted_export');p.src=url;p.radius=typeof n.cornerRadius==='number'?n.cornerRadius:0;if(f.scaleMode==='FIT'){const image=figma.getImageByHash(f.imageHash);const size=await image.getSizeAsync();const scale=Math.min(n.width/size.width,n.height/size.height);p.width=size.width*scale;p.height=size.height*scale;p.x=n.x+(n.width-p.width)/2;p.gapBefore=n.y+(n.height-p.height)/2-bottom;}}
if(p.type==='divider')p.color=fill(n)||p.color;items.push(p);bottom+=p.gapBefore+p.height;}
return {items,bottom};}
const sections=[];for(const outer of root.children){const chrome=outer.getSharedPluginData('gros','chrome');if(chrome){const url=d.artworkUrls?.[outer.id];if(!url)throw Error('native_artwork_export_required');sections.push({ordinal:sections.length+1,kind:chrome==='header'?'header':'footer',x:0,width:root.width,height:outer.height,gapBefore:0,background:fill(outer),around:bp.body,bottom:0,unsupported:null,items:[{type:'image',role:'photo',x:0,width:root.width,height:outer.height,gapBefore:0,src:url,alt:outer.findAllWithCriteria({types:['TEXT']}).map(t=>t.characters).join(' ').slice(0,400)||chrome,href:null,radius:0}]});if(chrome==='header')bp.margin.top=0;else bp.margin.bottom=0;continue;}if(outer.getSharedPluginData('gros','legal')){const base={type:'text',role:'footer_text',x:10,width:root.width-20,height:15,gapBefore:0,font:{family:'Inter',size:11,weight:400,lineHeight:15,italic:false,letterSpacing:0,transform:'none'},color:fill(outer.children.find(n=>n.type==='TEXT'))||'#333333',align:'center',lines:1};sections.push({ordinal:sections.length+1,kind:'footer',x:0,width:root.width,height:outer.height,gapBefore:0,background:fill(outer),around:bp.body,bottom:0,unsupported:null,items:[{...base,runs:[{text:'Your organisation',tag:'organization'}]},{...base,runs:[{text:'Mailing address',tag:'address'}]},{...base,runs:[{text:'Unsubscribe',tag:'unsubscribe'},{text:' · '},{text:'Preferences',tag:'preferences'},{text:' · '},{text:'View online',tag:'web_view'}]}]});continue;}const template=outer.getSharedPluginData('gros','section');if(!template)throw new Error('unmanaged_design_section');const inner=outer.children.find(n=>n.type==='FRAME');if(!inner)throw new Error('section_content_missing');const content=await readItems(inner);const s=JSON.parse(template);sections.push({...s,x:inner.x,width:inner.width,height:inner.height,gapBefore:inner.y,background:fill(inner),around:fill(outer)||bp.body,items:content.items,bottom:Math.max(0,inner.height-content.bottom)});}bp.width=root.width;bp.body=fill(root)||bp.body;bp.sections=sections.map((s,i)=>({...s,ordinal:i+1}));for(const id of d.screenshots||[]){const n=await figma.getNodeByIdAsync(id);await n.screenshot({scale:.8});}const allNativeText=root.findAllWithCriteria({types:['TEXT']});const accessibleHeading=allNativeText.filter(n=>typeof n.fontSize==='number'&&n.fontSize>=24).sort((a,b)=>b.fontSize-a.fontSize)[0]?.characters?.slice(0,300);const artworkText=allNativeText.filter(n=>{let p=n.parent;while(p&&p!==root){if(p.getSharedPluginData('gros','artwork'))return true;p=p.parent;}return false;}).map(n=>n.characters).join('\n');if(artworkText.length>60000)throw Error('native_artwork_copy_too_large');return {tenantId:d.tenantId,frameId:root.id,width:root.width,height:root.height,blueprint:bp,artworkText,accessibleHeading};`
}
export function nativeEmailResult(
  evidence: unknown,
  input: {
    tenantId: string
    frameId: string
    subject: string
    preview: string
    fileKey: string
  }
) {
  const read = z
    .object({
      tenantId: z.uuid(),
      frameId: z.string(),
      width: z.number(),
      height: z.number().positive(),
      blueprint: blueprintSchema,
      artworkText: z.string().max(60000).optional(),
      accessibleHeading: z.string().max(300).optional()
    })
    .parse(evidence)
  if (
    read.tenantId !== input.tenantId ||
    read.frameId !== input.frameId ||
    read.width !== 600
  )
    throw new Error('wrong_native_export')
  let html = drawBlueprint(read.blueprint, {
    mode: 'klaviyo',
    title: input.subject,
    preheader: input.preview
  })
  if (!/<h[1-6]\b/i.test(html) && read.accessibleHeading) {
    const title = read.accessibleHeading
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
    // A real native headline remains available to screen-reader heading navigation.
    // Clipping preserves the reference composition; mso-hide covers Outlook's layout engine.
    const heading =
      '<h1 style="position:absolute;width:1px;height:1px;padding:0;margin:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;mso-hide:all;font-size:22px;line-height:26px;color:#333333;background:#ffffff">' +
      title +
      '</h1>'
    html = html.replace(/(<body\b[^>]*>)/i, (match) => match + heading)
  }
  if (Buffer.byteLength(html) > 50000) throw new Error('native_email_too_large')
  return {
    draft: {
      subject: input.subject,
      preview: input.preview,
      html,
      links: exportedLinks(html)
    },
    blueprint: read.blueprint as Blueprint,
    artworkText: read.artworkText,
    figma: {
      fileKey: input.fileKey,
      frameId: input.frameId,
      url: `https://www.figma.com/design/${input.fileKey}?node-id=${input.frameId.replace(':', '-')}`
    }
  }
}
