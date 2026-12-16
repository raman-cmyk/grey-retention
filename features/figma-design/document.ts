import { z } from 'zod'

/** Locked content and palette; arbitrary JavaScript is never accepted from a client. */
export const emailDesignSchema = z
  .object({
    id: z.uuid(),
    brand: z.string().min(1).max(35),
    eyebrow: z.string().max(60),
    headline: z.string().min(1).max(70),
    intro: z.string().min(1).max(220),
    cta: z.string().min(1).max(30),
    storyHeading: z.string().min(1).max(65),
    storyBody: z.string().min(1).max(300),
    closing: z.string().max(150),
    paper: z.string().regex(/^#[0-9a-f]{6}$/i),
    ink: z.string().regex(/^#[0-9a-f]{6}$/i),
    accent: z.string().regex(/^#[0-9a-f]{6}$/i)
  })
  .strict()
export type EmailDesign = z.infer<typeof emailDesignSchema>

/** Emits known Plugin API operations; JSON serialization protects all text values. */
export function nativeEmailCode(input: EmailDesign) {
  const design = emailDesignSchema.parse(input)
  return `const d=${JSON.stringify(design)};
const ids=[];
const color=hex=>({r:parseInt(hex.slice(1,3),16)/255,g:parseInt(hex.slice(3,5),16)/255,b:parseInt(hex.slice(5,7),16)/255});
const paint=hex=>[{type:'SOLID',color:color(hex)}];
await Promise.all([{family:'Inter',style:'Regular'},{family:'Inter',style:'Medium'},{family:'Cormorant Garamond',style:'Regular'}].map(f=>figma.loadFontAsync(f)));
function stack(name,width,padding,fill){const n=figma.createFrame();ids.push(n.id);n.name=name;n.layoutMode='VERTICAL';n.resize(width,100);n.primaryAxisSizingMode='AUTO';n.counterAxisSizingMode='FIXED';n.paddingTop=padding;n.paddingBottom=padding;n.paddingLeft=padding;n.paddingRight=padding;n.itemSpacing=20;n.fills=paint(fill);return n;}
function text(parent,name,value,width,size,hex,serif=false){const n=figma.createText();ids.push(n.id);n.name=name;n.fontName={family:serif?'Cormorant Garamond':'Inter',style:'Regular'};n.fontSize=size;n.lineHeight={unit:'PERCENT',value:serif?100:155};n.fills=paint(hex);n.resize(width,1);n.textAutoResize='HEIGHT';n.characters=value;parent.appendChild(n);return n;}
function button(parent,width){const n=figma.createFrame();ids.push(n.id);n.name='CTA';n.layoutMode='HORIZONTAL';n.paddingTop=15;n.paddingBottom=15;n.paddingLeft=24;n.paddingRight=24;n.primaryAxisSizingMode='AUTO';n.counterAxisSizingMode='AUTO';n.fills=paint(d.ink);text(n,'Button label',d.cta,Math.min(width-48,220),14,d.paper);parent.appendChild(n);return n;}
const output=[];
for(const width of [600,375]){
 const root=stack('GROS proof '+d.id+' / '+width,width,0,d.paper);root.x=width===600?200:1000;root.y=100;root.itemSpacing=0;root.clipsContent=true;
 const pad=width===600?44:28;const contentWidth=width-pad*2;
 const header=stack('Header',width,pad,d.paper);header.paddingBottom=20;root.appendChild(header);const logo=text(header,'Wordmark',d.brand.toUpperCase(),contentWidth,15,d.ink);logo.letterSpacing={unit:'PIXELS',value:3};
 const hero=stack('Hero',width,pad,d.paper);hero.paddingTop=20;hero.paddingBottom=44;hero.itemSpacing=24;root.appendChild(hero);
 const eye=text(hero,'Eyebrow',d.eyebrow.toUpperCase(),contentWidth,10,d.accent);eye.letterSpacing={unit:'PIXELS',value:2};
 text(hero,'Headline',d.headline,contentWidth,width===600?82:57,d.ink,true);
 text(hero,'Introduction',d.intro,contentWidth,width===600?17:16,d.ink);
 button(hero,contentWidth);
 const photo=figma.createRectangle();ids.push(photo.id);photo.name='Editorial photo';photo.resize(width,Math.round(width*0.84));photo.fills=paint('#d5c8b7');root.appendChild(photo);
 const story=stack('Story',width,pad,d.ink);story.itemSpacing=22;root.appendChild(story);
 const label=text(story,'Story label','A QUIETER WAY TO LIVE',contentWidth,10,d.paper);label.letterSpacing={unit:'PIXELS',value:2};
 text(story,'Story heading',d.storyHeading,contentWidth,width===600?54:42,d.paper,true);
 text(story,'Story body',d.storyBody,contentWidth,width===600?17:16,d.paper);
 const close=stack('Closing',width,pad,d.paper);root.appendChild(close);text(close,'Closing copy',d.closing,contentWidth,21,d.ink,true);button(close,contentWidth);
 const footer=stack('Footer',width,pad,d.paper);footer.paddingTop=8;footer.itemSpacing=12;root.appendChild(footer);text(footer,'Footer brand',d.brand.toUpperCase(),contentWidth,11,d.ink);text(footer,'Proof notice','Synthetic design proof · Not a live campaign',contentWidth,10,d.ink);
 output.push({width,frameId:root.id,photoId:photo.id,height:root.height,textCount:root.findAllWithCriteria({types:['TEXT']}).length});
}
return {proofId:d.id,createdNodeIds:ids,frames:output};`
}

export function verifyNativeEvidence(input: EmailDesign, evidence: unknown) {
  const parsed = z
    .object({
      proofId: z.string(),
      createdNodeIds: z.array(z.string()).min(20),
      frames: z
        .array(
          z.object({
            width: z.number(),
            frameId: z.string(),
            photoId: z.string(),
            height: z.number().positive(),
            textCount: z.number().int().min(10)
          })
        )
        .length(2)
    })
    .parse(evidence)
  if (
    parsed.proofId !== input.id ||
    parsed.frames[0].width !== 600 ||
    parsed.frames[1].width !== 375
  )
    throw new Error('proof_mismatch')
  if (new Set(parsed.createdNodeIds).size !== parsed.createdNodeIds.length)
    throw new Error('duplicate_node_ids')
  return parsed
}
