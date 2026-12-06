/** Schema slices remain labeled as partial; never invent or silently omit
 * required arguments while preparing a provider operation. */
export function toolSchemaView(
  input: Record<string, unknown>,
  pointer?: string | null
) {
  let selected: unknown = input
  if (pointer) {
    const path = pointer.replace(/^#/, '')
    if (!path.startsWith('/') || path.length > 1000)
      return { error: 'Use a JSON pointer such as #/properties/definition.' }
    for (const raw of path.slice(1).split('/')) {
      const key = raw.replace(/~1/g, '/').replace(/~0/g, '~')
      if (
        !selected ||
        typeof selected !== 'object' ||
        !Object.hasOwn(selected, key)
      )
        return { error: 'That schema path does not exist.' }
      selected = (selected as Record<string, unknown>)[key]
    }
  }
  if (JSON.stringify(selected).length <= 12000)
    return { schema: selected, complete: true, pointer: pointer ?? '#' }
  if (!selected || typeof selected !== 'object')
    return { error: 'This schema value is too large.' }
  const node = selected as Record<string, unknown>
  const properties =
    node.properties && typeof node.properties === 'object'
      ? (node.properties as Record<string, unknown>)
      : {}
  const outline = Object.fromEntries(
    Object.entries(properties)
      .slice(0, 100)
      .map(([key, value]) => {
        const p =
          value && typeof value === 'object'
            ? (value as Record<string, unknown>)
            : {}
        return [
          key,
          {
            type: p.type,
            enum: p.enum,
            $ref: p.$ref,
            description:
              typeof p.description === 'string'
                ? p.description.slice(0, 180)
                : undefined,
            properties:
              p.properties && typeof p.properties === 'object'
                ? Object.keys(p.properties)
                : undefined
          }
        ]
      })
  )
  return {
    schema: {
      type: node.type,
      $ref: node.$ref,
      required: node.required,
      properties: outline,
      definitions:
        node.$defs && typeof node.$defs === 'object'
          ? Object.keys(node.$defs)
          : undefined
    },
    complete: false,
    pointer: pointer ?? '#',
    note: 'Schema outline only. Read needed nested properties or $defs by setting question to their JSON pointer. Never guess missing fields.'
  }
}
