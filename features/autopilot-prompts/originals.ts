import type { Industry } from '@/features/intelligence/taxonomy'

/**
 * AUTO-PROMPT-001: GROS's own first words for Autopilot, one per industry on
 * its fixed list, and the campaign strategies. A super admin changes them on
 * Admin, Autopilot. Written by the GROS team from general email practice; no
 * brand's words are in them.
 */
export const industryTexts: Record<Industry, string> = {
  apparel: `People buy clothes for how they will look and feel in them, and for the season they are in.
Plan around the season: new pieces early in it, full outfits in the middle, offers only near its end.
Show one outfit or one piece per email, not the whole store. Say how it fits, what it is made of and what to wear it with.
Mix new arrivals with best sellers. A best seller seen again sells more than a weak new piece.
Sizes sell out, so an email about one piece must be about a piece that is in stock.
Avoid a sale every week. It teaches people to wait.`,
  accessories: `Accessories are small, quick decisions and easy gifts. People buy them to finish an outfit or to treat someone.
Show the piece in use, beside what it goes with. One hero piece and two that match it work well.
Plan for gift moments early enough that the order still arrives in time.
Between them, use best sellers, what is new and how to wear it.
Talk about the material and the detail that makes it different. Keep the emails short.`,
  jewelry: `Jewelry is bought for meaning: a gift, a milestone, or a treat for oneself. Trust matters, because people cannot touch it first.
Plan the big gift moments first (Valentine’s Day, Mother’s Day, the end of year) and start two to three weeks before each.
Outside them, tell what a piece stands for, how it is made, how to care for it and how to layer it.
Use material, stone and plating words only exactly as the store gives them.
Keep discounts rare and small. They make a piece feel less special. Early access or a gift with an order suits better.`,
  skincare: `People buy skincare to solve one concern, and they want to understand it before they buy. They come back when the bottle is empty.
Teach first: one concern, one ingredient or one step of a routine per email, then the product that fits.
Show the routine in order, morning or evening, so one product leads to the next.
Follow the season: dry air in winter, sun and light textures in summer.
Use customers’ own words when the store has them.
Never promise a cure or a result in a number of days, and never use a medical claim the store did not give you.`,
  beauty: `Beauty is about play, looks and shades. People buy what they can picture on themselves.
Build each email around one look, one shade family or one product and show how to use it in a few steps.
New shades and small launches deserve their own email. Tease, launch, then show it on people.
Between launches, use best sellers, how to choose a shade and what customers say.
Seasons and parties are good reasons to write: summer, the end of year, a night out.
Do not promise results the store does not state.`,
  beauty_tools: `Tools cost more and are bought once, so people need to understand them and trust them.
Show how it works, how long it takes and how to use it safely, in simple steps. One use per email.
Answer the doubts: is it hard, does it hurt, what if it does not suit me. Use the store’s own guarantee when it has one.
For people who own the tool, write about care, refills and add-ons, not the tool again.
Use customers’ words more than superlatives. State results only as the store states them.`,
  haircare: `People choose haircare by hair type and by what bothers them: dry, frizzy, thin, coloured, curly.
Speak to one hair type or one concern per email and give the routine for it, with the order and how often.
Refills matter. A full bottle lasts one to three months, so a gentle reminder is useful, not pushy.
Follow the season: sun and sea in summer, dry air and hats in winter.
Bundles that make a full routine are easy to understand.
Never promise hair growth or a cure unless the store states it.`,
  supplements: `Trust and habit decide here. People need to know what it is, why it is in there and how to take it, and they buy again only if they keep taking it.
Teach one ingredient, one moment of the day or one habit per email. Keep it factual.
January, spring and the return after summer are strong moments for new habits.
Reminders to refill and subscribe suit people who already bought.
Never claim that a product treats, cures or prevents anything, and never name a disease. Use only claims the store itself makes.
Avoid fear and before and after stories.`,
  wellness: `People come for a calmer, better daily life. They follow brands that help them, not ones that push them.
Give something useful in most emails: a small ritual, a tip for sleep or a slow morning, then the product that belongs to it.
Keep the tone calm. No shouting, no countdowns.
January, the change of seasons and the busy end of year are good moments.
Gifts for someone who needs rest work well before Mother’s Day and the holidays.
No medical promises.`,
  fitness: `People buy when they feel ready to train, so motivation and timing matter. January, spring and September are the strongest moments.
Give a reason to move: a short workout, a goal for the week, how to use the gear. Then show the product.
Monday and early mornings suit motivation. Launches suit the middle of the week.
Speak to every level and never shame a body.
For clothing, talk about fit and how it holds up in training. For gear, talk about space, setup and care.
Customers who reached a goal are stronger than any claim. Use only true stories from the store.`,
  food_drink: `People buy with their appetite and buy again when it runs out.
Show the product being eaten or poured, and give a simple reason for today: a recipe, a pairing, a weekend.
Recipes and serving ideas are the best emails between offers.
Follow the season: warm and rich in winter, fresh and cold in summer. Plan for gatherings and gift boxes.
New flavours and small batches deserve their own email.
Say when to order so it arrives fresh and in time. Never make a health claim the store does not make.`,
  kitchen: `People buy kitchen things to cook better or to enjoy their kitchen more. Many are gifts.
Start from the dish, not the tool: what they can make this week, and what helps them do it.
Teach care and use. It gives owners a reason to open and shows others what they would get.
Plan around cooking moments: baking in winter, grilling in summer, big meals at the end of year, weddings and new homes.
Sets and things that go together are easy to choose.
Use real materials and sizes only.`,
  home: `Home things are considered purchases. People save ideas first and buy later, so inspire often and sell calmly.
Show a finished room or corner, then the pieces in it. One room or one mood per email.
Follow the season: light and fresh in spring, warm and layered in autumn, guests at the end of year.
Help them choose: size, material, how it looks with what they have.
Candles, textiles and small things are easy first orders and gifts.
Keep offers for big moments. Say clearly how delivery works for large items.`,
  pet: `The buyer loves the animal, and the animal is the hero. Warm and funny works.
Pick one pet need per email: food, play, walks, sleep, care. Say for which size or age it is.
Food and treats run out, so refill reminders help. Toys and clothes are for treats and seasons.
Good moments: birthdays, spring walks, hot days, fireworks, the first cold week, holiday gifts for the pet.
Customers’ own pet photos and words are the best proof, when the store has them.
Never give medical advice. Send people to their vet.`,
  baby: `Parents are tired, careful and short of time. Be gentle, clear and useful.
Write short emails about one stage or one daily moment: sleep, feeding, bath, going out. Say the age it is for.
Safety and materials come first. Use only the certificates and facts the store gives.
Babies grow, so the next size or stage is a natural reason to write.
Gifts matter: baby showers, first birthdays, the end of year. Speak to friends and grandparents then.
Never use fear or guilt, and never give medical advice.`,
  outdoor: `The season and the weather decide. People buy before a trip, so write one to three weeks ahead of the season.
Start from the trip: a weekend hike, a first camp, a cold morning. Then show the gear for it.
Lists and how-to emails do well: what to pack, how to layer, how to care for gear.
Talk about what the gear does in real use, with the store’s own numbers.
Clear the last season with one honest offer at its end, not with many small ones.
Respect for nature fits the reader. Say it only when the store really does something.`,
  electronics: `People compare and check before they buy. Clear facts win over big words.
One product and one use per email: what it does for them, then the two or three numbers that matter.
Answer the doubts: does it fit my device, how do I set it up, what about the warranty. Use the store’s own facts.
For people who bought, write about setup, tips and add-ons that really fit what they own.
Big sale days matter here: Black Friday, back to school, the end of year. Between them, use launches and how-to emails.
Never invent a specification.`,
  other: `Find out from the brand what people buy it for, and plan around that reason.
Send a mix: something useful, something new, what others love, and an offer only now and then.
One idea and one main product per email.
Do not send two emails of the same kind in a row, and do not follow an offer with another offer.
Use the seasons and the days that matter for what this store sells, and leave out the ones that do not.
When you are not sure, choose the calmer option.`
}

/** What a strategy says: when Autopilot uses it, and what it does then. */
export const strategyTexts: {
  id: string
  name: string
  when: string
  text: string
}[] = [
  {
    id: 'bestseller',
    name: 'Best seller in the spotlight',
    when: 'There is no news, and a product that sells well is in stock and was not the lead of an email in the last weeks.',
    text: `Lead with one best seller. Say why people choose it, in one clear reason.
Show it large, then answer the one question most people have before they buy it.
No discount. It sells without one.
Use the same product again only after four weeks, and then from a new angle.`
  },
  {
    id: 'launch',
    name: 'New product',
    when: 'The store added a product in the last weeks that it has not written about yet.',
    text: `Give the new product its own email. Say what it is, who it is for and what is different about it.
For a big launch plan up to three emails: a short look before, the launch, and what is good to know a few days later.
Do not mix it with other news and do not start with a discount.
Never say it is almost gone unless the store’s stock says so.`
  },
  {
    id: 'restock',
    name: 'Back in stock',
    when: 'A product people know was sold out and is in stock again.',
    text: `Keep it short: it is back, what it is, and the button.
Remind people in one line why it sold out or why it is loved, only if that is true.
Send it soon after the stock is in. No discount.`
  },
  {
    id: 'teach',
    name: 'Teach something useful',
    when: 'The last emails were about selling, or the product needs explaining. Use it at least once in every two weeks.',
    text: `Help the reader with one thing: how to use it, choose it, care for it, or get more from it.
Give the answer in the email itself, in three or four short steps.
Then show the one product that belongs to it, without pressure and without a discount.
Use only facts the store gives.`
  },
  {
    id: 'proof',
    name: 'Customers say it best',
    when: 'The store has real reviews or customer words for a product that is in stock.',
    text: `Let one strong customer line lead, word for word. Add one or two more that answer different doubts.
All of them are about the same product or need.
Never write, change or shorten a review so that it says something else.
Finish with the product they talk about.`
  },
  {
    id: 'offer',
    name: 'Short offer',
    when: 'The owner gave a discount code or an offer to use, and no offer was sent in the last two weeks.',
    text: `Say the offer first: what it is, on what, until when. Use only the owner’s own code and end date.
One reason for it (a season, a birthday, a thank you) makes it feel honest.
For an offer of three days or more, plan two emails: the start and the last day.
Do not send another offer in the two weeks after it.`
  },
  {
    id: 'holiday',
    name: 'Holiday or gift moment',
    when: 'A holiday that fits what this store sells is one to three weeks away.',
    text: `Start early enough that an order still arrives in time.
Plan ideas first, then help with choosing, then the last day to order, if the store gives one.
Help the giver: gifts by person or by price, five at most.
Skip holidays that have nothing to do with the store. Be careful with days that can hurt, such as Mother’s Day.`
  },
  {
    id: 'season',
    name: 'New season',
    when: 'The weather or the season changes in the next two weeks and the store sells something for it.',
    text: `Name the change people feel right now, then what helps with it.
Choose three products at most that belong together this season.
Send it at the start of the season, not in the middle.
Think of where the store’s customers live, because seasons are not the same everywhere.`
  },
  {
    id: 'together',
    name: 'Goes well together',
    when: 'Two or three products are often bought or used together, and all of them are in stock.',
    text: `Show the set as one idea: a routine, an outfit, a meal, a corner of a room.
Say what each part does in a few words.
Mention a set price or a saving only when the store really has one.`
  },
  {
    id: 'story',
    name: 'Brand story',
    when: 'The store has a true story it has not told lately: who makes it, how, or why. Once a month at most.',
    text: `Tell one small true story, as a person would tell it. One scene, not the whole history.
It may be plain text. It does not need a product, but one quiet link is fine.
No discount and no big words. Use only what the brand itself tells.`
  }
]
