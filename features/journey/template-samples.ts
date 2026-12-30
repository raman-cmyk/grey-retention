import type { FlowKind } from './recipes'

/**
 * FLOW-LIB-001: the example emails and texts of GROS's own flow templates.
 * They belong to no brand: "Your store" stands where the store's name goes,
 * and the pictures are drawn. Each follows its recipe step (recipes.ts), so
 * the example is about what GROS will write. It never names a real price,
 * code, product, review or delivery promise.
 */
export const sampleGrounds = ['white', 'forest', 'lime', 'soft'] as const
export type SampleGround = (typeof sampleGrounds)[number]
export const sampleShapes = ['bottle', 'jar', 'box', 'bag'] as const
export type SampleShape = (typeof sampleShapes)[number]
export type SampleEmail = {
  ground: SampleGround
  title: string
  body: string
  /** Null: an email that asks for nothing. */
  button: string | null
  /** The drawn picture, above the words or below them. */
  picture?: { shape: SampleShape; first?: true }
  /** Three products, each with who or what it is for. */
  products?: string[]
  questions?: string[]
  tips?: string[]
  /** Where a customer's own words go. */
  quote?: string
  /** A design an admin uploaded: it shows instead (FLOW-TEMPLATES-001). */
  design?: string
}

export const sampleEmails: Record<FlowKind, SampleEmail[]> = {
  cart: [
    {
      ground: 'lime',
      title: 'Still thinking it over?',
      body: 'Your pick is one tap away.',
      button: 'Back to my cart',
      picture: { shape: 'bag' }
    },
    {
      ground: 'white',
      title: 'Before you decide',
      body: 'The things people ask us most.',
      button: 'See my pick again',
      questions: [
        'Is it right for me?',
        'How does shipping work?',
        'Can I return it?'
      ]
    }
  ],
  checkout: [
    {
      ground: 'forest',
      title: 'Your order is almost done',
      body: 'Pick up right where you stopped.',
      button: 'Finish my order',
      picture: { shape: 'box' }
    },
    {
      ground: 'soft',
      title: 'Any last questions?',
      body: 'Here are the answers before you pay.',
      button: 'Go to checkout',
      questions: [
        'How does shipping work?',
        'What if I change my mind?',
        'Who can help me?'
      ]
    }
  ],
  browse: [
    {
      ground: 'soft',
      title: 'Worth a second look',
      body: 'Here it is again, so you can find it.',
      button: 'Take a look',
      picture: { shape: 'bottle', first: true }
    },
    {
      ground: 'forest',
      title: 'Why people choose us',
      body: 'One good reason, in the words of a customer.',
      button: 'See it again',
      quote: 'Your customer’s own words go here.'
    }
  ],
  welcome: [
    {
      ground: 'forest',
      title: 'Hello, good to meet you',
      body: 'What you make, and who it is for.',
      button: 'Come on in',
      picture: { shape: 'jar', first: true }
    },
    {
      ground: 'soft',
      title: 'How it all started',
      body: 'The true story of your store: who makes it, how, and why it matters to you.',
      button: 'Read our story',
      picture: { shape: 'box' }
    },
    {
      ground: 'white',
      title: 'Not sure where to start?',
      body: 'Three good first picks.',
      button: 'See them all',
      products: ['For every day', 'For a fresh start', 'For a gift']
    }
  ],
  order: [
    {
      ground: 'lime',
      title: 'Thank you for your order',
      body: 'You made a good choice, and here is why.',
      button: 'Visit the store',
      picture: { shape: 'box' }
    },
    {
      ground: 'white',
      title: 'Get the most from it',
      body: 'Three simple tips.',
      button: 'More tips',
      tips: ['How to use it', 'How to store it', 'How to look after it']
    },
    {
      ground: 'forest',
      title: 'How is it going?',
      body: 'We hope you love it. If something is not right, tell us and we will help.',
      button: 'Get help'
    }
  ],
  winback: [
    {
      ground: 'soft',
      title: 'Good to see you again',
      body: 'It has been a while. Here is what to look at first.',
      button: 'Look around',
      products: ['For every day', 'For the weekend', 'For someone you like']
    },
    {
      ground: 'forest',
      title: 'Why people come back',
      body: 'One reason, told well.',
      button: 'Back to the store',
      quote: 'Your customer’s own words go here.'
    }
  ],
  lasttry: [
    {
      ground: 'white',
      title: 'It has been a while',
      body: 'If something was not right last time, we would like to help. If you just got busy, here is what people love now.',
      button: 'Visit the store',
      products: ['The favorite', 'The everyday pick', 'The little extra']
    },
    {
      ground: 'lime',
      title: 'One good reason to come back',
      body: 'Or three, to be exact.',
      button: 'See them',
      products: ['The one people love', 'The easy choice', 'The small treat']
    }
  ],
  firstproduct: [
    {
      ground: 'white',
      title: 'Which one is for you?',
      body: 'A short guide to choosing.',
      button: 'Find yours',
      products: [
        'If you are new to this',
        'If you want it simple',
        'If you want the best'
      ]
    },
    {
      ground: 'lime',
      title: 'What customers say',
      body: 'In their own words.',
      button: 'Pick your first one',
      quote: 'Your customer’s own words go here.'
    }
  ],
  visit: [
    {
      ground: 'soft',
      title: 'A good place to start',
      body: 'Three picks to make it easy.',
      button: 'See more',
      products: ['For every day', 'For a gift', 'For a fresh start']
    }
  ],
  restock: [
    {
      ground: 'lime',
      title: 'It is back',
      body: 'The one you asked for is in stock again.',
      button: 'Get it now',
      picture: { shape: 'bottle', first: true }
    }
  ],
  shipped: [
    {
      ground: 'forest',
      title: 'It is on its way',
      body: 'Something good to look forward to.',
      button: 'Get ready for it',
      picture: { shape: 'box' }
    }
  ],
  delivered: [
    {
      ground: 'white',
      title: 'Off to a good start',
      body: 'Two things to know before the first use.',
      button: 'Read more',
      tips: ['What to do first', 'What to expect']
    }
  ],
  checkin: [
    {
      ground: 'soft',
      title: 'How do you like it?',
      body: 'A few honest words help other people choose. Something not right? We will help.',
      button: 'Share my opinion',
      picture: { shape: 'jar' }
    }
  ],
  second: [
    {
      ground: 'lime',
      title: 'Good to have you back',
      body: 'A second order means a lot to a store like ours.',
      button: null,
      picture: { shape: 'bag' }
    }
  ],
  best: [
    {
      ground: 'forest',
      title: 'A real thank you',
      body: 'You keep coming back, and we noticed. Nothing to buy here. Just thank you.',
      button: null,
      picture: { shape: 'jar' }
    }
  ],
  again: [
    {
      ground: 'soft',
      title: 'What to try next',
      body: 'Three good ones for your next order.',
      button: 'See more',
      products: [
        'Goes well with others',
        'A small step up',
        'Something different'
      ]
    },
    {
      ground: 'white',
      title: 'One thing worth knowing',
      body: 'A useful tip about what you sell, told simply.',
      button: 'Visit the store',
      picture: { shape: 'bottle', first: true }
    }
  ],
  substart: [
    {
      ground: 'lime',
      title: 'Welcome, you are in',
      body: 'What being a subscriber means, and how to change something.',
      button: 'Get help',
      picture: { shape: 'box' }
    },
    {
      ground: 'white',
      title: 'Make it part of your day',
      body: 'Three easy habits.',
      button: 'More tips',
      tips: ['Pick a moment', 'Keep it close', 'Take your time']
    }
  ],
  subcheckin: [
    {
      ground: 'soft',
      title: 'How is it going so far?',
      body: 'Too much, too little or not the right pick? We can put that right.',
      button: 'Tell us'
    }
  ],
  subupcoming: [
    {
      ground: 'white',
      title: 'Your next box is coming up',
      body: 'Now is a good time to change something.',
      button: 'Get help with it',
      picture: { shape: 'box' }
    }
  ],
  subskipped: [
    {
      ground: 'soft',
      title: 'No problem at all',
      body: 'Take a break. We are here when you are ready.',
      button: 'Visit the store',
      tips: ['How to use up what you have']
    }
  ],
  subfailed: [
    {
      ground: 'white',
      title: 'Your payment did not go through',
      body: 'It happens. Here is how to put it right.',
      button: 'Get help'
    },
    {
      ground: 'soft',
      title: 'A short reminder',
      body: 'Your payment still needs a look. Already done? Then you can ignore this.',
      button: 'Get help'
    }
  ],
  subcancelled: [
    {
      ground: 'white',
      title: 'Thank you for being with us',
      body: 'One short question: what did not work for you?',
      button: 'Tell us'
    },
    {
      ground: 'lime',
      title: 'The door is open',
      body: 'Come by any time, with a subscription or without one.',
      button: 'Look around',
      products: ['For every day', 'For a gift', 'For a fresh start']
    }
  ]
}

/** The texts of a version with texts, in the order they go out. */
export const sampleTexts: Partial<Record<FlowKind, string[]>> = {
  welcome: [
    'Hi, it is Your store. Good to have you here. Come and look around: [link]',
    'Not sure where to begin? This is a good place: [link]'
  ],
  checkout: ['Still want what you picked? This takes you back to it: [link]'],
  cart: ['Still want what you picked? This takes you back to it: [link]'],
  again: ['Curious what else we have? Take a look: [link]'],
  substart: ['Thank you for being a subscriber. We are glad you are with us.'],
  subfailed: [
    'A payment for your subscription did not go through. We are happy to help: [link]',
    'Your payment still needs a look. Already fixed it? Then ignore this. [link]'
  ],
  winback: ['It has been a while. We would be glad to see you again: [link]']
}
