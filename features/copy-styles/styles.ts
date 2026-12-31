/**
 * Copy styles (COPY-STYLE-001): the ways GROS can write for a store. The
 * owner picks one in setup (Words), after reading what it is and the same
 * four emails written in it.
 *
 * The picked style is kept as the brand's voice (`brand_profiles.voice`):
 * its `voice` is the text saved there, and a saved voice that is exactly
 * that text is this style. So never change a shipped `voice`: stores that
 * picked it would read as "My own words". Everything else can be improved.
 *
 * The examples are for one made-up blanket shop. They show the owner how a
 * style reads and are never given to a writer, who could copy them.
 */
export const exampleMoments = [
  { key: 'welcome', name: 'Welcome' },
  { key: 'launch', name: 'New product' },
  { key: 'offer', name: 'Offer' },
  { key: 'cart', name: 'Left in the cart' }
] as const
export type ExampleMoment = (typeof exampleMoments)[number]['key']

export type ExampleEmail = {
  subject: string
  headline: string
  body: readonly string[]
  button: string
}

export type CopyStyle = {
  key: string
  name: string
  /** One line in the style, on its card. */
  line: string
  /** What his emails will be like, in one or two plain sentences. */
  about: string
  /** How much of it: said in words, never as a promise of results. */
  length: string
  humor: string
  selling: string
  fits: string
  /** When another style is the better pick. */
  avoid: string
  /** Saved as the brand's voice, and read by every writer. */
  voice: string
  /** The writers' rules for it, shown to the owner as what GROS does. */
  does: readonly string[]
  never: readonly string[]
  examples: Record<ExampleMoment, ExampleEmail>
}

export const copyStyles = [
  {
    key: 'plain',
    name: 'Plain',
    line: 'Here is what it does, what is in it and what it costs.',
    about:
      'Your emails say what the product is and why it is useful, then stop. No hype and nothing to decode.',
    length: 'Short',
    humor: 'None',
    selling: 'Soft',
    fits: 'Everyday products, practical buyers and stores with clear facts to share',
    avoid: 'People buy from you mostly for the feeling or the look',
    voice:
      'Plain and direct. Short sentences, everyday words and exact facts. No hype, no jokes and no filler.',
    does: [
      'Puts the most useful fact in the subject and the first sentence',
      'Uses short sentences and everyday words',
      'Names the size, the material or the use instead of praising it'
    ],
    never: ['Hype words, jokes or wordplay', 'A long run-up before the point'],
    examples: {
      welcome: {
        subject: 'Welcome. Here is what we make',
        headline: 'We make wool blankets',
        body: [
          'Three sizes, five colors, one kind of wool.',
          'Not sure which size? Take the middle one. It covers two people on a sofa.'
        ],
        button: 'See the blankets'
      },
      launch: {
        subject: 'New: a blanket for one',
        headline: 'A smaller blanket, for one person',
        body: [
          'You asked for a size that fits a chair. This is it: 100 by 150 cm, in the same wool as the big one.',
          'It folds flat and fits in a drawer.'
        ],
        button: 'See the new size'
      },
      offer: {
        subject: '15% off blankets until Sunday',
        headline: '15% off every blanket',
        body: [
          'Use the code below at checkout. It works on all sizes and colors.',
          'It ends on Sunday night.'
        ],
        button: 'Pick a blanket'
      },
      cart: {
        subject: 'Your blanket is still in your cart',
        headline: 'You left this in your cart',
        body: [
          'The gray wool blanket, middle size.',
          'Your cart is saved, so you can finish where you stopped.'
        ],
        button: 'Go to my cart'
      }
    }
  },
  {
    key: 'warm',
    name: 'Warm',
    line: 'We made this for our own home first. Now it’s yours too.',
    about:
      'Your emails read like a note from someone who knows the customer. Kind, calm and never in a hurry.',
    length: 'Medium',
    humor: 'A light smile',
    selling: 'Soft',
    fits: 'Family brands, gifts, home, baby and anything made with care',
    avoid: 'Your customers want specs and speed',
    voice:
      'Warm and personal, like a note from a friend. Kind, calm and honest, with small details from daily life. Never pushy.',
    does: [
      'Talks to one person, as “you”',
      'Opens on a small moment from daily life',
      'Invites people to look instead of telling them to buy'
    ],
    never: ['Pressure or countdowns', 'Cold, official words'],
    examples: {
      welcome: {
        subject: 'So glad you’re here',
        headline: 'Come in, get comfortable',
        body: [
          'We started with one blanket on our own sofa, and everybody fought over it.',
          'Have a look around. If you want help choosing, just ask us.'
        ],
        button: 'Have a look'
      },
      launch: {
        subject: 'We made something for your reading chair',
        headline: 'A little blanket for the best seat in the house',
        body: [
          'You know that chair. The one with the good light, where the tea goes cold because the book is too good.',
          'This one was made for it.'
        ],
        button: 'Meet the small blanket'
      },
      offer: {
        subject: 'A little something from us',
        headline: '15% off, with a thank-you',
        body: [
          'The evenings are getting colder, and we thought this might help.',
          'The code is below. Use it for yourself, or for someone who always has cold feet.'
        ],
        button: 'Choose one'
      },
      cart: {
        subject: 'We kept it for you',
        headline: 'Still thinking about it?',
        body: [
          'That’s fine, a blanket is with you for a long time.',
          'Your gray one is waiting in your cart whenever you’re ready.'
        ],
        button: 'Back to my cart'
      }
    }
  },
  {
    key: 'funny',
    name: 'Funny',
    line: 'Your inbox called. It asked for one good email today.',
    about:
      'Your emails make people smile first and sell second. The jokes are about everyday life, and the facts stay correct.',
    length: 'Short',
    humor: 'In every email',
    selling: 'Medium',
    fits: 'Snacks, pets, gifts and brands that already joke with customers',
    avoid: 'You sell something people worry about, like health or safety',
    voice:
      'Playful and light. Short jokes about everyday life, never about the customer. The product facts stay serious and exact.',
    does: [
      'Puts one clear joke in the subject or the first line',
      'Laughs about everyday life, never about the customer',
      'Drops the jokes when the news is bad or serious'
    ],
    never: [
      'A joke about the price, the facts or the customer',
      'More than one joke in the same section'
    ],
    examples: {
      welcome: {
        subject: 'You’re in. No turning back',
        headline: 'Welcome to the blanket people',
        body: [
          'We make blankets. We talk about blankets. We are a lot of fun at parties.',
          'You’ll hear from us when we have something worth getting off the sofa for. Or staying on it.'
        ],
        button: 'See the blankets'
      },
      launch: {
        subject: 'Finally, a blanket nobody can steal',
        headline: 'One blanket. One person. Peace',
        body: [
          'We made a size for one, so sharing is no longer possible. Sorry. It’s just too small.',
          'Same wool as the big one, 100 by 150 cm.'
        ],
        button: 'Get my own'
      },
      offer: {
        subject: '15% off staying home',
        headline: 'Cancel your plans. It’s 15% off',
        body: [
          'Your sofa has been asking about you.',
          'The code is below and works until Sunday, which is also a very good day to do nothing.'
        ],
        button: 'Stay in'
      },
      cart: {
        subject: 'Your cart is getting cold',
        headline: 'You forgot the warm thing',
        body: [
          'The gray blanket is still in your cart. It’s fine. It’s a blanket, it knows how to lie around.',
          'It would rather do that at your place.'
        ],
        button: 'Bring it home'
      }
    }
  },
  {
    key: 'story',
    name: 'Storyteller',
    line: 'It started with a cold train and one borrowed blanket.',
    about:
      'Your emails open with a small true story from your store and lead to the product at the end. People read them for the story.',
    length: 'Long',
    humor: 'Now and then',
    selling: 'Soft',
    fits: 'Founder brands, handmade products and stores with a real story',
    avoid: 'You have little to tell yet, or customers want it quick',
    voice:
      'A storyteller. Opens on one concrete moment, follows it in a few short scenes and lets the product arrive as part of the story. True details only, told simply.',
    does: [
      'Opens in the middle of one moment, with a person, a place or a thing',
      'Builds only on what your store has really said about itself',
      'Brings in the product as part of the story, then gives one next step'
    ],
    never: [
      'An invented person, event or memory',
      'A story that has nothing to do with the product'
    ],
    examples: {
      welcome: {
        subject: 'The blanket that started this',
        headline: 'It started on a cold train',
        body: [
          'The heating was broken. A woman across the aisle took a wool blanket out of her bag and handed over half of it.',
          'We talked about that blanket for the rest of the trip. A year later, we made our own.'
        ],
        button: 'See what we make now'
      },
      launch: {
        subject: 'The one that was too small',
        headline: 'We cut it wrong. Then we kept it',
        body: [
          'The first small blanket was a mistake. Somebody read the wrong line on the paper.',
          'It stayed on the office chair all winter, and no one would give it back. So this year we cut it wrong on purpose.'
        ],
        button: 'See the small one'
      },
      offer: {
        subject: 'What we do every first cold week',
        headline: 'The first cold week of the year',
        body: [
          'Every year there is one morning when the whole workshop comes in wearing two sweaters.',
          'That is the day we send this email. 15% off, with the code below, until Sunday.'
        ],
        button: 'Get ready for the cold'
      },
      cart: {
        subject: 'It was almost yours',
        headline: 'You stopped at the last page',
        body: [
          'You found the gray one, picked the middle size and got as far as the cart. Then something happened. The phone, the door, dinner.',
          'The next part is up to you.'
        ],
        button: 'Finish the story'
      }
    }
  },
  {
    key: 'expert',
    name: 'Expert',
    line: 'Wool keeps you warm because of the air inside it.',
    about:
      'Your emails teach one useful thing and show how the product fits. People learn something even when they do not buy.',
    length: 'Medium to long',
    humor: 'None',
    selling: 'Soft',
    fits: 'Skincare, food, tools, supplements and products people compare first',
    avoid: 'The product needs no explaining',
    voice:
      'A patient expert. Teaches one useful thing at a time in everyday words, explains why it matters and then shows how the product fits. Exact, calm and never superior.',
    does: [
      'Teaches one thing the reader can use today',
      'Explains hard words in everyday language',
      'Uses only facts your store has given'
    ],
    never: ['Making the reader feel stupid', 'Several lessons in one email'],
    examples: {
      welcome: {
        subject: 'How to choose a blanket',
        headline: 'Start with where you’ll use it',
        body: [
          'For a sofa, look at the width: two people need about 150 cm. For a bed, look at the length, so it still covers your feet when you turn.',
          'We make both. The size guide shows which is which.'
        ],
        button: 'Open the size guide'
      },
      launch: {
        subject: 'Why a small blanket feels warmer',
        headline: 'Less blanket, less cold air',
        body: [
          'A big blanket on one person leaves gaps, and cold air comes in through the gaps.',
          'The new size, 100 by 150 cm, wraps around one person and stays closed.'
        ],
        button: 'See how it fits'
      },
      offer: {
        subject: 'What to check before you buy wool',
        headline: 'Three things to check, and 15% off',
        body: [
          'Look at the label for the share of wool. Look at the edge, which should be stitched. Then hold it to the light: a tight weave shows few gaps.',
          'Check ours the same way. The code is below, until Sunday.'
        ],
        button: 'Compare our blankets'
      },
      cart: {
        subject: 'Not sure about the size?',
        headline: 'A quick way to be sure',
        body: [
          'Measure your sofa seat from arm to arm. Under 160 cm, the middle size in your cart is the right one.',
          'Wider than that, take the large.'
        ],
        button: 'Check my cart'
      }
    }
  },
  {
    key: 'bold',
    name: 'Bold',
    line: 'Cold feet are a choice.',
    about:
      'Your emails are short, sure of themselves and a little daring. Big lines, few words, no apologies.',
    length: 'Very short',
    humor: 'Dry',
    selling: 'Direct',
    fits: 'Sports, streetwear, drinks and brands with a strong opinion',
    avoid: 'Your customers are looking for comfort or advice',
    voice:
      'Bold and sure. Very short sentences, strong verbs and a clear opinion. Says the big thing first and never apologizes for it. Confident about the product, never rude to people.',
    does: [
      'Opens with a line that takes a side',
      'Keeps sentences under about eight words',
      'Tells the reader plainly what to do next'
    ],
    never: [
      'Maybe, just or hopefully',
      'Insults, or claims that nobody can check'
    ],
    examples: {
      welcome: {
        subject: 'You picked a side. Good',
        headline: 'Warm beats cool',
        body: [
          'We make wool blankets. Heavy ones.',
          'No fluff. No fleece. Welcome.'
        ],
        button: 'See them all'
      },
      launch: {
        subject: 'Stop sharing',
        headline: 'Yours. Only yours',
        body: [
          'A blanket for one person. 100 by 150 cm. Real wool.',
          'Let them get their own.'
        ],
        button: 'Take it'
      },
      offer: {
        subject: '15% off. Winter won’t wait',
        headline: '15% off. Until Sunday',
        body: ['Every blanket. Every color. One code.', 'Monday is too late.'],
        button: 'Get warm'
      },
      cart: {
        subject: 'Finish it',
        headline: 'You already decided',
        body: ['The gray one. Middle size. Good choice.', 'Now make it yours.'],
        button: 'Check out'
      }
    }
  },
  {
    key: 'refined',
    name: 'Quiet and refined',
    line: 'Undyed wool. Woven slowly.',
    about:
      'Your emails say little and choose every word. They feel expensive because they never try to convince.',
    length: 'Very short',
    humor: 'None',
    selling: 'Very soft',
    fits: 'Jewelry, fragrance, design, fashion and higher prices',
    avoid: 'You sell on price, or run many offers',
    voice:
      'Quiet and refined. Few words, each one chosen. Describes material, light, touch and time instead of praising. Never explains too much, never pushes and never uses an exclamation mark.',
    does: [
      'Describes what you can see and touch',
      'Leaves space: few sentences, one thought each',
      'States an offer once, calmly'
    ],
    never: [
      'Exclamation marks or slang',
      'Words like luxury, exclusive or premium'
    ],
    examples: {
      welcome: {
        subject: 'Welcome',
        headline: 'Wool, and time',
        body: [
          'We make a small number of blankets, in colors taken from stone, moss and ash.',
          'They are meant to be kept.'
        ],
        button: 'View the collection'
      },
      launch: {
        subject: 'A smaller piece',
        headline: 'For one chair, by the window',
        body: [
          'The same wool, in a narrower width. It falls over the arm of a chair and stays there.',
          'In ash, moss and stone.'
        ],
        button: 'View the piece'
      },
      offer: {
        subject: 'For the season',
        headline: 'Fifteen percent, until Sunday',
        body: [
          'Once a year, we mark the first cold days.',
          'Your code is below.'
        ],
        button: 'View the collection'
      },
      cart: {
        subject: 'The gray blanket',
        headline: 'Set aside for you',
        body: [
          'Your selection is still in your cart.',
          'Take the time you need.'
        ],
        button: 'Return to it'
      }
    }
  },
  {
    key: 'solver',
    name: 'Problem solver',
    line: 'Cold every evening, even with the heating on?',
    about:
      'Your emails start with something that bothers the customer and show how the product fixes it. Clear, and easy to say yes to.',
    length: 'Medium',
    humor: 'None',
    selling: 'Medium',
    fits: 'Products that fix something: sleep, cleaning, comfort, beauty',
    avoid: 'People buy it for joy, not to fix something',
    voice:
      'A problem solver. Starts with one everyday problem the reader knows, in their own kind of words, then shows how the product takes it away and what changes. Honest about what it can do, never scary.',
    does: [
      'Names one real, everyday problem in the first line',
      'Shows how the product solves it, step by step',
      'Ends on what is easier afterwards'
    ],
    never: [
      'Scaring people or making a problem bigger than it is',
      'Promising more than your store’s own facts say'
    ],
    examples: {
      welcome: {
        subject: 'Always cold on the sofa?',
        headline: 'Let’s fix the cold sofa',
        body: [
          'You sit down, and ten minutes later your feet are cold. You turn up the heating, and the bedroom gets too hot.',
          'A wool blanket warms the person, not the whole house. Here is where to start.'
        ],
        button: 'Find my blanket'
      },
      launch: {
        subject: 'For when the blanket is always taken',
        headline: 'No more pulling from both sides',
        body: [
          'One blanket, two people, and somebody’s feet are always out.',
          'The new size is made for one person. Put one on each end of the sofa and the pulling stops.'
        ],
        button: 'See the size for one'
      },
      offer: {
        subject: 'Cold evenings, 15% easier',
        headline: 'Get warm before the cold gets worse',
        body: [
          'If you wait for the first really cold night, you spend it without a blanket.',
          'Take 15% off now with the code below. It works until Sunday.'
        ],
        button: 'Get ready now'
      },
      cart: {
        subject: 'Was something not clear?',
        headline: 'What stopped you?',
        body: [
          'If it was the size, the middle one covers two people. If it was the color, gray goes with most sofas.',
          'If it was just dinner time, your cart is still here.'
        ],
        button: 'Pick up where I left'
      }
    }
  },
  {
    key: 'deal',
    name: 'Offer first',
    line: '15% off everything. Ends Sunday.',
    about:
      'Your emails put the reason to buy now at the top: the offer, the price or the best seller. Clear and quick to act on.',
    length: 'Short',
    humor: 'None',
    selling: 'Strong',
    fits: 'Stores with a wide range, good prices and real offers',
    avoid: 'You rarely give a discount, or want to be known for quality',
    voice:
      'Clear and quick, with the reason to buy at the top. Says the offer or the best reason to buy in the first line, then what it covers and what to do. Energetic, exact and never shouting. Without an offer, leads with the product people buy most or the price.',
    does: [
      'Puts the offer or the best reason to buy in the subject',
      'Says exactly what is included and until when',
      'Uses only offers you approved, and leads with the product when there is none'
    ],
    never: [
      'A made-up discount, deadline or low stock',
      'All capitals or rows of exclamation marks'
    ],
    examples: {
      welcome: {
        subject: 'Welcome. Start with our best seller',
        headline: 'The blanket most people buy first',
        body: [
          'The gray wool blanket, middle size. It fits a sofa and a bed, so it is the easy first pick.',
          'See the price and all five colors.'
        ],
        button: 'Shop the best seller'
      },
      launch: {
        subject: 'New, and our lowest blanket price',
        headline: 'Real wool, smaller size, smaller price',
        body: [
          'The new blanket for one is the same wool as the big one, and it costs less because it is smaller.',
          'All five colors are in.'
        ],
        button: 'Shop the new size'
      },
      offer: {
        subject: '15% off every blanket. Ends Sunday',
        headline: '15% off every blanket',
        body: [
          'All sizes. All colors. One code.',
          'It ends on Sunday at midnight.'
        ],
        button: 'Shop 15% off'
      },
      cart: {
        subject: 'Your cart is ready to check out',
        headline: 'One step left',
        body: [
          'Gray wool blanket, middle size.',
          'It is in your cart. Checking out takes about a minute.'
        ],
        button: 'Check out now'
      }
    }
  },
  {
    key: 'insider',
    name: 'Insider',
    line: 'You’re hearing this before anyone else.',
    about:
      'Your emails make subscribers feel part of the group. They hear news early, see how things are made and get asked what they think.',
    length: 'Medium',
    humor: 'Now and then',
    selling: 'Medium',
    fits: 'Brands with fans, limited runs and new products often',
    avoid: 'You have little news, or most people buy once',
    voice:
      'An insider talking to the group. Shares what is going on behind the scenes, says “we” and “you” like people who know each other, and asks what they think. Relaxed and open. Says somebody is first only when that is true.',
    does: [
      'Shares something from behind the scenes',
      'Talks to subscribers as part of the group',
      'Says “first” or “early” only when it is true'
    ],
    never: [
      'Fake secrets or fake limits',
      'Making people who did not buy feel left out'
    ],
    examples: {
      welcome: {
        subject: 'You’re one of us now',
        headline: 'Here’s how it works in here',
        body: [
          'This list hears about new colors first. Sometimes we ask you to choose between two, and we do make the winner.',
          'Right now everybody is talking about the gray one.'
        ],
        button: 'See what we’re making'
      },
      launch: {
        subject: 'You asked. It’s here',
        headline: 'The small one is real',
        body: [
          'A lot of you wrote to us about a blanket for one person. We tried four sizes on the office chair.',
          'This one won. You’re seeing it before it goes on the front page.'
        ],
        button: 'Get the first look'
      },
      offer: {
        subject: 'For this list only',
        headline: 'A code for the people on this list',
        body: [
          '15% off, until Sunday. We are not putting this one on the website.',
          'Tell us which color you took. We’re curious.'
        ],
        button: 'Use my code'
      },
      cart: {
        subject: 'Good pick, by the way',
        headline: 'You have the team’s favorite in your cart',
        body: [
          'The gray one, middle size. It’s the one on the chair in our office.',
          'It’s still there if you want it.'
        ],
        button: 'Back to my cart'
      }
    }
  }
] as const satisfies readonly CopyStyle[]

export type CopyStyleKey = (typeof copyStyles)[number]['key']
export type VoicePick = CopyStyleKey | 'own'

export const copyStyleKeys = copyStyles.map((s) => s.key) as [
  CopyStyleKey,
  ...CopyStyleKey[]
]

export const copyStyle = (key: string): CopyStyle | null =>
  copyStyles.find((s) => s.key === key) ?? null

/** Which style a saved voice is; his own words when it is none of them. */
export const pickedVoice = (voice: string): VoicePick | null =>
  voice.trim()
    ? (copyStyles.find((s) => s.voice === voice.trim())?.key ?? 'own')
    : null
