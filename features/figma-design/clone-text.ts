import { z } from 'zod'
import { imageDigest } from './clone-quality'
import type { MeasuredCloneElement } from './clone-generation-agents'

const font = z.strictObject({
  family: z.string().min(1).max(100),
  weight: z.int().min(100).max(900),
  italic: z.boolean()
})
const textRequest = z.strictObject({
  id: z.string().min(1).max(120),
  text: z.string().min(1).max(5000),
  font,
  size: z.number().positive().max(200),
  lineHeight: z.number().positive().max(400),
  letterSpacing: z.number().min(-10).max(50),
  width: z.number().positive().max(2000),
  height: z.number().positive().max(4000)
})
export function nativeTextMeasureCode(
  tenantId: string,
  pageId: string,
  requests: z.infer<typeof textRequest>[]
) {
  z.uuid().parse(tenantId)
  z.string()
    .regex(/^\d+:\d+$/)
    .parse(pageId)
  const checked = z.array(textRequest).min(1).max(60).parse(requests)
  const code = `const d=${JSON.stringify({ tenantId, pageId, requests: checked.map((r) => ({ ...r, textDigest: imageDigest(Buffer.from(r.text)), fontDigest: imageDigest(Buffer.from(JSON.stringify(r.font))) })) })};
if(figma.root.getSharedPluginData('gros','tenant')!==d.tenantId)throw Error('wrong_brand_file');const page=await figma.getNodeByIdAsync(d.pageId);if(!page||page.type!=='PAGE')throw Error('page_missing');await figma.setCurrentPageAsync(page);
const available=await figma.listAvailableFontsAsync();const ids=[],results=[];const frame=figma.createFrame();frame.name='GROS temporary text measurements';frame.x=-20000;frame.y=-20000;frame.visible=false;page.appendChild(frame);ids.push(frame.id);
try{for(const r of d.requests){const desired=r.font.weight>=800?'extrabold':r.font.weight>=700?'bold':r.font.weight>=600?'semibold':r.font.weight>=500?'medium':r.font.weight<=300?'light':'regular';const candidate=available.find(f=>f.fontName.family===r.font.family&&f.fontName.style.toLowerCase().replace(/[^a-z]/g,'')===(r.font.italic&&desired==='regular'?'italic':desired+(r.font.italic?'italic':'')));if(!candidate)throw Error('brand_font_style_unavailable');await figma.loadFontAsync(candidate.fontName);let widest=0;for(const line of r.text.split('\\n')){const t=figma.createText();frame.appendChild(t);ids.push(t.id);t.fontName=candidate.fontName;t.fontSize=r.size;t.letterSpacing={unit:'PIXELS',value:r.letterSpacing};t.textAutoResize='WIDTH_AND_HEIGHT';t.characters=line;widest=Math.max(widest,t.width);t.remove();}const t=figma.createText();frame.appendChild(t);ids.push(t.id);t.fontName=candidate.fontName;t.fontSize=r.size;t.lineHeight={unit:'PIXELS',value:r.lineHeight};t.letterSpacing={unit:'PIXELS',value:r.letterSpacing};t.resize(r.width,1);t.textAutoResize='HEIGHT';t.characters=r.text;const height=t.height;results.push({elementId:r.id,textDigest:r.textDigest,fontDigest:r.fontDigest,lineCount:Math.max(r.text.split('\\n').length,Math.round(height/r.lineHeight)),height,fits:height<=r.height&&widest<=r.width});t.remove();}}finally{frame.remove();}return {measurements:results,createdNodeIds:ids,temporaryNodesRemoved:true};`
  if (code.length > 50000)
    throw Error('clone_text_measurement_requires_batches')
  return code
}
/** No font-size shrinking is hidden in the measurement path. */
export function textMeasurementRequest(
  element: MeasuredCloneElement,
  text: string,
  mappedFont: z.infer<typeof font>,
  lineHeight: number,
  letterSpacing: number
) {
  if (!element.fontSize) throw Error('clone_text_font_size_unmeasured')
  return textRequest.parse({
    id: element.id,
    text,
    font: mappedFont,
    size: element.fontSize,
    lineHeight,
    letterSpacing,
    width: element.box.width,
    height: element.box.height
  })
}
