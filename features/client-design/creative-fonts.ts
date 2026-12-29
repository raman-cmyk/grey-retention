/**
 * FLOW-FONTS-001: the fonts GROS may use beside the store's own, for headlines
 * and small accents. All are open fonts from Google Fonts (free in emails), as
 * Latin files. Real design packs often use paid fonts: `closestCreative` finds
 * the one here that comes nearest.
 */
type Kind = 'serif' | 'condensed' | 'bold' | 'slab' | 'rounded' | 'script'
export type CreativeFont = {
  family: string
  kind: Kind
  feel: string
  /** [weight, italic, file on fonts.gstatic.com]. A font with one weight also
   * serves as its own bold (`creativeFaces`). */
  files: readonly (readonly [number, boolean, string])[]
}

/** What Gmail and Outlook show, because they load no fonts: fonts that are on
 * the phone or computer already, as close as they come. */
export const backups: Record<Kind, string> = {
  serif: "Georgia, 'Times New Roman', serif",
  condensed:
    "'Avenir Next Condensed', Impact, 'Arial Narrow', sans-serif-condensed, Arial, sans-serif",
  bold: "'Arial Black', Arial, Helvetica, sans-serif",
  slab: "Rockwell, 'Roboto Slab', Georgia, serif",
  rounded: "'Arial Rounded MT Bold', Verdana, Arial, sans-serif",
  script: "'Snell Roundhand', 'Segoe Script', cursive"
}

export const creativeFonts: readonly CreativeFont[] = [
  {
    family: 'Playfair Display',
    kind: 'serif',
    feel: 'Classic high-contrast serif, beautiful in italic',
    files: [
      [
        400,
        true,
        'playfairdisplay/v40/nuFkD-vYSZviVYUb_rj3ij__anPXDTnogkk7.woff2'
      ],
      [
        700,
        true,
        'playfairdisplay/v40/nuFkD-vYSZviVYUb_rj3ij__anPXDTnogkk7.woff2'
      ],
      [
        400,
        false,
        'playfairdisplay/v40/nuFiD-vYSZviVYUb_rj3ij__anPXDTzYgA.woff2'
      ],
      [
        700,
        false,
        'playfairdisplay/v40/nuFiD-vYSZviVYUb_rj3ij__anPXDTzYgA.woff2'
      ]
    ]
  },
  {
    family: 'Cormorant Garamond',
    kind: 'serif',
    feel: 'Thin, luxurious old-style serif for very large words',
    files: [
      [
        500,
        true,
        'cormorantgaramond/v21/co3ZmX5slCNuHLi8bLeY9MK7whWMhyjYrEtImSo.woff2'
      ],
      [
        700,
        true,
        'cormorantgaramond/v21/co3ZmX5slCNuHLi8bLeY9MK7whWMhyjYrEtImSo.woff2'
      ],
      [
        500,
        false,
        'cormorantgaramond/v21/co3bmX5slCNuHLi8bLeY9MK7whWMhyjYqXtK.woff2'
      ],
      [
        700,
        false,
        'cormorantgaramond/v21/co3bmX5slCNuHLi8bLeY9MK7whWMhyjYqXtK.woff2'
      ]
    ]
  },
  {
    family: 'DM Serif Display',
    kind: 'serif',
    feel: 'Strong, friendly display serif',
    files: [
      [
        400,
        true,
        'dmserifdisplay/v17/-nFhOHM81r4j6k0gjAW3mujVU2B2G_VB0PD2.woff2'
      ],
      [
        400,
        false,
        'dmserifdisplay/v17/-nFnOHM81r4j6k0gjAW3mujVU2B2G_Bx0g.woff2'
      ]
    ]
  },
  {
    family: 'Instrument Serif',
    kind: 'serif',
    feel: 'Slim, modern editorial serif, lovely in italic',
    files: [
      [
        400,
        true,
        'instrumentserif/v5/jizHRFtNs2ka5fXjeivQ4LroWlx-6zAjjH7M.woff2'
      ],
      [
        400,
        false,
        'instrumentserif/v5/jizBRFtNs2ka5fXjeivQ4LroWlx-6zUTjg.woff2'
      ]
    ]
  },
  {
    family: 'Bodoni Moda',
    kind: 'serif',
    feel: 'Fashion magazine serif with hairlines',
    files: [
      [
        400,
        true,
        'bodonimoda/v28/aFT07PxzY382XsXX63LUYJSPUqb0pL6OQqxrZLnVbvZedvJtj-V7tIaZKMNItnDI.woff2'
      ],
      [
        400,
        false,
        'bodonimoda/v28/aFTH7PxzY382XsXX63LUYL6GYFcan6NJrKp-VPj1KOxQ.woff2'
      ],
      [
        700,
        false,
        'bodonimoda/v28/aFTH7PxzY382XsXX63LUYL6GYFcan6NJrKp-VPj1KOxQ.woff2'
      ]
    ]
  },
  {
    family: 'Libre Caslon Display',
    kind: 'serif',
    feel: 'Heritage serif, calm and refined',
    files: [
      [
        400,
        false,
        'librecaslondisplay/v18/TuGOUUFxWphYQ6YI6q9Xp61FQzxDRKmzr1lWfxk.woff2'
      ]
    ]
  },
  {
    family: 'Fraunces',
    kind: 'serif',
    feel: 'Soft, warm serif with an old-time feel',
    files: [
      [
        400,
        true,
        'fraunces/v40/6NVf8FyLNQOQZAnv9ZwNjucMHVn85Ni7emAe9lKqZTnbB-gzTK0K1ChJdt9vIVYX9G37lvd9sPEKsxx664UJf1hLTc7RrU8.woff2'
      ],
      [
        400,
        false,
        'fraunces/v40/6NUu8FyLNQOQZAnv9bYEvDiIdE9Ea92uemAk_WBq8U_9v0c2Wa0K7iN7hzFUPJH58nib14c7qv8.woff2'
      ],
      [
        700,
        false,
        'fraunces/v40/6NUu8FyLNQOQZAnv9bYEvDiIdE9Ea92uemAk_WBq8U_9v0c2Wa0K7iN7hzFUPJH58nib14c7qv8.woff2'
      ]
    ]
  },
  {
    family: 'Young Serif',
    kind: 'serif',
    feel: 'Sturdy, warm, handmade serif',
    files: [[400, false, 'youngserif/v2/3qTpojO2nS2VtkB3KtkQZ1t93kY.woff2']]
  },
  {
    family: 'Lora',
    kind: 'serif',
    feel: 'Gentle bookish serif',
    files: [
      [400, true, 'lora/v37/0QI8MX1D_JOuMw_hLdO6T2wV9KnW-MoFoq92nA.woff2'],
      [400, false, 'lora/v37/0QIvMX1D_JOuMwr7Iw.woff2'],
      [700, false, 'lora/v37/0QIvMX1D_JOuMwr7Iw.woff2']
    ]
  },
  {
    family: 'Abril Fatface',
    kind: 'serif',
    feel: 'Heavy poster serif',
    files: [
      [400, false, 'abrilfatface/v25/zOL64pLDlL1D99S8g8PtiKchq-dmjQ.woff2']
    ]
  },
  {
    family: 'Caprasimo',
    kind: 'serif',
    feel: 'Chubby seventies serif, playful',
    files: [[400, false, 'caprasimo/v6/esDT31JQOPuXIUGBp72Ukp8D.woff2']]
  },
  {
    family: 'Bebas Neue',
    kind: 'condensed',
    feel: 'Tall capitals, clean and loud',
    files: [[400, false, 'bebasneue/v16/JTUSjIg69CK48gW7PXoo9Wlhyw.woff2']]
  },
  {
    family: 'Anton',
    kind: 'condensed',
    feel: 'Very heavy, tight, tall headline sans',
    files: [[400, false, 'anton/v27/1Ptgg87LROyAm3Kz-C8.woff2']]
  },
  {
    family: 'Oswald',
    kind: 'condensed',
    feel: 'Narrow, practical headline sans',
    files: [
      [
        400,
        false,
        'oswald/v57/TK3IWkUHHAIjg75cFRf3bXL8LICs1_Fv40pKlN4NNSeSASz7FmlWHYg.woff2'
      ],
      [
        700,
        false,
        'oswald/v57/TK3IWkUHHAIjg75cFRf3bXL8LICs1_Fv40pKlN4NNSeSASz7FmlWHYg.woff2'
      ]
    ]
  },
  {
    family: 'League Gothic',
    kind: 'condensed',
    feel: 'Very narrow vintage poster sans',
    files: [
      [
        400,
        false,
        'leaguegothic/v13/qFdR35CBi4tvBz81xy7WG7ep-BQAY7Krj7feObpH_9ahg9U.woff2'
      ]
    ]
  },
  {
    family: 'Barlow Condensed',
    kind: 'condensed',
    feel: 'Narrow, sporty and technical, italic for speed',
    files: [
      [
        700,
        true,
        'barlowcondensed/v13/HTxyL3I-JCGChYJ8VI-L6OO_au7B6xTrY3Tmu4kG.woff2'
      ],
      [
        500,
        false,
        'barlowcondensed/v13/HTxwL3I-JCGChYJ8VI-L6OO_au7B4-Lwz3bWuQ.woff2'
      ],
      [
        700,
        false,
        'barlowcondensed/v13/HTxwL3I-JCGChYJ8VI-L6OO_au7B46r2z3bWuQ.woff2'
      ]
    ]
  },
  {
    family: 'Big Shoulders Display',
    kind: 'condensed',
    feel: 'Tall industrial capitals',
    files: [
      [
        700,
        false,
        'bigshouldersdisplay/v24/fC1MPZJEZG-e9gHhdI4-NBbfd2ys3SjJCx12wPgf9g-_3F0YdWg8FFkwSA.woff2'
      ]
    ]
  },
  {
    family: 'Archivo Black',
    kind: 'bold',
    feel: 'Wide, heavy, plain and confident',
    files: [
      [400, false, 'archivoblack/v23/HTxqL289NzCGg4MzN6KJ7eW6CYyF_g.woff2']
    ]
  },
  {
    family: 'Syne',
    kind: 'bold',
    feel: 'Wide and artistic',
    files: [[700, false, 'syne/v24/8vIS7w4qzmVxsWxjBZRjr0FKM_3fvg6jTY8.woff2']]
  },
  {
    family: 'Unbounded',
    kind: 'bold',
    feel: 'Very wide, rounded and futuristic',
    files: [
      [400, false, 'unbounded/v12/Yq6W-LOTXCb04q32xlpwu8ZfvRQkSJZH.woff2'],
      [700, false, 'unbounded/v12/Yq6W-LOTXCb04q32xlpwu8ZfvRQkSJZH.woff2']
    ]
  },
  {
    family: 'Bricolage Grotesque',
    kind: 'bold',
    feel: 'Characterful modern sans',
    files: [
      [
        400,
        false,
        'bricolagegrotesque/v10/3y9H6as8bTXq_nANBjzKo3IeZx8z6up5BeSl5jBNz_19PpbpMXuECpwUxJBOm_OJWiawA1Xphj5QY6cK.woff2'
      ],
      [
        700,
        false,
        'bricolagegrotesque/v10/3y9H6as8bTXq_nANBjzKo3IeZx8z6up5BeSl5jBNz_19PpbpMXuECpwUxJBOm_OJWiawA1Xphj5QY6cK.woff2'
      ]
    ]
  },
  {
    family: 'Space Grotesk',
    kind: 'bold',
    feel: 'Technical modern sans',
    files: [
      [400, false, 'spacegrotesk/v22/V8mDoQDjQSkFtoMM3T6r8E7mPbF4Cw.woff2'],
      [700, false, 'spacegrotesk/v22/V8mDoQDjQSkFtoMM3T6r8E7mPbF4Cw.woff2']
    ]
  },
  {
    family: 'Alfa Slab One',
    kind: 'slab',
    feel: 'Very heavy slab, bold and rustic',
    files: [
      [400, false, 'alfaslabone/v21/6NUQ8FmMKwSEKjnm5-4v-4Jh2dJhew.woff2']
    ]
  },
  {
    family: 'Zilla Slab',
    kind: 'slab',
    feel: 'Clear, honest slab',
    files: [
      [400, false, 'zillaslab/v12/dFa6ZfeM_74wlPZtksIFajo6_Q.woff2'],
      [700, false, 'zillaslab/v12/dFa5ZfeM_74wlPZtksIFYoEf6HOpWw.woff2']
    ]
  },
  {
    family: 'Fredoka',
    kind: 'rounded',
    feel: 'Round and cheerful',
    files: [
      [400, false, 'fredoka/v17/X7n64b87HvSqjb_WIi2yDCRwoQ_k7367_DWu89U.woff2'],
      [700, false, 'fredoka/v17/X7n64b87HvSqjb_WIi2yDCRwoQ_k7367_DWu89U.woff2']
    ]
  },
  {
    family: 'Baloo 2',
    kind: 'rounded',
    feel: 'Soft, round and friendly',
    files: [
      [400, false, 'baloo2/v23/wXKrE3kTposypRyd51jcAA.woff2'],
      [700, false, 'baloo2/v23/wXKrE3kTposypRyd51jcAA.woff2']
    ]
  },
  {
    family: 'Shrikhand',
    kind: 'rounded',
    feel: 'Fat retro italic, very playful',
    files: [[400, false, 'shrikhand/v17/a8IbNovtLWfR7T7bMJwrA4KR.woff2']]
  },
  {
    family: 'Caveat',
    kind: 'script',
    feel: 'Quick natural handwriting',
    files: [
      [400, false, 'caveat/v23/Wnz6HAc5bAfYB2Q7ZjYY.woff2'],
      [700, false, 'caveat/v23/Wnz6HAc5bAfYB2Q7ZjYY.woff2']
    ]
  },
  {
    family: 'Dancing Script',
    kind: 'script',
    feel: 'Lively joined script',
    files: [
      [400, false, 'dancingscript/v29/If2RXTr6YS-zF4S-kcSWSVi_szLgiuE.woff2'],
      [700, false, 'dancingscript/v29/If2RXTr6YS-zF4S-kcSWSVi_szLgiuE.woff2']
    ]
  },
  {
    family: 'Parisienne',
    kind: 'script',
    feel: 'Romantic formal script',
    files: [[400, false, 'parisienne/v14/E21i_d3kivvAkxhLEVZpQyhwDw.woff2']]
  },
  {
    family: 'Sacramento',
    kind: 'script',
    feel: 'Thin flowing signature script',
    files: [[400, false, 'sacramento/v17/buEzpo6gcdjy0EiZMBUG4C0f_Q.woff2']]
  },
  {
    family: 'Permanent Marker',
    kind: 'script',
    feel: 'Thick marker pen',
    files: [
      [
        400,
        false,
        'permanentmarker/v16/Fh4uPib9Iyv2ucM6pGQMWimMp004La2Cfw.woff2'
      ]
    ]
  },
  {
    family: 'Reenie Beanie',
    kind: 'script',
    feel: 'Loose ballpoint scribble',
    files: [
      [400, false, 'reeniebeanie/v22/z7NSdR76eDkaJKZJFkkjuvWxXPq1qw.woff2']
    ]
  }
]
const byName = new Map(creativeFonts.map((f) => [f.family.toLowerCase(), f]))

/** Fonts brands often pay for, and the open one that comes nearest. */
const near: readonly (readonly [RegExp, string])[] = [
  [/recoleta|souvenir|windsor|cooper light|gooper/i, 'Fraunces'],
  [/cooper|chunk/i, 'Caprasimo'],
  [/didot|bodoni|saol|\bogg\b/i, 'Bodoni Moda'],
  [/canela|garamond|cormorant|romie|freight/i, 'Cormorant Garamond'],
  [
    /editorial new|gt super|tiempos|noe display|chronicle|lyon|schnyder/i,
    'Instrument Serif'
  ],
  [/caslon|baskerville/i, 'Libre Caslon Display'],
  [/merriweather|georgia pro/i, 'Lora'],
  [/monument|druk wide|extended|expanded/i, 'Unbounded'],
  [/druk|impact|compacta|champion/i, 'Anton'],
  [/knockout|tungsten|alternate gothic/i, 'League Gothic'],
  [/condensed|compressed|narrow|trade gothic|\bdin\b/i, 'Oswald'],
  [/marker|brush|paint/i, 'Permanent Marker'],
  [/signature|great vibes|allura/i, 'Sacramento'],
  [/handwrit|\bhand\b|script|pacifico|homemade/i, 'Caveat'],
  [/slab|rockwell|clarendon/i, 'Zilla Slab'],
  [/rounded|nunito|quicksand/i, 'Fredoka']
]
/** The font on the list for a name, or the nearest one; null: nothing like it. */
export const closestCreative = (name: string): CreativeFont | null =>
  byName.get(name.toLowerCase()) ??
  byName.get(
    near.find(([words]) => words.test(name))?.[1].toLowerCase() ?? ''
  ) ??
  null
export const creativeStack = (font: CreativeFont) =>
  `'${font.family}', ${backups[font.kind]}`
/** The font files as an email loads them. A font with one weight is its bold
 * too: no mail app then thickens it, and the backup can still be bold. */
export const creativeFaces = creativeFonts.flatMap(({ family, files }) =>
  files.flatMap(([weight, italic, path]) => {
    const alone = files.filter((file) => file[1] === italic).length === 1
    return (alone ? [400, 700] : [weight]).map((w) => ({
      family,
      url: `https://fonts.gstatic.com/s/${path}`,
      weight: w,
      italic
    }))
  })
)
