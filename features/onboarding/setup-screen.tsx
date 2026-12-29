import type { ReactNode } from 'react'
import { ButtonLink } from '@/components/gros/button'
import { maxOffersOfTen } from '@/features/results/chosen-mix'
import { defaultDirection, defaultLetter } from './choices'
import type { SetupView } from './flow'
import { stepOf, type SetupPlace, type SetupStepKey } from './flow-model'
import {
  AnglesStep,
  CustomersStep,
  LookStep,
  ProductsStep
} from './setup-brand'
import { GrowthForm, WordsForm } from './setup-choices'
import { ClaudeStep, ConnectStep, LearnStep } from './setup-connect'
import { SetupError } from './setup-error'
import { CheckStep, ReadyStep } from './setup-finish'
import { SetupFrame } from './setup-frame'
import type { SetupExtras } from './setup-page'
import { Facts, OwnerOnly, setupPath, Title } from './setup-parts'
import { OffersStep, RivalsStep } from './setup-steps'
import { StepFocus } from './setup-title'
import { pickedVoice, voiceLines } from './voice-lines'

/**
 * Onboarding (UI-ONBb, ten steps since ONB-NEW-001) on the focused shell:
 * the rail shows the steps, each done or not by its own record (a done step
 * before Now links back; a step ahead never does), the right side the page
 * that is open, with one title and one main button. Only the owner gets the
 * buttons; staff see where setup is.
 */
export function SetupScreen({
  view,
  place,
  extras = {}
}: {
  view: SetupView
  place: SetupPlace
  /** What the open page reads for itself (`setupExtras`). */
  extras?: SetupExtras
}) {
  const flow = view.flow
  if (!flow)
    return (
      <SetupFrame>
        <SetupError
          title="Setup did not open"
          reason={
            view.state === 'demo'
              ? 'Nothing is kept in the demo. Sign in to set up your store.'
              : 'We could not read your setup just now. What you saved is safe.'
          }
          action={<ButtonLink href={setupPath()} label="Try again" />}
        />
      </SetupFrame>
    )
  return (
    <SetupFrame
      wide
      current={flow.current}
      shown={flow.steps.findIndex((s) => s.key === stepOf(place))}
      domain={place === 'connect' ? null : view.brand?.domain}
      steps={flow.steps.map((s, i) => ({
        name: s.name,
        done: s.done,
        // A step waits while its read runs; it opens like a done step.
        waiting: s.waiting ? waitingWords[s.key] : undefined,
        href:
          (s.done || s.waiting) && i < flow.current
            ? setupPath(s.key)
            : undefined
      }))}
    >
      <StepFocus step={place}>{page(place, view, extras)}</StepFocus>
    </SetupFrame>
  )
}

const waitingWords: Partial<Record<SetupStepKey, string>> = {
  look: 'Reading your website',
  products: 'Reading your products'
}

function page(
  place: SetupPlace,
  view: SetupView,
  extras: SetupExtras
): ReactNode {
  switch (place) {
    case 'connect':
      return <ConnectStep view={view} extras={extras} />
    case 'claude':
      return (
        <ClaudeStep
          view={view}
          claude={extras.claude}
          next={view.flow!.steps[0]!.done ? 'learn' : 'connect'}
        />
      )
    case 'learn':
      return <LearnStep view={view} extras={extras} />
    case 'look':
      return <LookStep view={view} extras={extras} />
    case 'products':
      return <ProductsStep view={view} extras={extras} />
    case 'customers':
      return <CustomersStep view={view} extras={extras} />
    case 'angles':
      return <AnglesStep view={view} extras={extras} />
    case 'words':
      return <WordsStep view={view} extras={extras} />
    case 'growth':
      return <GrowthStep view={view} />
    case 'offers':
      return <OffersStep view={view} />
    case 'rivals':
      return <RivalsStep view={view} rivals={extras.rivals ?? null} />
    case 'check':
      return <CheckStep view={view} extras={extras} />
    case 'ready':
      return <ReadyStep view={view} extras={extras} />
  }
}

function WordsStep({ view, extras }: { view: SetupView; extras: SetupExtras }) {
  const voice = view.brand?.voice ?? ''
  const pick = pickedVoice(voice)
  const known = extras.known
  const best = known?.products
    .filter((p) => !p.hiddenReason && p.image)
    .sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9))[0]
  return (
    <>
      <Title text="How you sound" />
      {view.owner ? (
        <WordsForm
          brand={view.brand?.name || view.workspaceName}
          logo={known?.logo.onLight ?? null}
          photo={best?.image ?? null}
          product={best?.title ?? null}
          founder={!!known?.facts.some((f) => f.topic === 'founder')}
          voice={voice}
          pick={pick}
          prohibitions={view.brand?.prohibitions ?? ''}
          letter={view.choices?.letter ?? defaultLetter}
        />
      ) : (
        <>
          <Facts
            items={[
              [
                'Voice',
                pick === null
                  ? 'Not chosen yet'
                  : (voiceLines.find((v) => v.key === pick)?.name ?? voice)
              ]
            ]}
          />
          <OwnerOnly />
        </>
      )}
    </>
  )
}

function GrowthStep({ view }: { view: SetupView }) {
  return (
    <>
      <Title text="Where is your brand going?" />
      {view.owner ? (
        <GrowthForm
          start={view.choices?.direction ?? defaultDirection}
          maxOffers={maxOffersOfTen}
        />
      ) : (
        <>
          <Facts
            items={[
              ['Direction', view.choices?.direction ? 'Set' : 'Not chosen yet']
            ]}
          />
          <OwnerOnly />
        </>
      )}
    </>
  )
}
