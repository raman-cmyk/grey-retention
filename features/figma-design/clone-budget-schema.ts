import { z } from 'zod'
export const cloneDesignBudgetSchema = z.strictObject({
  ceilingMicro: z.int().nonnegative(),
  actualMicro: z.int().nonnegative(),
  heldMicro: z.int().nonnegative(),
  remainingMicro: z.int().nonnegative()
})
export const cloneDesignBudgetPauseSchema = cloneDesignBudgetSchema.extend({
  requiredMicro: z.int().positive()
})
export const cloneBudgetPauseMessage =
  "Paused at this design's spending limit. Saved work is preserved."
