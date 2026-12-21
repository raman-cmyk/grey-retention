import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { BrandBookContent } from '@/features/brand/onboarding/brand-book'
import type { Store } from '@/features/email/build/ports'
import type { GuidelineFile } from '@/features/brand/data/guidelines'
import { safeColor } from '@/features/email/blocks/brand'

const https = z.url().refine((s) => {
  const u = new URL(s)
  return u.protocol === 'https:' && !u.username && !u.password
})
export const workspaceSchema = z.strictObject({
  tenantId: z.uuid(),
  name: z.string().min(1).max(120),
  site: https,
  bookVersion: z.int().positive(),
  book: z.string().min(2).max(18000),
  colors: z.strictObject({
    ink: z.string().regex(/^#[a-f0-9]{6}$/),
    paper: z.string().regex(/^#[a-f0-9]{6}$/),
    accent: z.string().regex(/^#[a-f0-9]{6}$/)
  }),
  fonts: z.array(z.string().min(1).max(100)).min(1).max(12),
  logos: z.array(https).max(2),
  guidelines: z
    .array(
      z.strictObject({
        id: z.uuid(),
        name: z.string().max(200),
        pages: z.int().positive()
      })
    )
    .max(3)
})
export type BrandWorkspace = z.infer<typeof workspaceSchema>
export function workspaceSnapshot(input: {
  tenantId: string
  store: Store
  book: BrandBookContent
  bookVersion: number
  guidelines: GuidelineFile[]
}): BrandWorkspace {
  if (input.store.sample || input.book.sample)
    throw new Error('real_brand_required')
  return workspaceSchema.parse({
    tenantId: input.tenantId,
    name: input.store.brand.name,
    site: input.store.brand.site,
    bookVersion: input.bookVersion,
    book: JSON.stringify(input.book, null, 2),
    colors: {
      ink: safeColor(input.store.brand.ink, '#1a1a1a'),
      paper: safeColor(input.store.brand.background, '#ffffff'),
      accent: safeColor(input.store.brand.accent, '#1a1a1a')
    },
    fonts: [
      ...new Set([
        ...(input.store.fonts ?? []).map((f) => f.family),
        input.store.brand.font
      ])
    ],
    logos: [input.store.brand.logo, input.store.brand.logoOnDark].filter(
      Boolean
    ),
    guidelines: input.guidelines.map(({ id, name, pages }) => ({
      id,
      name,
      pages
    }))
  })
}
export function workspaceRevision(input: BrandWorkspace) {
  return createHash('sha256')
    .update(JSON.stringify(workspaceSchema.parse(input)))
    .digest('hex')
}
export function workspaceFileName(input: BrandWorkspace) {
  return `GROS · ${input.name} · Brand workspace`
}
/** One tenant owns the whole file. Never share a file among client brands. */
export function workspaceCode(input: BrandWorkspace) {
  const data = workspaceSchema.parse(input),
    revision = workspaceRevision(data)
  return String.raw`const d=${JSON.stringify(data)}, revision=${JSON.stringify(revision)};
const createdNodeIds=[],mutatedNodeIds=[];
const owner=figma.root.getSharedPluginData('gros','tenant');
if(owner&&owner!==d.tenantId)throw new Error('wrong_brand_file');
if(!owner&&figma.root.children.some(p=>p.children.length))throw new Error('nonempty_unbound_file');
figma.root.setSharedPluginData('gros','tenant',d.tenantId);mutatedNodeIds.push(figma.root.id);
const names=['01 Brand Guidelines','02 References','03 Campaigns'];const pages=[];
for(const name of names){let p=figma.root.children.find(p=>p.name===name);if(!p&&!owner&&name===names[0]){p=figma.root.children.find(p=>!p.children.length);if(p){p.name=name;mutatedNodeIds.push(p.id);}}if(!p){p=figma.createPage();p.name=name;createdNodeIds.push(p.id);}pages.push(p);}
const page=pages[0];await figma.setCurrentPageAsync(page);
if(page.getSharedPluginData('gros','revision')===revision)return {tenantId:d.tenantId,revision,pages:pages.map(p=>({id:p.id,name:p.name})),unchanged:true,createdNodeIds,mutatedNodeIds};
await figma.loadFontAsync({family:'Inter',style:'Regular'});
const color=hex=>({r:parseInt(hex.slice(1,3),16)/255,g:parseInt(hex.slice(3,5),16)/255,b:parseInt(hex.slice(5,7),16)/255});
const paint=hex=>[{type:'SOLID',color:color(hex)}];
const board=figma.createFrame();createdNodeIds.push(board.id);board.name=d.name+' / Brand Guidelines v'+d.bookVersion;board.layoutMode='VERTICAL';board.resize(1000,100);board.primaryAxisSizingMode='AUTO';board.counterAxisSizingMode='FIXED';board.paddingTop=48;board.paddingBottom=48;board.paddingLeft=48;board.paddingRight=48;board.itemSpacing=24;board.fills=paint(d.colors.paper);page.appendChild(board);board.x=120;board.y=120;
function text(value,size=16){const n=figma.createText();createdNodeIds.push(n.id);n.fontName={family:'Inter',style:'Regular'};n.fontSize=size;n.fills=paint(d.colors.ink);n.resize(904,1);n.textAutoResize='HEIGHT';n.characters=value;board.appendChild(n);return n;}
text(d.name,44);text(d.site+' · Brand book version '+d.bookVersion);
text('Palette',24);
for(const [role,hex] of Object.entries(d.colors)){const row=figma.createFrame();createdNodeIds.push(row.id);row.name=role+' '+hex;row.layoutMode='HORIZONTAL';row.resize(904,52);row.itemSpacing=20;row.fills=[];board.appendChild(row);const swatch=figma.createRectangle();createdNodeIds.push(swatch.id);swatch.resize(52,52);swatch.fills=paint(hex);row.appendChild(swatch);const label=figma.createText();createdNodeIds.push(label.id);label.fontName={family:'Inter',style:'Regular'};label.fontSize=18;label.characters=role+'  '+hex;label.fills=paint(d.colors.ink);row.appendChild(label);}
text('Typography',24);text(d.fonts.join(' · ')+'\nFonts are checked against Figma availability during each design. Substitutions are reported.');
text('Logo sources',24);text(d.logos.length?d.logos.join('\n'):'No logo asset recorded. Do not invent one.');
text('Guideline files',24);text(d.guidelines.length?d.guidelines.map(f=>f.name+' ('+f.pages+' pages) — stored in GROS; PDF contents are not automatically inferred.').join('\n'):'No guideline PDF has been uploaded. The approved Brand book and kit below are the current source.');
text('Brand knowledge and rules',24);text(d.book,14);
board.setSharedPluginData('gros','revision',revision);
// Preserve prior guideline boards as history; mark the current snapshot for design jobs.
page.setSharedPluginData('gros','revision',revision);page.setSharedPluginData('gros','snapshot',JSON.stringify(d));mutatedNodeIds.push(page.id);
return {tenantId:d.tenantId,revision,boardId:board.id,pages:pages.map(p=>({id:p.id,name:p.name})),createdNodeIds,mutatedNodeIds};`
}
