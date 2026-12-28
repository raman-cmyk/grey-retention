'use client'

import { useState, type ComponentProps } from 'react'
import { Field } from '@/components/gros/input'

/**
 * A field that keeps what was typed when its form clears after an answer:
 * beside a secret, which must go, so a refused key is not all typed again.
 */
export function KeptField(props: ComponentProps<typeof Field>) {
  const [value, setValue] = useState('')
  return (
    <Field
      {...props}
      value={value}
      onChange={(e) => setValue(e.target.value)}
    />
  )
}
