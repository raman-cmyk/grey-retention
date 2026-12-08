'use client'
import {
  createContext,
  useContext,
  useState,
  useCallback,
  type ReactNode
} from 'react'
type Request = { text: string }
const HomePromptContext = createContext<{
  request: Request | null
  choose: (text: string) => void
  consume: (request: Request) => void
} | null>(null)
/** Choosing an idea fills the composer. It never submits a model request or sends. */
export function HomePromptProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<Request | null>(null)
  const consume = useCallback(
    (used: Request) =>
      setRequest((current) => (current === used ? null : current)),
    []
  )
  return (
    <HomePromptContext.Provider
      value={{ request, choose: (text) => setRequest({ text }), consume }}
    >
      {children}
    </HomePromptContext.Provider>
  )
}
export const useHomePrompt = () => useContext(HomePromptContext)
