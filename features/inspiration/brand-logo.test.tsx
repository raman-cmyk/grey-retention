import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { BrandLogo, iconFor } from './brand-logo'

const picture = (container: HTMLElement) => container.querySelector('img')

describe('a followed brand’s logo (INS-BRK-001)', () => {
  it('shows the logo from its site, then its site icon when that fails, then its letter', () => {
    const { container } = render(
      <BrandLogo
        name="Northwind"
        domain="northwind.example"
        logo="https://northwind.example/logo.png"
      />
    )
    expect(picture(container)).toHaveAttribute(
      'src',
      'https://northwind.example/logo.png'
    )
    expect(picture(container)).toHaveAttribute('referrerpolicy', 'no-referrer')
    fireEvent.error(picture(container)!)
    expect(picture(container)).toHaveAttribute(
      'src',
      iconFor('northwind.example')
    )
    fireEvent.error(picture(container)!)
    expect(picture(container)).toBeNull()
    expect(screen.getByText('N')).toBeInTheDocument()
  })

  it('asks for the site icon when no logo was found, and skips a blank globe', () => {
    const { container } = render(
      <BrandLogo name="quiet" domain="quiet.test" logo={null} />
    )
    expect(picture(container)).toHaveAttribute(
      'src',
      'https://www.google.com/s2/favicons?domain=quiet.test&sz=128'
    )
    const icon = picture(container)!
    Object.defineProperty(icon, 'naturalWidth', { value: 16 })
    fireEvent.load(icon)
    expect(picture(container)).toBeNull()
    expect(screen.getByText('Q')).toBeInTheDocument()
  })

  it('keeps a real site icon', () => {
    const { container } = render(
      <BrandLogo name="Fjord" domain="fjord.example" logo={null} />
    )
    const icon = picture(container)!
    Object.defineProperty(icon, 'naturalWidth', { value: 128 })
    fireEvent.load(icon)
    expect(picture(container)).toBe(icon)
  })
})

it('falls back when an image already failed before hydration attached handlers', () => {
  const complete = vi
    .spyOn(HTMLImageElement.prototype, 'complete', 'get')
    .mockReturnValue(true)
  const width = vi
    .spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get')
    .mockReturnValue(0)
  try {
    const { container } = render(
      <BrandLogo
        name="Orchard"
        domain="orchard.example"
        logo="https://orchard.example/logo.png"
        size="sm"
      />
    )
    expect(picture(container)).toBeNull()
    expect(screen.getByText('O')).toBeInTheDocument()
  } finally {
    complete.mockRestore()
    width.mockRestore()
  }
})
