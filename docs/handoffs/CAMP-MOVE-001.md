# CAMP-MOVE-001: move campaigns on the calendar

Status: review. Owner request, 30 December 2026: remove Paused from the mode switch; choose a campaign and move it to another day; "What to send next" becomes a small AI pill beside Plan month that opens above the calendar and pushes it down.

## What it does

- **Move**: drag a campaign, or click its move icon (calendar, list, campaign window) and then a day. A draft or idea moves at once and has Undo. A campaign that Klaviyo has scheduled asks first, because it moves in Klaviyo too. The time of day stays.
- **Mode switch**: Autopilot and Manual only. A store that was paused stays stopped, and says so, until the owner chooses. Nothing starts by itself.
- **GROS suggests**: the pill opens the "What to send next" panel in the page, between the toolbar and the calendar.

Not movable: sent campaigns, emails still being made, drafts that only Klaviyo has, GROS work items and old plan slots, and Klaviyo campaigns with a send time per person or more than one message.

## How a scheduled campaign moves

`move-service.ts` checks everything before Klaviyo is asked: offer, free day, weekly limit, send strategy, write lock. `move-worker.ts` then goes back to draft, schedules the new time and reads it back. Each step is saved before the request; after a lost answer it only reads, so it never schedules twice. `continueCampaignMove` runs after the answer; `/api/internal/campaign-delivery` finishes what was left and now also returns `moved`. If nothing was asked of Klaviyo, the old day stays. If Klaviyo refuses the new time, the campaign is a draft and does not send.

## Migration

`20261231235600_campaign_moves.sql`: table `campaign_moves` (owner reads his own rows, writes only through functions), `place_campaign`, `begin_campaign_move`, `claim_campaign_move`, `save_campaign_move`. Triggers: no delete while a campaign moves, no other campaign on the day it moves to, and the kept day follows a later schedule. `auto_build_candidates` now looks at the moved day.

## Contract changes

- `CampaignCard`: `move`, `moving`, `planned`.
- `checkSendWindow` accepts no audience; `buildDeliveryPreflight` has an optional `moving` argument.
- `/api/v1/campaign-delivery` `setMode` refuses `paused`. The database still knows the state.

## Checks

Unit tests for the worker, the service, the cards and the screen; pgTAP `campaign_moves.test.sql`; browser journey `tests/e2e/campaign-move.spec.ts`. Klaviyo was always a stand-in: **a move has not been tried on a real Klaviyo account**. On the live app it needs `KLAVIYO_WRITE_LOCK=unlocked`.
