import { ArrowRight, MailCheck } from 'lucide-react'
import { Mark } from '@/components/gros/mark'

/** A product illustration, never presented as a generated or sent campaign. */
export function CampaignTransformation() {
  return (
    <figure
      aria-label="Illustration of GROS adapting a reference campaign to your brand"
      className="relative mx-auto flex min-h-[360px] w-full max-w-[600px] items-center justify-center px-3 py-8 sm:min-h-[440px] sm:px-7"
    >
      <div className="relative z-0 w-[44%] -rotate-6 rounded-xl bg-[#f6f4ef] p-4 text-[#566052] sm:p-5">
        <div className="mb-4 flex items-center gap-1.5" aria-hidden="true">
          <span className="size-1.5 rounded-full bg-[#bec4b9]" />
          <span className="size-1.5 rounded-full bg-[#bec4b9]" />
          <span className="size-1.5 rounded-full bg-[#bec4b9]" />
        </div>
        <p className="mb-5 text-center text-sm font-medium">
          A brand you follow
        </p>
        <div
          className="flex h-28 items-end justify-center gap-3 bg-[#e4e7df] pt-4 sm:h-36"
          aria-hidden="true"
        >
          <Bottle tone="#88917d" />
          <Bottle tone="#aeb6a1" small />
        </div>
        <p className="mt-4 text-center text-lg leading-tight font-semibold sm:text-2xl">
          Something
          <br />
          worth opening
        </p>
        <div
          className="mx-auto mt-4 h-2 w-4/5 rounded bg-[#d7dbd2]"
          aria-hidden="true"
        />
        <div
          className="mx-auto mt-2 h-2 w-3/5 rounded bg-[#d7dbd2]"
          aria-hidden="true"
        />
      </div>
      <div
        className="relative z-20 -mx-4 flex size-16 shrink-0 items-center justify-center rounded-full bg-[var(--lime)] ring-8 ring-[var(--forest)] sm:-mx-3 sm:size-20"
        aria-hidden="true"
      >
        <Mark size={44} />
      </div>
      <div className="relative z-10 w-[49%] rotate-3 overflow-hidden rounded-xl bg-[#fffef9] text-[var(--forest)]">
        <div className="flex items-center justify-between gap-2 bg-[var(--lime)] px-4 py-3">
          <span className="text-sm font-semibold">Made for your brand</span>
          <MailCheck size={17} aria-hidden="true" />
        </div>
        <div className="p-4 sm:p-5">
          <p className="mb-4 text-center text-base font-semibold">Your brand</p>
          <div
            className="flex h-32 items-end justify-center gap-3 bg-[#e3f8c4] pt-4 sm:h-44"
            aria-hidden="true"
          >
            <Bottle tone="#36543c" />
            <Bottle tone="#91b954" small />
          </div>
          <p className="mt-4 text-center text-[clamp(20px,2vw,30px)] leading-[1.05] font-semibold">
            Your next
            <br />
            can’t-miss drop
          </p>
          <div className="mx-auto mt-4 flex w-4/5 items-center justify-center gap-2 rounded-full bg-[var(--forest)] px-2 py-2 text-xs font-medium text-white">
            Discover the collection <ArrowRight size={13} aria-hidden="true" />
          </div>
        </div>
      </div>
      <figcaption className="absolute right-5 bottom-0 text-xs text-[#d0e3d2]">
        Campaign illustration
      </figcaption>
    </figure>
  )
}

function Bottle({ tone, small = false }: { tone: string; small?: boolean }) {
  return (
    <svg
      viewBox="0 0 70 130"
      className={small ? 'h-[78%] w-[32%]' : 'h-full w-[34%]'}
      aria-hidden="true"
    >
      <rect x="23" y="2" width="24" height="14" rx="3" fill="#203727" />
      <path
        d="M24 16h22v11c0 7 13 9 13 23v68c0 6-4 10-10 10H21c-6 0-10-4-10-10V50c0-14 13-16 13-23Z"
        fill={tone}
      />
      <rect x="17" y="61" width="36" height="42" rx="1" fill="#f9f8ed" />
      <path d="M25 73h20M25 79h20M28 91h14" stroke={tone} strokeWidth="2" />
    </svg>
  )
}
