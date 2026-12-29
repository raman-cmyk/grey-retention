/**
 * FLOW-FONTS-001 and 002: the fonts GROS may use beside the store's own, for
 * headlines and small accents, sorted by the feel they give. All are open
 * fonts from Google Fonts (free in emails), as Latin files. Real design packs
 * often use paid fonts: `closestCreative` finds the one that comes nearest.
 */
/** What Gmail and Outlook show, because they load no fonts: fonts that are on
 * the phone or computer already, as close as they come. */
export const backups = {
  serif: "Georgia, 'Times New Roman', serif",
  flared: 'Optima, Candara, Georgia, serif',
  sans: "'Avenir Next', 'Century Gothic', Arial, sans-serif",
  condensed:
    "'Avenir Next Condensed', Impact, 'Arial Narrow', sans-serif-condensed, Arial, sans-serif",
  bold: "'Arial Black', Arial, Helvetica, sans-serif",
  deco: "Futura, 'Century Gothic', Arial, sans-serif",
  slab: "Rockwell, 'Roboto Slab', Georgia, serif",
  rounded: "'Arial Rounded MT Bold', Verdana, Arial, sans-serif",
  mono: "'Courier New', Courier, monospace",
  hand: "'Bradley Hand', 'Segoe Print', cursive",
  marker: "'Marker Felt', 'Segoe Print', cursive",
  brush: "'Brush Script MT', 'Segoe Script', cursive",
  script: "'Snell Roundhand', 'Segoe Script', cursive"
}
type Kind = keyof typeof backups
export type CreativeFont = {
  family: string
  mood: string
  kind: Kind
  feel: string
  /** [weight, italic, file on fonts.gstatic.com]. A font with one weight also
   * serves as its own bold (`creativeFaces`). */
  files: readonly (readonly [number, boolean, string])[]
}

/** Family, kind, feel, then each file: its weights, "i" for italic, its path. */
const byMood: Record<string, [string, Kind, string, ...string[]][]> = {
  'Luxury and fashion': [
    [
      'Playfair Display',
      'serif',
      'Classic high-contrast serif, beautiful in italic',
      '400,700 playfairdisplay/v40/nuFiD-vYSZviVYUb_rj3ij__anPXDTzYgA',
      '400,700i playfairdisplay/v40/nuFkD-vYSZviVYUb_rj3ij__anPXDTnogkk7'
    ],
    [
      'Cormorant Garamond',
      'serif',
      'Thin, luxurious old-style serif for very large words',
      '500,700 cormorantgaramond/v21/co3bmX5slCNuHLi8bLeY9MK7whWMhyjYqXtK',
      '500,700i cormorantgaramond/v21/co3ZmX5slCNuHLi8bLeY9MK7whWMhyjYrEtImSo'
    ],
    [
      'Bodoni Moda',
      'serif',
      'Fashion magazine serif with hairlines',
      '400,700 bodonimoda/v28/aFTH7PxzY382XsXX63LUYL6GYFcan6NJrKp-VPj1KOxQ',
      '400i bodonimoda/v28/aFT07PxzY382XsXX63LUYJSPUqb0pL6OQqxrZLnVbvZedvJtj-V7tIaZKMNItnDI'
    ],
    [
      'Italiana',
      'serif',
      'Hairline-thin Italian elegance',
      '400 italiana/v21/QldNNTtLsx4E__B0XQmWaXw'
    ],
    [
      'Cinzel',
      'flared',
      'Roman capitals carved in stone, for jewelry and perfume',
      '400,700 cinzel/v26/8vIJ7ww63mVu7gt79mT7'
    ],
    [
      'Marcellus',
      'flared',
      'Calm flared letters, like a spa or a museum',
      '400 marcellus/v14/wEO_EBrOk8hQLDvIAF81VvoK'
    ],
    [
      'Tenor Sans',
      'sans',
      'Quiet, slim fashion sans',
      '400 tenorsans/v21/bx6ANxqUneKx06UkIXISn3V4Cg'
    ],
    [
      'Gilda Display',
      'serif',
      'Graceful classic serif with sharp feet',
      '400 gildadisplay/v20/t5tmIRoYMoaYG0WEOh7HwMeR3T7Prw'
    ]
  ],
  Magazine: [
    [
      'DM Serif Display',
      'serif',
      'Strong, friendly display serif',
      '400 dmserifdisplay/v17/-nFnOHM81r4j6k0gjAW3mujVU2B2G_Bx0g',
      '400i dmserifdisplay/v17/-nFhOHM81r4j6k0gjAW3mujVU2B2G_VB0PD2'
    ],
    [
      'Instrument Serif',
      'serif',
      'Slim, modern editorial serif, lovely in italic',
      '400 instrumentserif/v5/jizBRFtNs2ka5fXjeivQ4LroWlx-6zUTjg',
      '400i instrumentserif/v5/jizHRFtNs2ka5fXjeivQ4LroWlx-6zAjjH7M'
    ],
    [
      'Abril Fatface',
      'serif',
      'Heavy poster serif',
      '400 abrilfatface/v25/zOL64pLDlL1D99S8g8PtiKchq-dmjQ'
    ],
    [
      'Gloock',
      'serif',
      'High-contrast heavy headline serif, very current',
      '400 gloock/v8/Iurb6YFw84WUY4NJiBak'
    ],
    [
      'Newsreader',
      'serif',
      'Newspaper serif, serious and smart, fine in italic',
      '400,700 newsreader/v26/cY9VfjOCX1hbuyalUrK49dLac06G1ZGsZBtoBAbNJYQ',
      '400i newsreader/v26/cY9kfjOCX1hbuyalUrK439vogqC9yFZCYg7oRZaLP4obnf7fTXglsMwoT9ZHFjQ'
    ],
    [
      'Rozha One',
      'serif',
      'Extreme thick and thin, dramatic',
      '400 rozhaone/v17/AlZy_zVFtYP12Zncg2kRcn35'
    ]
  ],
  Heritage: [
    [
      'Libre Caslon Display',
      'serif',
      'Heritage serif, calm and refined',
      '400 librecaslondisplay/v18/TuGOUUFxWphYQ6YI6q9Xp61FQzxDRKmzr1lWfxk'
    ],
    [
      'IM Fell English',
      'serif',
      'Uneven old print, like an apothecary label',
      '400 imfellenglish/v14/Ktk1ALSLW8zDe0rthJysWrnLsAzHEKOY',
      '400i imfellenglish/v14/Ktk3ALSLW8zDe0rthJysWrnLsAzHFZOafYs'
    ],
    [
      'Libre Baskerville',
      'serif',
      'Trusted English book serif',
      '400,700 librebaskerville/v24/kmKnZrc3Hgbbcjq75U4uslyuy4kn0qNZaxM',
      '400i librebaskerville/v24/kmKWZrc3Hgbbcjq75U4uslyuy4kn0qNccR04_RUJeby2OU36SjNNluc'
    ],
    [
      'Grenze Gotisch',
      'serif',
      'Blackletter, for beer, tattoos and rock',
      '400,700 grenzegotisch/v20/Fh4sPjjqNDz1osh_jX9YfjudpDhNHa8'
    ]
  ],
  'Warm and handmade': [
    [
      'Fraunces',
      'serif',
      'Soft, warm serif with an old-time feel',
      '400,700 fraunces/v40/6NUu8FyLNQOQZAnv9bYEvDiIdE9Ea92uemAk_WBq8U_9v0c2Wa0K7iN7hzFUPJH58nib14c7qv8',
      '400i fraunces/v40/6NVf8FyLNQOQZAnv9ZwNjucMHVn85Ni7emAe9lKqZTnbB-gzTK0K1ChJdt9vIVYX9G37lvd9sPEKsxx664UJf1hLTc7RrU8'
    ],
    [
      'Young Serif',
      'serif',
      'Sturdy, warm, handmade serif',
      '400 youngserif/v2/3qTpojO2nS2VtkB3KtkQZ1t93kY'
    ],
    [
      'Lora',
      'serif',
      'Gentle bookish serif',
      '400,700 lora/v37/0QIvMX1D_JOuMwr7Iw',
      '400i lora/v37/0QI8MX1D_JOuMw_hLdO6T2wV9KnW-MoFoq92nA'
    ],
    [
      'Yeseva One',
      'serif',
      'Curvy, feminine, warm serif',
      '400 yesevaone/v24/OpNJno4ck8vc-xYpwWWxli1VWw'
    ],
    [
      'Gupter',
      'serif',
      'Narrow, bookish and a little quirky',
      '700 gupter/v18/2-cl9JNmxJqPO1Qs3bmrVc74',
      '400 gupter/v18/2-cm9JNmxJqPO1QkZpy-'
    ]
  ],
  'Clean and modern': [
    [
      'Archivo Black',
      'bold',
      'Wide, heavy, plain and confident',
      '400 archivoblack/v23/HTxqL289NzCGg4MzN6KJ7eW6CYyF_g'
    ],
    [
      'Bricolage Grotesque',
      'bold',
      'Characterful modern sans',
      '400,700 bricolagegrotesque/v10/3y9H6as8bTXq_nANBjzKo3IeZx8z6up5BeSl5jBNz_19PpbpMXuECpwUxJBOm_OJWiawA1Xphj5QY6cK'
    ],
    [
      'Space Grotesk',
      'sans',
      'Technical modern sans',
      '400,700 spacegrotesk/v22/V8mDoQDjQSkFtoMM3T6r8E7mPbF4Cw'
    ],
    [
      'Josefin Sans',
      'sans',
      'Slim geometric twenties sans',
      '300,700 josefinsans/v34/Qw3aZQNVED7rKGKxtqIqX5EUDXx4',
      '300i josefinsans/v34/Qw3JZQNVED7rKGKxtqIqX5EUCGZ2dIn0FyA96fCT6oJRLSzo'
    ],
    [
      'Outfit',
      'sans',
      'Round geometric sans, fresh and simple',
      '300,700 outfit/v15/QGYvz_MVcBeNP4NJtEtqUYTkntBJ'
    ],
    [
      'Urbanist',
      'sans',
      'Light, airy, calm modern sans',
      '300,800 urbanist/v18/L0x-DF02iFML4hGCyMqlbS0',
      '300i urbanist/v18/L0xtDF02iFML4hGCyMqgdyNEf6or5L2WA12pVamoY8A'
    ],
    [
      'Sora',
      'sans',
      'Wide, precise app-like sans',
      '300,700 sora/v17/xMQbuFFYT72XzQUpDg'
    ],
    [
      'Familjen Grotesk',
      'sans',
      'Nordic sans with odd little details',
      '400,700 familjengrotesk/v11/Qw3GZR9ZHiDnImG6-NEMQ41wby8WbHoEjw',
      '400i familjengrotesk/v11/Qw31ZR9ZHiDnImG6-NEMQ41wby8WbH8egZPOLG0oe9RBKsSuSVv0FQ'
    ]
  ],
  'Loud and sporty': [
    [
      'Bebas Neue',
      'condensed',
      'Tall capitals, clean and loud',
      '400 bebasneue/v16/JTUSjIg69CK48gW7PXoo9Wlhyw'
    ],
    [
      'Anton',
      'condensed',
      'Very heavy, tight, tall headline sans',
      '400 anton/v27/1Ptgg87LROyAm3Kz-C8'
    ],
    [
      'Oswald',
      'condensed',
      'Narrow, practical headline sans',
      '400,700 oswald/v57/TK3IWkUHHAIjg75cFRf3bXL8LICs1_Fv40pKlN4NNSeSASz7FmlWHYg'
    ],
    [
      'League Gothic',
      'condensed',
      'Very narrow vintage poster sans',
      '400 leaguegothic/v13/qFdR35CBi4tvBz81xy7WG7ep-BQAY7Krj7feObpH_9ahg9U'
    ],
    [
      'Barlow Condensed',
      'condensed',
      'Narrow, sporty and technical, italic for speed',
      '500 barlowcondensed/v13/HTxwL3I-JCGChYJ8VI-L6OO_au7B4-Lwz3bWuQ',
      '700 barlowcondensed/v13/HTxwL3I-JCGChYJ8VI-L6OO_au7B46r2z3bWuQ',
      '700i barlowcondensed/v13/HTxyL3I-JCGChYJ8VI-L6OO_au7B6xTrY3Tmu4kG'
    ],
    [
      'Big Shoulders Display',
      'condensed',
      'Tall industrial capitals',
      '700 bigshouldersdisplay/v24/fC1MPZJEZG-e9gHhdI4-NBbfd2ys3SjJCx12wPgf9g-_3F0YdWg8FFkwSA'
    ],
    [
      'Teko',
      'condensed',
      'Square, narrow scoreboard letters',
      '400,700 teko/v23/LYjNdG7kmE0gfaN9pQlEpVsHVQ'
    ],
    [
      'Antonio',
      'condensed',
      'Slim tall sans, elegant even when loud',
      '300,700 antonio/v22/gNMEW3NwSYq_9WD3yHQiFQ'
    ],
    [
      'Six Caps',
      'condensed',
      'Extremely tall and thin, for giant words',
      '400 sixcaps/v23/6ae_4KGrU7VR7bNmaYcV_3Q'
    ],
    [
      'Passion One',
      'condensed',
      'Chunky, tight and energetic',
      '400 passionone/v20/PbynFmL8HhTPqbjUzux3JEuR9ls'
    ],
    [
      'Racing Sans One',
      'condensed',
      'Slanted speed letters',
      '400 racingsansone/v17/sykr-yRtm7EvTrXNxkv5jfKKyDCAKHDn'
    ],
    [
      'Staatliches',
      'condensed',
      'Square poster capitals',
      '400 staatliches/v15/HI_OiY8KO6hCsQSoAPmtMYebvpA'
    ],
    [
      'Saira Stencil One',
      'bold',
      'Stencil, military and workshop',
      '400 sairastencilone/v19/SLXSc03I6HkvZGJ1GvvipLoYSTEL9DsLYQk'
    ]
  ],
  'Wide and futuristic': [
    [
      'Syne',
      'bold',
      'Wide and artistic',
      '700 syne/v24/8vIS7w4qzmVxsWxjBZRjr0FKM_3fvg6jTY8'
    ],
    [
      'Unbounded',
      'bold',
      'Very wide, rounded and futuristic',
      '400,700 unbounded/v12/Yq6W-LOTXCb04q32xlpwu8ZfvRQkSJZH'
    ],
    [
      'Dela Gothic One',
      'bold',
      'Fat, wide, Japanese poster weight',
      '400 delagothicone/v19/hESp6XxvMDRA-2eD0lXpDa6QkBA2QkEI'
    ],
    [
      'Krona One',
      'bold',
      'Wide calm capitals, tech and premium',
      '400 kronaone/v15/jAnEgHdjHcjgfIb1ZcUyNoWg'
    ],
    [
      'Michroma',
      'bold',
      'Space-age instrument panel',
      '400 michroma/v21/PN_zRfy9qWD8fEagAPg9pTk'
    ],
    [
      'Syncopate',
      'bold',
      'Wide thin club flyer letters',
      '700 syncopate/v24/pe0pMIuPIYBCpEV5eFdKvtKqBP5v',
      '400 syncopate/v24/pe0sMIuPIYBCpEV5eFdCBfe_'
    ],
    [
      'Orbitron',
      'bold',
      'Science fiction and gaming',
      '400,800 orbitron/v35/yMJRMIlzdpvBhQQL_Qq7dy0'
    ]
  ],
  'Playful and round': [
    [
      'Fredoka',
      'rounded',
      'Round and cheerful',
      '400,700 fredoka/v17/X7n64b87HvSqjb_WIi2yDCRwoQ_k7367_DWu89U'
    ],
    [
      'Baloo 2',
      'rounded',
      'Soft, round and friendly',
      '400,700 baloo2/v23/wXKrE3kTposypRyd51jcAA'
    ],
    [
      'Titan One',
      'rounded',
      'Big bubbly cartoon letters',
      '400 titanone/v17/mFTzWbsGxbbS_J5cQcjClDgm'
    ],
    [
      'Chewy',
      'rounded',
      'Hand-cut candy letters',
      '400 chewy/v18/uK_94ruUb-k-wn52KjI'
    ],
    [
      'DynaPuff',
      'rounded',
      'Puffy, squeezy, for kids and pets',
      '400,700 dynapuff/v9/z7NKdRvsZDIVHbYPMhZJ3HQ83UaSu4uhr7-zGcLp'
    ],
    [
      'Grandstander',
      'rounded',
      'Clean cartoon lettering',
      '400,800 grandstander/v20/ga6KawtA-GpSsTWrnNHPCSImajC7',
      '400i grandstander/v20/ga6ZawtA-GpSsTWrnNHPCSImbyq1fDGZrzwXGpf95zvstflC'
    ],
    [
      'Bagel Fat One',
      'rounded',
      'Fat, doughy and sweet',
      '400 bagelfatone/v2/hYkPPucsQOr5dy02WmQr5Zkd4Blsvw'
    ],
    [
      'Luckiest Guy',
      'bold',
      'Comic book shout',
      '400 luckiestguy/v25/_gP_1RrxsjcxVyin9l9n_j2hTd52'
    ]
  ],
  Retro: [
    [
      'Caprasimo',
      'serif',
      'Chubby seventies serif, playful',
      '400 caprasimo/v6/esDT31JQOPuXIUGBp72Ukp8D'
    ],
    [
      'Shrikhand',
      'rounded',
      'Fat retro italic, very playful',
      '400 shrikhand/v17/a8IbNovtLWfR7T7bMJwrA4KR'
    ],
    [
      'Righteous',
      'deco',
      'Seventies meets art deco, smooth',
      '400 righteous/v18/1cXxaUPXBpj2rGoU7C9WiHGF'
    ],
    [
      'Monoton',
      'deco',
      'Neon sign lines, for one or two large words',
      '400 monoton/v22/5h1aiZUrOngCibe4TkHLQg'
    ],
    [
      'Bungee',
      'bold',
      'City shop signs',
      '400 bungee/v17/N0bU2SZBIuF2PU_0DXR1'
    ],
    [
      'Chango',
      'rounded',
      'Fat, funky seventies letters',
      '400 chango/v29/2V0cKI0OB5U7WaJCyHe5'
    ],
    [
      'Yellowtail',
      'brush',
      'Fifties diner sign script',
      '400 yellowtail/v25/OZpGg_pnoDtINPfRIlLohlvHwQ'
    ],
    [
      'Limelight',
      'deco',
      'Old cinema, pure art deco',
      '400 limelight/v21/XLYkIZL7aopJVbZJHDuoOulH'
    ],
    [
      'Poiret One',
      'deco',
      'Thin art deco circles and lines',
      '400 poiretone/v18/UqyVK80NJXN4zfRgbdfbo55cVw'
    ]
  ],
  'Western and rustic': [
    [
      'Alfa Slab One',
      'slab',
      'Very heavy slab, bold and rustic',
      '400 alfaslabone/v21/6NUQ8FmMKwSEKjnm5-4v-4Jh2dJhew'
    ],
    [
      'Zilla Slab',
      'slab',
      'Clear, honest slab',
      '700 zillaslab/v12/dFa5ZfeM_74wlPZtksIFYoEf6HOpWw',
      '400 zillaslab/v12/dFa6ZfeM_74wlPZtksIFajo6_Q'
    ],
    ['Rye', 'slab', 'Wild West saloon', '400 rye/v17/r05XGLJT86YzEZ7t'],
    [
      'Ultra',
      'slab',
      'Extra fat wood type',
      '400 ultra/v25/zOLy4prXmrtY-uT9wrI'
    ],
    [
      'Bevan',
      'slab',
      'Strong old newspaper slab',
      '400 bevan/v26/4iCj6KZ0a9NXjG8dWCs',
      '400i bevan/v26/4iCt6KZ0a9NXjG8YaCnTsg'
    ],
    [
      'Arvo',
      'slab',
      'Clean outdoor slab',
      '400 arvo/v23/tDbD2oWUg0MKqScQ7Q',
      '700 arvo/v23/tDbM2oWUg0MKoZw1-LPK8w',
      '400i arvo/v23/tDbN2oWUg0MKqSIg75Tv'
    ]
  ],
  'Typewriter and tech': [
    [
      'Special Elite',
      'mono',
      'Worn old typewriter',
      '400 specialelite/v20/XLYgIZbkc4JPUL5CVArUVL0ntnAOSA'
    ],
    [
      'Courier Prime',
      'mono',
      'Clean screenplay typewriter',
      '400 courierprime/v11/u-450q2lgwslOqpF_6gQ8kELawFpWg',
      '700 courierprime/v11/u-4k0q2lgwslOqpF_6gQ8kELY7pMT-Dfqw',
      '400i courierprime/v11/u-4n0q2lgwslOqpF_6gQ8kELawRZWMf6'
    ],
    [
      'Space Mono',
      'mono',
      'Quirky retro computer',
      '700 spacemono/v17/i7dMIFZifjKcF5UAWdDRaPpZUFWaHg',
      '400 spacemono/v17/i7dPIFZifjKcF5UAWdDRYEF8RQ',
      '400i spacemono/v17/i7dNIFZifjKcF5UAWdDRYERMR3K_'
    ],
    [
      'DM Mono',
      'mono',
      'Soft, quiet label and receipt letters',
      '400 dmmono/v16/aFTU7PB1QTsUX8KYthqQBA',
      '400i dmmono/v16/aFTW7PB1QTsUX8KYth-gBqSI'
    ],
    [
      'Pixelify Sans',
      'mono',
      'Friendly pixels, gaming',
      '400,700 pixelifysans/v3/CHylV-3HFUT7aC4iv1TxGDR9Jn0Ei0tUaJxP2A'
    ]
  ],
  Handwriting: [
    [
      'Caveat',
      'hand',
      'Quick natural handwriting',
      '400,700 caveat/v23/Wnz6HAc5bAfYB2Q7ZjYY'
    ],
    [
      'Reenie Beanie',
      'hand',
      'Loose ballpoint scribble',
      '400 reeniebeanie/v22/z7NSdR76eDkaJKZJFkkjuvWxXPq1qw'
    ],
    [
      'Shadows Into Light',
      'hand',
      'Neat, light, friendly note',
      '400 shadowsintolight/v22/UqyNK9UOIntux_czAvDQx_ZcHqZXBNQzdcD5'
    ],
    [
      'Gochi Hand',
      'hand',
      'Round teenage handwriting',
      '400 gochihand/v27/hES06XlsOjtJsgCkx1Pkfon_-w'
    ],
    [
      'Homemade Apple',
      'hand',
      'Real old letter in ink',
      '400 homemadeapple/v24/Qw3EZQFXECDrI2q789EKQZJob0x6XHg'
    ],
    [
      'Nothing You Could Do',
      'hand',
      'Quick personal note',
      '400 nothingyoucoulddo/v21/oY1B8fbBpaP5OX3DtrRYf_Q2BPB1SnfZb3OOnVs'
    ]
  ],
  'Brush and marker': [
    [
      'Permanent Marker',
      'marker',
      'Thick marker pen',
      '400 permanentmarker/v16/Fh4uPib9Iyv2ucM6pGQMWimMp004La2Cfw'
    ],
    [
      'Covered By Your Grace',
      'marker',
      'Narrow felt pen capitals',
      '400 coveredbyyourgrace/v17/QGYwz-AZahWOJJI9kykWW9mD6opopoqXSOSEEQgs'
    ],
    [
      'Rock Salt',
      'marker',
      'Rough, scratchy, surf and rock',
      '400 rocksalt/v24/MwQ0bhv11fWD6QsAVOZrt0M6'
    ],
    [
      'Kaushan Script',
      'brush',
      'Fast brush with energy',
      '400 kaushanscript/v19/vm8vdRfvXFLG3OLnsO15WYS5DG74wNI'
    ],
    [
      'Knewave',
      'brush',
      'Thick painted surf brush',
      '400 knewave/v15/sykz-yx0lLcxQaSIhS23-w'
    ]
  ],
  'Romantic script': [
    [
      'Dancing Script',
      'script',
      'Lively joined script',
      '400,700 dancingscript/v29/If2RXTr6YS-zF4S-kcSWSVi_szLgiuE'
    ],
    [
      'Parisienne',
      'script',
      'Romantic formal script',
      '400 parisienne/v14/E21i_d3kivvAkxhLEVZpQyhwDw'
    ],
    [
      'Sacramento',
      'script',
      'Thin flowing signature script',
      '400 sacramento/v17/buEzpo6gcdjy0EiZMBUG4C0f_Q'
    ],
    [
      'Great Vibes',
      'script',
      'Flowing wedding script with large swashes',
      '400 greatvibes/v21/RWmMoKWR9v4ksMfaWd_JN9XFiaQ'
    ],
    [
      'Pinyon Script',
      'script',
      'Formal English roundhand',
      '400 pinyonscript/v24/6xKpdSJbL9-e9LuoeQiDRQR8WOXaOg'
    ],
    [
      'Mrs Saint Delafield',
      'script',
      'Dramatic real signature',
      '400 mrssaintdelafield/v14/v6-IGZDIOVXH9xtmTZfRagunqBw5WC62QKknLw'
    ],
    [
      'Italianno',
      'script',
      'Light, narrow, charming script',
      '400 italianno/v18/dg4n_p3sv6gCJkwzT6RXiJwo'
    ]
  ]
}
export const creativeFonts: readonly CreativeFont[] = Object.entries(
  byMood
).flatMap(([mood, fonts]) =>
  fonts.map(([family, kind, feel, ...files]) => ({
    family,
    mood,
    kind,
    feel,
    files: files.flatMap((file) => {
      const [weights = '', path = ''] = file.split(' ')
      return weights
        .replace('i', '')
        .split(',')
        .map(
          (weight) =>
            [Number(weight), weights.endsWith('i'), `${path}.woff2`] as const
        )
    })
  }))
)
const byName = new Map(creativeFonts.map((f) => [f.family.toLowerCase(), f]))

/** Fonts brands often pay for, and the open one that comes nearest. */
const near: readonly (readonly [RegExp, string])[] = [
  [/recoleta|souvenir|windsor|cooper light|gooper/i, 'Fraunces'],
  [/cooper|chunk/i, 'Caprasimo'],
  [/didot|bodoni|saol|\bogg\b/i, 'Bodoni Moda'],
  [/trajan|optima|albertus/i, 'Cinzel'],
  [/peignot|broadway/i, 'Limelight'],
  [/fell|caslon antique/i, 'IM Fell English'],
  [/canela|garamond|cormorant|romie|freight/i, 'Cormorant Garamond'],
  [/noe display|domaine|cheltenham/i, 'Gloock'],
  [
    /editorial new|gt super|tiempos|chronicle|lyon|schnyder/i,
    'Instrument Serif'
  ],
  [/caslon/i, 'Libre Caslon Display'],
  [/baskerville/i, 'Libre Baskerville'],
  [/merriweather|georgia pro/i, 'Lora'],
  [/typewriter|trixie|remington/i, 'Special Elite'],
  [/courier|pitch|\bmono\b|monospace/i, 'DM Mono'],
  [/eurostile|microgramma/i, 'Michroma'],
  [/monument|druk wide|extended|expanded|\bwide\b/i, 'Unbounded'],
  [/stencil/i, 'Saira Stencil One'],
  [/druk|impact|compacta|champion/i, 'Anton'],
  [/knockout|tungsten|alternate gothic/i, 'League Gothic'],
  [/condensed|compressed|narrow|trade gothic|\bdin\b/i, 'Oswald'],
  [/fraktur|blackletter|old english/i, 'Grenze Gotisch'],
  [/marker/i, 'Permanent Marker'],
  [/brush|paint/i, 'Kaushan Script'],
  [/pacifico|lobster|diner/i, 'Yellowtail'],
  [/signature|allura/i, 'Sacramento'],
  [/copperplate|edwardian|snell|wedding/i, 'Pinyon Script'],
  [/handwrit|\bhand\b|script|homemade/i, 'Caveat'],
  [/slab|rockwell|clarendon/i, 'Zilla Slab'],
  [/rounded|nunito|quicksand/i, 'Fredoka'],
  [/futura|avant garde|gilroy|gotham|circular/i, 'Outfit']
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
