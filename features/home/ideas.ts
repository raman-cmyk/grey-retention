export const emailIdeas = [
  {
    key: 'product',
    title: 'Product spotlight',
    line: 'One product. One good reason to want it.',
    detail:
      'Build a focused email around a real product and the problem it solves.',
    prompt:
      'Help me pick one product from our catalog and draft a product spotlight email. Use verified product details, a clear customer benefit and one call to action. Show me the product choice before drafting.'
  },
  {
    key: 'story',
    title: 'Customer story',
    line: 'Let a real customer do the talking.',
    detail: 'Turn a genuine review into a story someone can see themselves in.',
    prompt:
      'Help me create a customer story email from a verified review or testimonial in our brand sources. Show the source before drafting. If no usable customer quote is available, ask me for one; do not invent a testimonial.'
  },
  {
    key: 'useful',
    title: 'Something useful',
    line: 'Give them a reason to keep opening.',
    detail:
      'A practical tip, a how-to or a small discovery connected to your products.',
    prompt:
      'Suggest a useful educational email based on our products and brand. Give me three grounded angles to choose from, then help me draft one without inventing claims.'
  },
  {
    key: 'offer',
    title: 'An offer',
    line: 'A clear offer with a real reason behind it.',
    detail: 'Make an approved offer the focus, with the details checked first.',
    prompt:
      'Help me choose an approved offer and draft an email around it. Check our real codes, discount limits and expiry first. Ask for missing offer details and do not invent urgency, prices or discounts.'
  }
] as const
