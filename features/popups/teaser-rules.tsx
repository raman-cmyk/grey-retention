'use client'

import type { DisplayRules, PopupContent } from './content'
import type { PanelProps } from './panel'
import { RowGroup, SelectRow, TextRow, TickRow } from './panel-rows'
import { textLimits } from './slots'

/** Before the popup opens, the button waits two seconds (`./loader`). */
export const buttonNeedsSeconds = 2

/** It would never show: the popup is already open by then. */
export const buttonTooLate = ({ display: d }: Pick<PopupContent, 'display'>) =>
  d.teaser &&
  (d.teaserTiming ?? 'after') !== 'after' &&
  d.mode === 'manual' &&
  d.delaySeconds < buttonNeedsSeconds

/** The small button that opens the popup, in the shop's corner. */
export function TeaserRules({
  draft,
  changeDraft,
  setValue,
  source,
  readOnly,
  goToStep
}: Pick<
  PanelProps,
  'draft' | 'changeDraft' | 'setValue' | 'source' | 'readOnly' | 'goToStep'
>) {
  const d = draft.display
  const set = (next: Partial<DisplayRules>) => {
    changeDraft({ ...draft, display: { ...d, ...next } })
    // The preview shows what he is changing.
    if (next.teaser !== false) goToStep('teaser')
  }
  return (
    <RowGroup title="Small button" field="teaser">
      <SelectRow
        label="Shows"
        spoken="Teaser"
        value={d.teaser ? (d.teaserTiming ?? 'after') : 'none'}
        disabled={readOnly}
        problem={
          buttonTooLate({ display: d })
            ? `For this, open the popup after ${buttonNeedsSeconds} seconds or later.`
            : null
        }
        onChange={(e) =>
          set(
            e.target.value === 'none'
              ? { teaser: false }
              : {
                  teaser: true,
                  teaserTiming: e.target.value as DisplayRules['teaserTiming']
                }
          )
        }
      >
        <option value="none">Never</option>
        <option value="after">After closing</option>
        <option value="before">Before opening</option>
        <option value="before_and_after">Before and after</option>
      </SelectRow>
      {d.teaser ? (
        <>
          <TextRow
            label="Text"
            spoken="Teaser text"
            field="teaserLabel"
            value={draft.values.teaserLabel}
            maxLength={textLimits.teaserLabel}
            disabled={readOnly}
            source={source('teaserLabel')}
            problem={
              draft.values.teaserLabel.trim() ? null : 'It needs words to show.'
            }
            onFocus={() => goToStep('teaser')}
            onText={(text) => setValue('teaserLabel', text)}
          />
          <SelectRow
            label="Position"
            spoken="Teaser position"
            value={d.teaserPosition ?? 'bottom_left'}
            disabled={readOnly}
            onChange={(e) =>
              set({
                teaserPosition: e.target.value as DisplayRules['teaserPosition']
              })
            }
          >
            <option value="bottom_left">Bottom left</option>
            <option value="bottom_right">Bottom right</option>
          </SelectRow>
          <SelectRow
            label="Shape"
            spoken="Teaser shape"
            value={d.teaserShape ?? 'pill'}
            disabled={readOnly}
            onChange={(e) =>
              set({
                teaserShape: e.target.value as DisplayRules['teaserShape']
              })
            }
          >
            <option value="pill">Round</option>
            <option value="rectangle">Square</option>
          </SelectRow>
          <TickRow
            label="Visitors can close it"
            checked={d.teaserClose ?? false}
            disabled={readOnly}
            onChange={(teaserClose) => set({ teaserClose })}
          />
        </>
      ) : null}
    </RowGroup>
  )
}
