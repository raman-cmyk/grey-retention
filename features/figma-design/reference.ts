import { artworkDrawCode, checkArtworks, type Artwork } from './artwork'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import {
  blueprintSchema,
  type Blueprint,
  type Item
} from '@/features/email/design-engine/blueprint'
import { swapBrand, type SwapInput } from '@/features/email/design-engine/swap'
import { isBare } from '@/features/email/design-engine/stored'
import {
  workspaceRevision,
  workspaceSchema,
  type BrandWorkspace
} from './workspace'

export type ReferenceDesign = {
  tenantId: string
  jobId: string
  referenceId: string
  referenceRevision: string
  brandRevision: string
  blueprint: Blueprint
  structure: Blueprint
  assetUrls: string[]
  assetNodes?: Record<string, string>
  artworks?: Artwork[]
  exactLayout?: boolean
}
/** Use GROS's existing fact/offer/word/brand swap; competitor assets and copy never enter output. */
export function referenceDesign(
  workspace: BrandWorkspace,
  jobId: string,
  referenceId: string,
  input: Omit<SwapInput, 'cropper' | 'keepLook'>
): ReferenceDesign {
  const brand = workspaceSchema.parse(workspace)
  z.uuid().parse(jobId)
  z.uuid().parse(referenceId)
  const source = blueprintSchema.parse(input.source)
  if (!isBare(source)) throw new Error('bare_reference_required')
  if (source.sections.some((s) => s.unsupported))
    throw new Error('unsupported_reference_section')
  if (input.brand.name !== brand.name || input.brand.site !== brand.site)
    throw new Error('wrong_brand_context')
  const result = swapBrand({
    ...input,
    source,
    keepLook: false,
    // Native image fills crop to the layout's box; no browser image tool is required.
    cropper: (photo, width, height) => ({ ...photo, width, height })
  })
  if (!result.ok) throw new Error(result.error)
  if (result.blocked.size)
    throw new Error(
      'reference_content_missing: ' + [...result.blocked.keys()].join(',')
    )
  const assetUrls = new Set<string>()
  const structureItems = (items: Item[]): Item[] =>
    items.map((p) => {
      if (p.type === 'row')
        return {
          ...p,
          columns: p.columns.map((c) => ({
            ...c,
            items: structureItems(c.items)
          }))
        }
      if (p.type === 'text')
        return { ...p, runs: [{ text: p.role.replaceAll('_', ' ') }] }
      if (p.type === 'image')
        return { ...p, src: null, href: null, alt: p.role.replaceAll('_', ' ') }
      if (p.type === 'button')
        return { ...p, label: 'Call to action', href: null }
      return p
    })
  function assets(items: Item[]) {
    for (const p of items) {
      if (p.type === 'row') for (const c of p.columns) assets(c.items)
      else if (p.type === 'image' && p.src) {
        const u = new URL(p.src)
        if (u.protocol !== 'https:' || u.username || u.password)
          throw new Error('https_brand_asset_required')
        assetUrls.add(p.src)
      }
    }
  }
  result.target.sections.forEach((s) => assets(s.items))
  return {
    tenantId: brand.tenantId,
    jobId,
    referenceId,
    referenceRevision: createHash('sha256')
      .update(JSON.stringify(source))
      .digest('hex'),
    brandRevision: workspaceRevision(brand),
    blueprint: result.target,
    structure: {
      ...source,
      sections: source.sections.map((s) => ({
        ...s,
        unsupported: null,
        items: structureItems(s.items)
      }))
    },
    assetUrls: [...assetUrls]
  }
}

/** A full locked planned document, including every section and copy field. */
export function documentDesign(
  workspace: BrandWorkspace,
  jobId: string,
  referenceId: string,
  document: unknown,
  source: unknown
): ReferenceDesign {
  const w = workspaceSchema.parse(workspace)
  z.uuid().parse(jobId)
  z.uuid().parse(referenceId)
  const blueprint = blueprintSchema.parse(document),
    structure = blueprintSchema.parse(source),
    assetUrls = new Set<string>()
  function walk(items: Item[]) {
    for (const p of items)
      if (p.type === 'row') {
        for (const c of p.columns) walk(c.items)
      } else if (p.type === 'image' && p.src) {
        const url = new URL(p.src)
        if (url.protocol !== 'https:')
          throw new Error('https_brand_asset_required')
        assetUrls.add(p.src)
      }
  }
  blueprint.sections.forEach((s) => walk(s.items))
  return {
    tenantId: w.tenantId,
    jobId,
    referenceId,
    brandRevision: workspaceRevision(w),
    referenceRevision: createHash('sha256')
      .update(JSON.stringify(structure))
      .digest('hex'),
    blueprint,
    structure,
    assetUrls: [...assetUrls]
  }
}

/** Render a checked GROS blueprint into actual editable native text/frames/image fills. */
export function referenceCanvasCode(
  design: ReferenceDesign,
  pageId: string,
  mode: 'reference' | 'campaign'
) {
  z.string()
    .regex(/^\d+:\d+$/)
    .parse(pageId)
  const bp = blueprintSchema.parse(
    mode === 'reference' ? design.structure : design.blueprint
  )
  const artworks =
    mode === 'campaign'
      ? checkArtworks(bp, design.artworks, design.assetUrls)
      : []
  const d = {
    ...design,
    artworks,
    blueprint: bp,
    structure: undefined,
    pageId,
    mode
  }
  const assetStrings: string[] = [],
    assetIndexes = new Map<string, number>(),
    fonts: unknown[] = [],
    fontIndexes = new Map<string, number>(),
    keys: string[] = [],
    keyIndexes = new Map<string, number>()
  function pack(value: unknown, key = ''): unknown {
    if (typeof value === 'string' && value.startsWith('https://')) {
      if (!assetIndexes.has(value)) {
        assetIndexes.set(value, assetStrings.length)
        assetStrings.push(value)
      }
      return { $a: assetIndexes.get(value) }
    }
    if (key === 'font' && value && typeof value === 'object') {
      const signature = JSON.stringify(value)
      if (!fontIndexes.has(signature)) {
        fontIndexes.set(signature, fonts.length)
        fonts.push(value)
      }
      return { $f: fontIndexes.get(signature) }
    }
    if (Array.isArray(value)) return value.map((v) => pack(v))
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => {
          if (k.startsWith('https://')) {
            if (!assetIndexes.has(k)) {
              assetIndexes.set(k, assetStrings.length)
              assetStrings.push(k)
            }
            return ['$' + assetIndexes.get(k)!.toString(36), pack(v, k)]
          }
          if (!keyIndexes.has(k)) {
            keyIndexes.set(k, keys.length)
            keys.push(k)
          }
          return [keyIndexes.get(k)!.toString(36), pack(v, k)]
        })
      )
    return value
  }
  const packed = JSON.stringify(pack(d))
  const code = String.raw`const d=(()=>{const strings=${JSON.stringify(assetStrings)},fonts=${JSON.stringify(fonts)},keys=${JSON.stringify(keys)};const hydrate=v=>{if(!v||typeof v!=='object')return v;if(Object.keys(v).length===1&&Number.isInteger(v.$a))return strings[v.$a];if(Object.keys(v).length===1&&Number.isInteger(v.$f))return fonts[v.$f];if(Array.isArray(v))return v.map(hydrate);return Object.fromEntries(Object.entries(v).map(([k,x])=>[k.startsWith('$')?strings[parseInt(k.slice(1),36)]:keys[parseInt(k,36)],hydrate(x)]));};return hydrate(${packed});})();
if(figma.root.getSharedPluginData('gros','tenant')!==d.tenantId)throw new Error('wrong_brand_file');
const page=await figma.getNodeByIdAsync(d.pageId);if(!page||page.type!=='PAGE')throw new Error('page_missing');await figma.setCurrentPageAsync(page);
const key=d.mode+':'+d.jobId;const prior=page.children.filter(n=>n.getSharedPluginData('gros','job')===key);
if(prior.length){if(prior.length!==(d.mode==='reference'?1:2)||prior.some(n=>n.getSharedPluginData('gros','complete')!=='yes'||n.getSharedPluginData('gros','brandRevision')!==d.brandRevision||n.getSharedPluginData('gros','referenceRevision')!==d.referenceRevision))throw new Error('partial_write_requires_reconciliation');return {jobId:d.jobId,existing:true,frames:prior.map(n=>({id:n.id,width:n.width,height:n.height})),createdNodeIds:[],missingAssets:JSON.parse(prior[0].getSharedPluginData('gros','missing')||'[]')};}
const createdNodeIds=[],missingAssets=[],fontFallbacks=[],fontMap=new Map(),imageMap=new Map();
const color=hex=>({r:parseInt(hex.slice(1,3),16)/255,g:parseInt(hex.slice(3,5),16)/255,b:parseInt(hex.slice(5,7),16)/255});const paint=hex=>hex?[{type:'SOLID',color:color(hex)}]:[];
const track=n=>(createdNodeIds.push(n.id),n);
const collect=items=>{for(const p of items)if(p.type==='row')p.columns.forEach(c=>collect(c.items));else if(p.font){const family=p.font.family.split(',')[0].trim();fontMap.set(family+'|'+p.font.weight,{family,style:p.font.weight>=600?'Bold':'Regular'});}};d.blueprint.sections.forEach(s=>collect(s.items));
for(const a of d.artworks)for(const l of a.layers)if(l.type==='text')for(const f of [l.font,...(l.runs||[]).map(r=>r.font)]){const family=f.family.split(',')[0].trim();fontMap.set(family+'|'+f.weight+'|'+f.italic,{family,style:f.italic?(f.weight>=600?'Bold Italic':'Italic'):(f.weight>=600?'Bold':'Regular')});}
await figma.loadFontAsync({family:'Inter',style:'Regular'});
for(const [key,font] of fontMap){try{await figma.loadFontAsync(font);}catch{fontFallbacks.push(font);fontMap.set(key,{family:'Inter',style:'Regular'});}}
if(d.mode==='campaign')for(const url of d.assetUrls){const id=d.assetNodes?.[url];const n=id?await figma.getNodeByIdAsync(id):null;const fill=n&&'fills' in n&&Array.isArray(n.fills)?n.fills.find(f=>f.type==='IMAGE'&&f.imageHash):null;if(fill)imageMap.set(url,fill.imageHash);else missingAssets.push(url);}
const frame=(parent,name,width,fill)=>{const n=track(figma.createFrame());n.name=name;n.resize(Math.max(1,width),1);n.fills=paint(fill);n.clipsContent=false;parent.appendChild(n);return n;};
function font(p){return fontMap.get(p.font.family.split(',')[0].trim()+'|'+p.font.weight)||{family:'Inter',style:'Regular'};}
function label(parent,value,p,width,mobile){const n=track(figma.createText());n.name=p.role||'Text';n.fontName=font(p);n.fontSize=mobile?Math.max(p.role==='headline'?24:p.role==='subheadline'?20:['footer_text','legal','eyebrow','logo','price'].includes(p.role)?11:14,p.font.size*Math.min(1,width/Math.max(1,p.width))):p.font.size;n.lineHeight={unit:'PIXELS',value:Math.max(n.fontSize*1.2,p.font.lineHeight*(n.fontSize/p.font.size))};n.letterSpacing={unit:'PIXELS',value:p.font.letterSpacing};n.fills=paint(p.color);n.textAlignHorizontal=p.align==='justify'?'JUSTIFIED':(p.align||'center').toUpperCase();n.resize(Math.max(1,width),1);n.textAutoResize='HEIGHT';if(p.runs?.length===1&&p.runs[0].strike)n.textDecoration='STRIKETHROUGH';n.characters=p.font.transform==='uppercase'?value.toUpperCase():p.font.transform==='lowercase'?value.toLowerCase():value;parent.appendChild(n);return n;}
${artworkDrawCode}
function items(parent,list,baseWidth,width,mobile,prefix){const scale=width/baseWidth;let cursor=0;
for(const [index,p] of list.entries()){const path=prefix+'.i'+index;cursor+=Math.max(0,p.gapBefore)*scale;
if(p.type==='row'){
const keepOnPhone=p.keepOnPhone||(d.exactLayout&&d.artworks.some(a=>a.path.startsWith(path+'.c')));const row=frame(parent,'Columns',width,null);row.setSharedPluginData('gros','row',JSON.stringify({keepOnPhone}));row.y=cursor;let bottom=0;
if(mobile&&!keepOnPhone){let y=0;for(const [ci,c] of p.columns.entries()){const cw=Math.max(1,width-40),col=frame(row,'Column',cw,c.background);col.x=20;col.y=y;col.cornerRadius=c.radius;const h=items(col,c.items,c.width,cw,mobile,path+'.c'+ci)+Math.max(0,c.bottom)*scale;col.resize(cw,Math.max(1,h));y+=h+20;}bottom=y;}
else for(const [ci,c] of p.columns.entries()){const cw=Math.max(1,c.width*scale),col=frame(row,'Column',cw,c.background);col.x=c.x*scale;col.y=c.y*scale;col.cornerRadius=c.radius;let h=items(col,c.items,c.width,cw,mobile,path+'.c'+ci)+Math.max(0,c.bottom)*scale;if(d.exactLayout&&d.mode==='campaign'&&!mobile){if(h>c.height*scale+2)throw new Error('exact_clone_column_overflow');h=c.height*scale;}col.resize(cw,Math.max(1,h));bottom=Math.max(bottom,col.y+h);}
if(d.exactLayout&&d.mode==='campaign'&&!mobile){if(bottom>p.height*scale+2)throw new Error('exact_clone_row_overflow');bottom=p.height*scale;}row.resize(width,Math.max(1,bottom));cursor+=bottom;continue;}
const x=Math.max(0,p.x*scale);let w=Math.max(1,Math.min(p.width*scale,width-x));if(p.type==='button'&&mobile)w=Math.min(width-x,Math.max(220,w));let n;
if(p.type==='text'){n=label(parent,p.runs.map(r=>r.text).join(''),p,w,mobile);}
if(p.type==='button'){n=frame(parent,p.role,w,p.background);n.cornerRadius=p.radius;const t=label(n,p.label,{...p,align:'center'},Math.max(1,w-24),mobile);t.x=12;t.y=12;n.resize(w,Math.max(p.height*scale,t.height+24));n.setSharedPluginData('gros','href',p.href||'');}
if(p.type==='image'&&d.artworks.some(a=>a.path===path)){n=frame(parent,'Editable artwork',w,null);n.resize(w,Math.max(1,p.height*scale));drawArtwork(n,d.artworks.find(a=>a.path===path),scale);}
else if(p.type==='image'){n=track(figma.createRectangle());n.name=p.role+' / '+p.alt;n.resize(w,Math.max(1,p.height*scale));n.cornerRadius=Math.min(p.radius,w/2);n.fills=imageMap.has(p.src)?[{type:'IMAGE',imageHash:imageMap.get(p.src),scaleMode:'FIT'}]:paint('#e6e2dc');parent.appendChild(n);if(p.src)n.setSharedPluginData('gros','asset',p.src);}
if(p.type==='divider'){n=track(figma.createRectangle());n.resize(w,Math.max(1,p.height*scale));n.fills=paint(p.color);parent.appendChild(n);}
if(d.exactLayout&&!mobile&&d.mode==='campaign'&&(p.type==='text'||p.type==='button')){if(n.height>p.height*scale+2)throw new Error('exact_clone_text_slot_overflow');if(p.type==='text')n.textAutoResize='NONE';n.resize(w,Math.max(1,p.height*scale));}n.setSharedPluginData('gros','part',JSON.stringify(p));if(p.type==='image'&&imageMap.has(p.src))n.setSharedPluginData('gros','imageHash',imageMap.get(p.src));n.x=x;n.y=cursor;cursor+=Math.max(p.type==='text'?0:p.height*scale,n.height);
}return cursor;}
const frames=[];let right=page.children.reduce((x,n)=>Math.max(x,n.x+n.width),0)+120;
for(const width of d.mode==='reference'?[600]:[600,375]){const root=frame(page,(d.mode==='reference'?'Reference structure':'Campaign draft')+' / '+width,width,d.blueprint.body);root.x=right;root.y=120;right+=width+100;root.layoutMode='VERTICAL';root.primaryAxisSizingMode='AUTO';root.counterAxisSizingMode='FIXED';root.itemSpacing=0;root.setSharedPluginData('gros','blueprint',JSON.stringify(d.blueprint));root.setSharedPluginData('gros','job',key);root.setSharedPluginData('gros','brandRevision',d.brandRevision);root.setSharedPluginData('gros','reference',d.referenceId);root.setSharedPluginData('gros','referenceRevision',d.referenceRevision);
if(d.exactLayout&&d.mode==='campaign'){root.paddingTop=d.artworks.some(a=>a.path==='header')?0:d.blueprint.margin.top*width/d.blueprint.width;root.paddingBottom=(d.artworks.some(a=>a.path==='footer')?d.blueprint.bottom:d.blueprint.margin.bottom+d.blueprint.bottom)*width/d.blueprint.width;const header=d.artworks.find(a=>a.path==='header');if(header){const h=frame(root,'Header',width,header.background);h.resize(width,d.blueprint.margin.top*width/d.blueprint.width);drawArtwork(h,header,width/d.blueprint.width);h.setSharedPluginData('gros','chrome','header');}}for(const [si,s] of d.blueprint.sections.entries()){const scale=width/d.blueprint.width;const outer=frame(root,'Section '+s.ordinal+' / '+s.kind,width,s.around);outer.setSharedPluginData('gros','section',JSON.stringify({...s,items:[]}));const inner=frame(outer,'Content',Math.max(1,s.width*scale),s.background);inner.x=s.x*scale;inner.y=Math.max(0,s.gapBefore)*scale;let h=items(inner,s.items,s.width,inner.width,width<600,'s'+si)+Math.max(0,s.bottom)*scale;if(d.exactLayout&&d.mode==='campaign'&&width===600){if(h>s.height*scale+2)throw new Error('exact_clone_section_overflow:'+s.ordinal);h=s.height*scale;}inner.resize(inner.width,Math.max(1,h));outer.resize(width,Math.max(1,inner.y+h));}
const footer=d.artworks.find(a=>a.path==='footer');if(footer&&d.mode==='campaign'){const f=frame(root,'Footer',width,footer.background);f.resize(width,(d.blueprint.margin.bottom-60)*width/d.blueprint.width);drawArtwork(f,footer,width/d.blueprint.width);f.setSharedPluginData('gros','chrome','footer');const legal=frame(root,'Delivery footer',width,footer.background);legal.resize(width,60*width/d.blueprint.width);legal.setSharedPluginData('gros','legal','yes');const t=track(figma.createText());t.fontName={family:'Inter',style:'Regular'};t.fontSize=11*width/d.blueprint.width;t.fills=paint(d.blueprint.body==='#ffffff'?'#333333':d.artworks.find(a=>a.path==='footer').layers.find(l=>l.type==='text')?.color||'#333333');t.resize(width-20,60*width/d.blueprint.width);t.textAlignHorizontal='CENTER';t.characters=d.blueprint.width?'Email preferences · Unsubscribe\nYour organisation mailing address':'';legal.appendChild(t);t.x=10;}
root.setSharedPluginData('gros','missing',JSON.stringify(missingAssets));root.setSharedPluginData('gros','complete','yes');frames.push({id:root.id,width:root.width,height:root.height,textCount:root.findAllWithCriteria({types:['TEXT']}).length});}
return {jobId:d.jobId,frames,createdNodeIds,missingAssets,fontFallbacks};`
  if (
    code.length > 50000 ||
    Buffer.byteLength(JSON.stringify({ code }), 'utf8') > 95000
  )
    throw new Error('reference_requires_chunked_render:' + code.length)
  return code
}
