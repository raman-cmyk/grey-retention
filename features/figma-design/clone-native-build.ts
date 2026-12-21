import { z } from 'zod'
import { cloneImagePlacementSchema } from './clone-image-placement'
import type { CanonicalCloneElement } from './clone-canonical'
import type { MeasuredReferenceSection } from './clone-measure-reference'
import type { MeasuredMapping } from './clone-plan-schema'
import type { NativeTextSpec, NativeInkFit } from './clone-native-text'
import { rotatedCloneInkPosition } from './clone-text-geometry'
import { nativeFontHelpers } from './clone-native-text'
import { imageDigest } from './clone-quality'
import { cloneImageRoles } from './clone-plan-checks'
import { cloneSocialIconSvg } from './clone-social-icons'
const key = z.string().min(1).max(150)
export const nativeSectionPlanSchema = z.strictObject({
  section_index: z.int().nonnegative(),
  layers: z
    .array(
      z.strictObject({
        element_id: key,
        construction: z.enum([
          'TEXT',
          'IMAGE',
          'MEASURED_PATHS',
          'RECTANGLE',
          'ELLIPSE',
          'ICON',
          'FLAG'
        ]),
        shape_ids: z.array(key).max(800),
        link: z.url().nullable(),
        alt: z.string().max(1000)
      })
    )
    .max(1500),
  flags: z
    .array(
      z.strictObject({ element_id: key, reason: z.string().min(1).max(1500) })
    )
    .max(1500)
})
export type NativeSectionPlan = z.infer<typeof nativeSectionPlanSchema>
export function validateNativeSectionPlan(
  plan: NativeSectionPlan,
  elements: CanonicalCloneElement[],
  section: MeasuredReferenceSection,
  mapping: MeasuredMapping,
  allowedLinks: string[]
) {
  if (
    plan.section_index !== section.index ||
    plan.layers.length !== elements.length ||
    new Set(plan.layers.map((l) => l.element_id)).size !== elements.length ||
    elements.some((e) => !plan.layers.some((l) => l.element_id === e.id))
  )
    throw Error('clone_designer_element_coverage')
  for (const layer of plan.layers) {
    const e = elements.find((e) => e.id === layer.element_id)!
    if (layer.shape_ids.some((id) => !e.shapeIds.includes(id)))
      throw Error('clone_designer_unmeasured_path')
    if (layer.link && !allowedLinks.includes(layer.link))
      throw Error('clone_designer_unowned_link')
    if (
      layer.construction === 'TEXT' &&
      (!e.text || cloneImageRoles.has(e.role))
    )
      throw Error('clone_designer_not_live_text')
    if (
      layer.construction === 'IMAGE' &&
      !mapping.slots.some(
        (s) =>
          s.section_index === section.index &&
          s.element_id === e.id &&
          s.source === 'BRAND_ASSET' &&
          s.asset_url
      )
    )
      throw Error('clone_designer_missing_owned_image')
    if (layer.construction === 'MEASURED_PATHS' && !layer.shape_ids.length)
      throw Error('clone_designer_path_missing')
    if (
      ['RECTANGLE', 'ELLIPSE'].includes(layer.construction) &&
      (e.cornerStyle === 'custom_path' || e.fill === 'gradient')
    )
      throw Error('clone_designer_lost_curve_or_gradient')
    if (
      layer.construction === 'FLAG' &&
      !plan.flags.some((f) => f.element_id === e.id)
    )
      throw Error('clone_designer_unexplained_gap')
    if (layer.construction === 'ICON') {
      const icon = mapping.icons.find(
        (i) => i.section_index === section.index && i.element_id === e.id
      )
      if (
        e.role !== 'icon_social' ||
        !icon ||
        layer.link !== icon.url ||
        !allowedLinks.includes(icon.url) ||
        !cloneSocialIconSvg(icon.icon, icon.url, '#000000')
      )
        throw Error('clone_designer_unverified_icon')
    }
  }
  return plan
}
const nativeIdentity = z.object({
  tenantId: z.uuid(),
  jobId: z.uuid(),
  pageId: z.string().regex(/^\d+:\d+$/)
})
export function createNativeCloneCode(input: {
  tenantId: string
  jobId: string
  pageId: string
  name: string
  sections: {
    id: string
    index: number
    box: { x: number; y: number; width: number; height: number }
  }[]
}) {
  nativeIdentity.parse(input)
  z.array(
    z.object({
      id: key,
      index: z.int().nonnegative(),
      box: z.object({
        x: z.number(),
        y: z.number(),
        width: z.number().positive(),
        height: z.number().positive()
      })
    })
  )
    .min(1)
    .max(100)
    .parse(input.sections)
  if (
    input.sections.some(
      (s, i) =>
        s.index !== i ||
        s.box.x !== 0 ||
        (i &&
          Math.abs(
            s.box.y -
              input.sections[i - 1].box.y -
              input.sections[i - 1].box.height
          ) > 1)
    )
  )
    throw Error('clone_assembly_order')
  const digest = imageDigest(Buffer.from(JSON.stringify(input))),
    d = { ...input, digest }
  return `const d=${JSON.stringify(d)};if(figma.root.getSharedPluginData('gros','tenant')!==d.tenantId)throw Error('wrong_brand_file');const page=await figma.getNodeByIdAsync(d.pageId);if(!page||page.type!=='PAGE')throw Error('page_missing');await figma.setCurrentPageAsync(page);let root=page.children.find(n=>n.getSharedPluginData('gros','cloneJob')===d.jobId);if(root){if(root.getSharedPluginData('gros','cloneAssembly')!==d.digest)throw Error('clone_assembly_changed');return {rootId:root.id,sections:root.children.map(n=>({id:n.id,index:Number(n.getSharedPluginData('gros','sectionIndex'))})),createdNodeIds:[]};}const createdNodeIds=[];root=figma.createFrame();page.appendChild(root);createdNodeIds.push(root.id);root.name=d.name.slice(0,120)+' / GROS clone';root.x=Math.max(0,...page.children.filter(n=>n!==root).map(n=>n.x+n.width))+100;root.y=0;root.resize(d.sections[0].box.width,d.sections.reduce((n,s)=>n+s.box.height,0));root.fills=[];root.clipsContent=false;root.setSharedPluginData('gros','cloneJob',d.jobId);root.setSharedPluginData('gros','cloneAssembly',d.digest);const sections=[];for(const s of d.sections){const n=figma.createFrame();root.appendChild(n);createdNodeIds.push(n.id);n.name=s.id;n.x=0;n.y=s.box.y;n.resize(s.box.width,s.box.height);n.fills=[];n.clipsContent=true;n.setSharedPluginData('gros','sectionIndex',String(s.index));n.setSharedPluginData('gros','sectionId',s.id);sections.push({id:n.id,index:s.index});}return {rootId:root.id,sections,createdNodeIds};`
}
export function buildNativeCloneSectionCode(input: {
  tenantId: string
  jobId: string
  pageId: string
  sectionNodeId: string
  section: MeasuredReferenceSection
  elements: CanonicalCloneElement[]
  mapping: MeasuredMapping
  plan: NativeSectionPlan
  specs: NativeTextSpec[]
  fits: NativeInkFit[]
  assetNodes: Record<string, string>
  imagePlacements?: Record<string, z.infer<typeof cloneImagePlacementSchema>>
  allowedLinks: string[]
  backgroundReference: string
  offset?: number
  count?: number
}) {
  nativeIdentity.parse(input)
  z.string()
    .regex(/^\d+:\d+$/)
    .parse(input.sectionNodeId)
  validateNativeSectionPlan(
    input.plan,
    input.elements,
    input.section,
    input.mapping,
    input.allowedLinks
  )
  const mappedColour = (hex: string) =>
    input.mapping.colour_map
      .toSorted(
        (a, b) =>
          Number(b.section_index !== null) - Number(a.section_index !== null)
      )
      .find(
        (m) =>
          m.reference_hex.toLowerCase() === hex.toLowerCase() &&
          (m.section_index === input.section.index || m.section_index === null)
      )?.brand_hex
  const layers = input.plan.layers
    .map((l) => {
      const e = input.elements.find((e) => e.id === l.element_id)!,
        slot = input.mapping.slots.find(
          (s) =>
            s.section_index === input.section.index && s.element_id === e.id
        ),
        texts = input.specs
          .filter(
            (s) =>
              s.sectionIndex === input.section.index &&
              (s.ownerId ?? s.id) === e.id
          )
          .map((spec) => ({
            spec,
            fit: input.fits.find(
              (f) => f.sectionIndex === spec.sectionIndex && f.id === spec.id
            )
          }))
      if (
        l.construction === 'TEXT' &&
        (!texts.length || texts.some((t) => !t.fit?.fits))
      )
        throw Error('clone_native_text_fit_required')
      const paths = l.shape_ids.map((id) => {
        const p = input.section.measurement.shapes.find((p) => p.id === id)!
        if (!p?.path) throw Error('clone_native_path_missing')
        z.string()
          .max(32000)
          .regex(/^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\s-]+$/)
          .parse(p.path)
        const colour = mappedColour(p.colour)
        if (!colour) throw Error('clone_native_unmapped_shape_colour')
        return {
          ...p,
          colour,
          gradient: p.gradient
            ? {
                ...p.gradient,
                stops: p.gradient.stops.map((s) => {
                  const colour = mappedColour(s.colour)
                  if (!colour)
                    throw Error('clone_native_unmapped_gradient_colour')
                  return { ...s, colour }
                })
              }
            : null
        }
      })
      const source = input.section.measurement.elements.find(
          (m) => m.id === e.memberIds[0]
        )!,
        colour = e.colours[0] ? mappedColour(e.colours[0]) : null
      const icon = input.mapping.icons.find(
          (i) =>
            i.section_index === input.section.index && i.element_id === e.id
        ),
        iconSvg =
          l.construction === 'ICON' && icon && colour
            ? cloneSocialIconSvg(icon.icon, icon.url, colour)
            : null
      if (l.construction === 'ICON' && !iconSvg)
        throw Error('clone_native_icon_missing')
      if (['RECTANGLE', 'ELLIPSE'].includes(l.construction) && !colour)
        throw Error('clone_native_unmapped_fill')
      if (l.construction === 'IMAGE' && !input.assetNodes[slot!.asset_url!])
        throw Error('clone_native_asset_not_uploaded')
      return {
        ...l,
        box: e.box,
        rotation: e.rotation ?? 0,
        role: e.role,
        sourceIds: e.memberIds,
        paintOrder: e.paintOrder,
        paths,
        texts,
        colour,
        radius: source.corner_radius ?? 0,
        assetNode: slot?.asset_url ? input.assetNodes[slot.asset_url] : null,
        assetUrl: slot?.asset_url ?? null,
        imageFit: slot?.fit ?? 'FIT',
        iconSvg,
        imagePlacement: input.imagePlacements?.[e.id]
          ? cloneImagePlacementSchema.parse(input.imagePlacements[e.id])
          : null
      }
    })
    .sort((a, b) => a.paintOrder - b.paintOrder)
  type Operation = (typeof layers)[number] & {
    spec?: NativeTextSpec
    fit?: NativeInkFit
    owner_id: string
    partIndex: number
    partCount: number
  }
  const operations = layers.flatMap<Operation>((l) =>
    l.construction === 'TEXT'
      ? l.texts.map((t) => ({
          ...l,
          element_id: t.spec.id,
          owner_id: l.element_id,
          spec: t.spec,
          fit: t.fit!,
          textPosition: rotatedCloneInkPosition(
            t.spec.box,
            t.fit!.offset,
            t.fit!.ink,
            l.rotation
          ),
          box: t.spec.box,
          partIndex: 0,
          partCount: 1,
          paths: l.paths
        }))
      : l.construction === 'MEASURED_PATHS'
        ? l.paths.map((p, i) => ({
            ...l,
            spec: undefined,
            fit: undefined,
            owner_id: l.element_id,
            paths: [p],
            partIndex: i,
            partCount: l.paths.length
          }))
        : [
            {
              ...l,
              spec: undefined,
              fit: undefined,
              owner_id: l.element_id,
              partIndex: 0,
              partCount: 1
            }
          ]
  )
  const background = mappedColour(input.backgroundReference)
  if (!background) throw Error('clone_native_unmapped_section_background')
  const offset = z
      .int()
      .min(0)
      .max(operations.length)
      .parse(input.offset ?? 0),
    count = z
      .int()
      .min(1)
      .max(12)
      .parse(input.count ?? 12)
  const data = {
      tenantId: input.tenantId,
      jobId: input.jobId,
      pageId: input.pageId,
      sectionNodeId: input.sectionNodeId,
      sectionIndex: input.section.index,
      width: input.section.box.width,
      height: input.section.box.height,
      layers: operations.slice(offset, offset + count),
      offset,
      total: operations.length,
      background
    },
    digest = imageDigest(Buffer.from(JSON.stringify(data)))
  const code = `const d=${JSON.stringify({ ...data, digest })};if(figma.root.getSharedPluginData('gros','tenant')!==d.tenantId)throw Error('wrong_brand_file');await figma.setCurrentPageAsync(await figma.getNodeByIdAsync(d.pageId));const section=await figma.getNodeByIdAsync(d.sectionNodeId);if(!section||section.type!=='FRAME'||section.parent.getSharedPluginData('gros','cloneJob')!==d.jobId||Number(section.getSharedPluginData('gros','sectionIndex'))!==d.sectionIndex)throw Error('clone_section_binding_changed');if((d.offset===0&&section.children.length)||(d.offset>0&&Number(section.getSharedPluginData('gros','cloneNext'))!==d.offset))throw Error('clone_section_requires_reconciliation');const available=await figma.listAvailableFontsAsync();${nativeFontHelpers}
const createdNodeIds=[],nodes=[];for(const l of d.layers)if(l.spec)for(const r of l.spec.runs)await figma.loadFontAsync(fontFor(r.font));section.fills=[{type:'SOLID',color:rgb(d.background)}];
for(const l of d.layers){let n;
if(l.construction==='TEXT'){n=await richText(section,l.spec);n.x=l.textPosition.x;n.y=l.textPosition.y;n.rotation=-l.rotation;}
else if(l.construction==='IMAGE'){const source=await figma.getNodeByIdAsync(l.assetNode);if(!source||!Array.isArray(source.fills))throw Error('clone_asset_missing');const fill=source.fills.find(f=>f.type==='IMAGE');if(!fill)throw Error('clone_asset_missing');if(l.imagePlacement){n=figma.createFrame();section.appendChild(n);n.resize(l.box.width,l.box.height);n.x=l.box.x;n.y=l.box.y;n.fills=[];n.clipsContent=false;const image=figma.createRectangle();n.appendChild(image);image.name='Owned product image';image.resize(l.imagePlacement.width,l.imagePlacement.height);image.fills=[{type:'IMAGE',imageHash:fill.imageHash,scaleMode:'FILL'}];image.x=l.imagePlacement.x-l.box.x;image.y=l.imagePlacement.y-l.box.y;image.rotation=-l.imagePlacement.rotation;}else{n=figma.createRectangle();section.appendChild(n);n.resize(l.box.width,l.box.height);n.fills=[{type:'IMAGE',imageHash:fill.imageHash,scaleMode:l.imageFit}];n.x=l.box.x;n.y=l.box.y;n.rotation=-l.rotation;}n.setSharedPluginData('gros','asset',l.assetUrl);n.setSharedPluginData('gros','imageHash',fill.imageHash);}
else if(l.construction==='ICON'){if(!l.iconSvg)throw Error('clone_native_icon_missing');n=figma.createFrame();section.appendChild(n);n.resize(l.box.width,l.box.height);n.x=l.box.x;n.y=l.box.y;n.fills=[];n.clipsContent=false;const icon=figma.createNodeFromSvg(l.iconSvg);n.appendChild(icon);icon.rescale(Math.min(l.box.width/24,l.box.height/24));icon.x=(l.box.width-icon.width)/2;icon.y=(l.box.height-icon.height)/2;createdNodeIds.push(icon.id);}else if(l.construction==='MEASURED_PATHS'){if(l.partIndex===0){n=figma.createFrame();section.appendChild(n);n.resize(l.box.width,l.box.height);n.x=l.box.x;n.y=l.box.y;n.fills=[];n.clipsContent=false;}else{n=section.children.find(c=>c.getSharedPluginData('gros','elementId')===l.element_id);if(!n||n.type!=='FRAME'||Number(n.getSharedPluginData('gros','clonePathNext'))!==l.partIndex)throw Error('clone_path_batch_changed');}const members=[];for(const p of l.paths){const svg=figma.createNodeFromSvg('<svg xmlns="http://www.w3.org/2000/svg" width="'+d.width+'" height="'+d.height+'" viewBox="0 0 '+d.width+' '+d.height+'"><path d="'+p.path+'" fill="'+p.colour+'"/></svg>');section.appendChild(svg);svg.x=0;svg.y=0;const parts=svg.findAllWithCriteria({types:['VECTOR']});for(const part of parts){const at=part.absoluteTransform;section.appendChild(part);part.x=at[0][2]-section.absoluteTransform[0][2];part.y=at[1][2]-section.absoluteTransform[1][2];if(p.gradient){const a=p.gradient.angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a);part.fills=[{type:'GRADIENT_LINEAR',gradientTransform:[[c,s,.5-.5*c-.5*s],[-s,c,.5+.5*s-.5*c]],gradientStops:p.gradient.stops.map(stop=>({position:stop.position,color:{...rgb(stop.colour),a:1}}))}];}members.push(part);}svg.remove();}if(!members.length)throw Error('clone_empty_vector');for(const part of members){const at=part.absoluteTransform;n.appendChild(part);part.x=at[0][2]-n.absoluteTransform[0][2];part.y=at[1][2]-n.absoluteTransform[1][2];createdNodeIds.push(part.id);}n.setSharedPluginData('gros','clonePathNext',String(l.partIndex+1));}
else if(l.construction==='RECTANGLE'||l.construction==='ELLIPSE'){n=l.construction==='ELLIPSE'?figma.createEllipse():figma.createRectangle();section.appendChild(n);n.resize(l.box.width,l.box.height);n.fills=[{type:'SOLID',color:rgb(l.colour)}];if(l.construction==='RECTANGLE')n.cornerRadius=Math.min(l.radius,l.box.width/2,l.box.height/2);n.x=l.box.x;n.y=l.box.y;n.rotation=-l.rotation;}
else{n=figma.createFrame();section.appendChild(n);n.resize(l.box.width,l.box.height);n.x=l.box.x;n.y=l.box.y;n.fills=[];n.setSharedPluginData('gros','flag',l.construction==='ICON'?'Icon construction pending': 'Missing measured content');}
n.name=l.element_id+' / '+l.role;if(l.partIndex===0)createdNodeIds.push(n.id);n.setSharedPluginData('gros','elementId',l.element_id);n.setSharedPluginData('gros','logicalElementId',l.owner_id);n.setSharedPluginData('gros','sourceIds',JSON.stringify(l.sourceIds));n.setSharedPluginData('gros','role',l.role);n.setSharedPluginData('gros','link',l.link||'');n.setSharedPluginData('gros','alt',l.alt);n.setSharedPluginData('gros','sourceBox',JSON.stringify(l.box));n.setSharedPluginData('gros','rotation',String(l.rotation));if(l.link&&n.type==='TEXT')n.setRangeHyperlink(0,n.characters.length,{type:'URL',value:l.link});if(l.partIndex===l.partCount-1)nodes.push({id:n.id,elementId:l.element_id,type:n.type,box:{x:n.x,y:n.y,width:n.width,height:n.height},rotation:-n.rotation,flag:n.getSharedPluginData('gros','flag')});}
const next=d.offset+d.layers.length;section.setSharedPluginData('gros','cloneNext',String(next));if(next===d.total)section.setSharedPluginData('gros','cloneBuild',d.digest);return {sectionIndex:d.sectionIndex,sectionId:section.id,digest:d.digest,next,total:d.total,nodes,createdNodeIds};`
  if (code.length > 50000 || Buffer.byteLength(code) > 85000)
    throw Error('clone_native_section_requires_path_batches')
  return code
}
