import { z } from 'zod'
import { cloneBoxSchema } from './clone-quality'
const nativeId = z.string().regex(/^\d+:\d+$/)
export const cloneNativeReadbackSchema = z
  .array(
    z.strictObject({
      id: nativeId,
      index: z.int().nonnegative().max(100),
      x: z.number().optional(),
      y: z.number().optional(),
      width: z.number().positive().max(2000),
      height: z.number().positive().max(4000),
      nodes: z
        .array(
          z.object({
            id: nativeId,
            elementId: z.string().max(150),
            logicalElementId: z.string().max(150).optional(),
            textDecoration: z.string().max(40).optional(),
            role: z.string().max(100),
            type: z.string().max(30),
            box: cloneBoxSchema,
            rotation: z.number(),
            radius: z.number().nullable(),
            flag: z.string().max(1500),
            link: z.string().max(3000),
            alt: z.string().max(1000),
            visible: z.boolean(),
            opacity: z.number(),
            characters: z.string().max(5000).optional(),
            fontRuns: z
              .array(
                z.object({
                  text: z.string().max(5000),
                  family: z.string().max(100),
                  style: z.string().max(100),
                  size: z.number(),
                  lineHeight: z.number().nullable(),
                  tracking: z.number().nullable(),
                  colour: z.string().nullable()
                })
              )
              .max(200)
              .optional(),
            imageHashes: z.array(z.string().max(200)).max(5),
            imageFit: z.string().nullable(),
            contentBox: cloneBoxSchema.nullable().optional(),
            imageGeometry: z
              .object({ box: cloneBoxSchema, rotation: z.number() })
              .optional(),
            gradients: z.array(z.json()).max(100)
          })
        )
        .max(1500)
    })
  )
  .max(100)
export type CloneNativeReadback = z.infer<typeof cloneNativeReadbackSchema>
/** Reads actual properties, including styled ranges; source-box metadata is deliberately excluded. */
export const cloneNativeReadbackCode = String.raw`
const hex=c=>'#'+[c.r,c.g,c.b].map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join('');
function readSection(section){return {id:section.id,x:section.x,y:section.y,index:Number(section.getSharedPluginData('gros','sectionIndex')),width:section.width,height:section.height,nodes:section.children.map(n=>{const paints=Array.isArray(n.fills)?n.fills:[],images=paints.filter(f=>f.type==='IMAGE'),descendants=n.type==='FRAME'?n.findAll():[];const imageNode=images.length?n:descendants.find(c=>Array.isArray(c.fills)&&c.fills.some(f=>f.type==='IMAGE'));const actualImages=imageNode?.fills?.filter(f=>f.type==='IMAGE')??[];const allPaints=[...paints,...descendants.flatMap(c=>Array.isArray(c.fills)?c.fills:[])];const bounds=descendants.filter(c=>c.type!=='FRAME'&&c.visible&&c.absoluteBoundingBox).map(c=>c.absoluteBoundingBox);const left=bounds.length?Math.min(...bounds.map(b=>b.x)):null,top=bounds.length?Math.min(...bounds.map(b=>b.y)):null;const contentBox=bounds.length?{x:left-section.absoluteTransform[0][2],y:top-section.absoluteTransform[1][2],width:Math.max(...bounds.map(b=>b.x+b.width))-left,height:Math.max(...bounds.map(b=>b.y+b.height))-top}:null;const data={contentBox,id:n.id,elementId:n.getSharedPluginData('gros','elementId'),logicalElementId:n.getSharedPluginData('gros','logicalElementId')||n.getSharedPluginData('gros','elementId'),role:n.getSharedPluginData('gros','role'),type:n.type,box:{x:n.x,y:n.y,width:n.width,height:n.height},rotation:-n.rotation,radius:typeof n.cornerRadius==='number'?n.cornerRadius:null,flag:n.getSharedPluginData('gros','flag'),link:n.getSharedPluginData('gros','link'),alt:n.getSharedPluginData('gros','alt'),visible:n.visible,opacity:n.opacity,imageHashes:actualImages.map(f=>f.imageHash),imageFit:actualImages[0]?.scaleMode??null,gradients:allPaints.filter(f=>f.type==='GRADIENT_LINEAR'||f.type==='GRADIENT_RADIAL')};if(imageNode)data.imageGeometry={box:{x:imageNode.x,y:imageNode.y,width:imageNode.width,height:imageNode.height},rotation:-imageNode.rotation};if(n.type==='TEXT'){data.characters=n.characters;data.textDecoration=typeof n.textDecoration==='string'?n.textDecoration:'MIXED';data.fontRuns=n.getStyledTextSegments(['fontName','fontSize','lineHeight','letterSpacing','fills']).map(r=>({text:r.characters,family:r.fontName.family,style:r.fontName.style,size:r.fontSize,lineHeight:r.lineHeight.unit==='PIXELS'?r.lineHeight.value:null,tracking:r.letterSpacing.unit==='PIXELS'?r.letterSpacing.value:null,colour:Array.isArray(r.fills)&&r.fills.length===1&&r.fills[0].type==='SOLID'?hex(r.fills[0].color):null}));}return data;})};}
`
