import { z } from 'zod'
import { imageDigest, cloneBoxSchema } from './clone-quality'
const id = z.string().min(1).max(150),
  font = z.strictObject({
    family: z.string().min(1).max(100),
    weight: z.int().min(100).max(900),
    italic: z.boolean(),
    size: z.number().positive().max(200),
    lineHeight: z.number().positive().max(400),
    letterSpacing: z.number().min(-10).max(50)
  })
export const nativeTextSpecSchema = z.strictObject({
  id,
  ownerId: id.optional(),
  textDecoration: z.enum(['NONE', 'STRIKETHROUGH']).optional(),
  sectionIndex: z.int().nonnegative(),
  box: cloneBoxSchema,
  text: z.string().min(1).max(5000),
  align: z.enum(['left', 'center', 'right', 'justify']),
  referenceLines: z.int().positive(),
  role: id,
  runs: z
    .array(
      z.strictObject({
        text: z.string().min(1).max(5000),
        font,
        colour: z.string().regex(/^#[a-fA-F0-9]{6}$/)
      })
    )
    .min(1)
    .max(100)
})
export type NativeTextSpec = z.infer<typeof nativeTextSpecSchema>
export const nativeInkFitSchema = z.strictObject({
  id,
  sectionIndex: z.int().nonnegative(),
  textDigest: z.string().regex(/^[a-f0-9]{64}$/),
  fontDigest: z.string().regex(/^[a-f0-9]{64}$/),
  screenshotDigest: z.string().regex(/^[a-f0-9]{64}$/),
  box: cloneBoxSchema,
  ink: cloneBoxSchema,
  offset: z.strictObject({ x: z.number(), y: z.number() }),
  frame: z.strictObject({
    width: z.number().positive(),
    height: z.number().positive()
  }),
  lineCount: z.int().nonnegative(),
  fits: z.boolean(),
  reason: z.string()
})
export type NativeInkFit = z.infer<typeof nativeInkFitSchema>
export const nativeFontHelpers = String.raw`
const norm=s=>s.toLowerCase().replace(/[^a-z]/g,'');
function fontFor(f){const weight=f.weight>=900?'black':f.weight>=800?'extrabold':f.weight>=700?'bold':f.weight>=600?'semibold':f.weight>=500?'medium':f.weight<=100?'thin':f.weight<=200?'extralight':f.weight<=300?'light':'regular';const candidates=available.filter(a=>a.fontName.family===f.family),match=candidates.find(a=>{const style=norm(a.fontName.style);return style===(f.italic&&weight==='regular'?'italic':weight+(f.italic?'italic':''))||(weight==='regular'&&!f.italic&&['normal','book','roman'].includes(style));});if(!match)throw Error('native_brand_font_style_missing');return match.fontName;}
async function richText(parent,s,measure=false){const t=figma.createText();parent.appendChild(t);const base=s.runs[0].font;t.fontName=fontFor(base);t.fontSize=base.size;t.lineHeight={unit:'PIXELS',value:base.lineHeight};t.letterSpacing={unit:'PIXELS',value:base.letterSpacing};t.fills=[{type:'SOLID',color:measure?{r:0,g:0,b:0}:rgb(s.runs[0].colour)}];t.textAlignHorizontal=(s.align==='justify'?'JUSTIFIED':s.align.toUpperCase());t.resize(s.box.width,1);t.textAutoResize='HEIGHT';t.characters=s.text;if(s.textDecoration)t.textDecoration=s.textDecoration;
let glyph=0;const positions=[];for(let i=0;i<s.text.length;i++)if(!/\s/.test(s.text[i]))positions.push(i);for(const r of s.runs){const count=r.text.replace(/\s/g,'').length;if(count){const start=positions[glyph],end=positions[glyph+count-1]+1;if(start===undefined||!Number.isFinite(end))throw Error('native_text_run_coverage');t.setRangeFontName(start,end,fontFor(r.font));t.setRangeFontSize(start,end,r.font.size);t.setRangeLineHeight(start,end,{unit:'PIXELS',value:r.font.lineHeight});t.setRangeLetterSpacing(start,end,{unit:'PIXELS',value:r.font.letterSpacing});t.setRangeFills(start,end,[{type:'SOLID',color:measure?{r:0,g:0,b:0}:rgb(r.colour)}]);glyph+=count;}}if(glyph!==positions.length)throw Error('native_text_run_coverage');return t;}
function rgb(hex){return {r:parseInt(hex.slice(1,3),16)/255,g:parseInt(hex.slice(3,5),16)/255,b:parseInt(hex.slice(5,7),16)/255};}
`
export function nativeMixedTextMeasureCode(input: {
  tenantId: string
  pageId: string
  jobId: string
  specs: NativeTextSpec[]
}) {
  z.uuid().parse(input.tenantId)
  z.uuid().parse(input.jobId)
  z.string()
    .regex(/^\d+:\d+$/)
    .parse(input.pageId)
  const specs = z.array(nativeTextSpecSchema).min(1).max(12).parse(input.specs)
  for (const s of specs)
    if (
      s.text.replace(/\s/g, '') !==
      s.runs
        .map((r) => r.text)
        .join('')
        .replace(/\s/g, '')
    )
      throw Error('clone_copy_run_text_mismatch')
  const data = {
    ...input,
    specs: specs.map((s) => ({
      ...s,
      textDigest: imageDigest(Buffer.from(s.text)),
      fontDigest: imageDigest(
        Buffer.from(JSON.stringify(s.runs.map((r) => r.font)))
      )
    }))
  }
  const code = `const d=${JSON.stringify(data)};if(figma.root.getSharedPluginData('gros','tenant')!==d.tenantId)throw Error('wrong_brand_file');const page=await figma.getNodeByIdAsync(d.pageId);if(!page||page.type!=='PAGE')throw Error('page_missing');await figma.setCurrentPageAsync(page);const available=await figma.listAvailableFontsAsync();${nativeFontHelpers}
for(const s of d.specs)for(const r of s.runs)await figma.loadFontAsync(fontFor(r.font));const measurements=[],createdNodeIds=[];
for(const s of d.specs){const board=figma.createFrame();page.appendChild(board);createdNodeIds.push(board.id);board.name='GROS temporary text fit / '+d.jobId+'/'+s.id;board.x=-30000;board.y=-30000;board.fills=[{type:'SOLID',color:{r:1,g:1,b:1}}];board.clipsContent=false;try{const text=await richText(board,s,true);createdNodeIds.push(text.id);text.x=20;text.y=20;board.resize(s.box.width+40,text.height+40);await board.screenshot({scale:1,format:'png'});measurements.push({id:s.id,sectionIndex:s.sectionIndex,textDigest:s.textDigest,fontDigest:s.fontDigest,width:text.width,height:text.height,lineHeight:s.runs[0].font.lineHeight,nodeX:text.x,nodeY:text.y});}finally{board.remove();}}return {measurements,createdNodeIds,temporaryNodesRemoved:true};`
  if (code.length > 50000 || Buffer.byteLength(code) > 85000)
    throw Error('clone_text_measurement_requires_batches')
  return code
}
