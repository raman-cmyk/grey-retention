import { z } from 'zod'
import {
  type Blueprint,
  type Item,
  fontSchema
} from '@/features/design-engine/blueprint'
const color = z.string().regex(/^#[0-9a-f]{6}$/)
const box = {
  x: z.number().finite().min(-1000).max(20000),
  y: z.number().finite().min(-1000).max(20000),
  width: z.number().positive().max(20000),
  height: z.number().positive().max(20000),
  rotation: z.number().min(-180).max(180)
}
const layerSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('text'),
    ...box,
    text: z.string().min(1).max(5000),
    font: fontSchema,
    color,
    align: z.enum(['left', 'center', 'right'])
  }),
  z.strictObject({
    type: z.literal('image'),
    ...box,
    src: z.url(),
    fit: z.enum(['FIT', 'FILL'])
  }),
  z.strictObject({
    type: z.enum(['rectangle', 'ellipse']),
    ...box,
    color,
    radius: z.number().min(0).max(1000)
  })
])
/** Native graphic parts sit inside existing measured image slots. Array order is paint order. */
export const artworkSchema = z.strictObject({
  path: z.string().regex(/^(?:s\d+(?:\.i\d+|\.c\d+)+|header|footer)$/),
  background: color,
  layers: z.array(layerSchema).min(1).max(70)
})
export const artworksSchema = z.array(artworkSchema).max(80)
export type Artwork = z.infer<typeof artworkSchema>
export type ArtworkDocument = Blueprint & { artworks?: Artwork[] }
export function imageSlots(document: Blueprint) {
  const slots = new Map<string, { width: number; height: number }>()
  if (document.margin.top > 0)
    slots.set('header', { width: document.width, height: document.margin.top })
  if (document.margin.bottom > 60)
    slots.set('footer', {
      width: document.width,
      height: document.margin.bottom - 60
    })
  function walk(items: Item[], prefix: string) {
    items.forEach((p, i) => {
      const path = prefix + '.i' + i
      if (p.type === 'row')
        p.columns.forEach((c, j) => walk(c.items, path + '.c' + j))
      else if (p.type === 'image')
        slots.set(path, { width: p.width, height: p.height })
    })
  }
  document.sections.forEach((s, i) => walk(s.items, 's' + i))
  return slots
}
export function checkArtworks(
  document: Blueprint,
  raw: unknown,
  allowed: readonly string[]
) {
  const artworks = artworksSchema.parse(raw ?? []),
    slots = imageSlots(document),
    paths = new Set<string>()
  if (artworks.reduce((n, a) => n + a.layers.length, 0) > 250)
    throw Error('artwork_layer_limit')
  for (const a of artworks) {
    const slot = slots.get(a.path)
    if (!slot || paths.has(a.path))
      throw Error('artwork_slot_missing_or_duplicate')
    paths.add(a.path)
    for (const l of a.layers) {
      if (
        l.x + l.width < 0 ||
        l.y + l.height < 0 ||
        l.x > slot.width ||
        l.y > slot.height
      )
        throw Error('artwork_layer_outside_slot')
      if (l.type === 'image' && !allowed.includes(l.src))
        throw Error('artwork_unapproved_image')
      if (l.type === 'text' && l.font.lineHeight < l.font.size)
        throw Error('artwork_invalid_line_height')
    }
  }
  return artworks
}
/** No model-generated code executes: only these fixed constructors consume validated data. */
export const artworkDrawCode = String.raw`
function drawArtwork(parent,a,scale){parent.fills=paint(a.background);parent.clipsContent=true;parent.setSharedPluginData('gros','artwork',a.path);
for(const l of a.layers){let n;
if(l.type==='text'){n=track(figma.createText());n.fontName=fontMap.get(l.font.family.split(',')[0].trim()+'|'+l.font.weight+'|'+l.font.italic)||{family:'Inter',style:'Regular'};n.fontSize=l.font.size*scale;n.lineHeight={unit:'PIXELS',value:l.font.lineHeight*scale};n.letterSpacing={unit:'PIXELS',value:l.font.letterSpacing*scale};n.fills=paint(l.color);n.textAlignHorizontal=l.align.toUpperCase();n.resize(l.width*scale,l.height*scale);n.textAutoResize='HEIGHT';n.characters=l.font.transform==='uppercase'?l.text.toUpperCase():l.font.transform==='lowercase'?l.text.toLowerCase():l.text;if(n.height>l.height*scale+2)throw Error('artwork_text_overflow:'+a.path+':'+JSON.stringify(l.text.slice(0,50))+':'+n.height+'>'+l.height*scale+'@'+scale);n.textAutoResize='NONE';n.resize(l.width*scale,l.height*scale);}
else if(l.type==='image'){const hash=imageMap.get(l.src);if(!hash)throw new Error('artwork_asset_missing');n=track(figma.createRectangle());n.resize(l.width*scale,l.height*scale);n.fills=[{type:'IMAGE',imageHash:hash,scaleMode:l.fit}];n.setSharedPluginData('gros','asset',l.src);n.setSharedPluginData('gros','imageHash',hash);}
else {n=track(l.type==='ellipse'?figma.createEllipse():figma.createRectangle());n.resize(l.width*scale,l.height*scale);n.fills=paint(l.color);if(l.type==='rectangle')n.cornerRadius=Math.min(l.radius*scale,n.width/2,n.height/2);}
parent.appendChild(n);n.x=l.x*scale;n.y=l.y*scale;n.rotation=l.rotation;n.name=l.type==='text'?l.text.slice(0,60):l.type;}}
`
export function artworkCaptureCode(input: {
  tenantId: string
  frameId: string
  pageId: string
  offset: number
  allowedImages: string[]
}) {
  z.uuid().parse(input.tenantId)
  for (const id of [input.frameId, input.pageId])
    z.string()
      .regex(/^\d+:\d+$/)
      .parse(id)
  z.int().min(0).max(80).parse(input.offset)
  z.array(z.url()).max(3000).parse(input.allowedImages)
  return `const d=${JSON.stringify(input)};if(figma.root.getSharedPluginData('gros','tenant')!==d.tenantId)throw Error('wrong_brand_file');await figma.setCurrentPageAsync(await figma.getNodeByIdAsync(d.pageId));const root=await figma.getNodeByIdAsync(d.frameId);if(!root||root.type!=='FRAME')throw Error('frame_missing');const all=root.findAll(n=>!!n.getSharedPluginData('gros','artwork'));if(all.length>80)throw Error('too_many_artworks');const panels=[];for(const n of all.slice(d.offset,d.offset+4)){if(n.width>2000||n.height>4000)throw Error('artwork_too_large');for(const image of n.findAll(c=>Array.isArray(c.fills)&&c.fills.some(f=>f.type==='IMAGE'))){const url=image.getSharedPluginData('gros','asset'),hash=image.getSharedPluginData('gros','imageHash');if(!d.allowedImages.includes(url)||!hash||image.fills.some(f=>f.type==='IMAGE'&&f.imageHash!==hash))throw Error('changed_artwork_image_requires_review');}panels.push({id:n.id,width:n.width,height:n.height,path:n.getSharedPluginData('gros','artwork')});await n.screenshot({scale:1});}return {panels,total:all.length};`
}
