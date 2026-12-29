import {
  Bell,
  Box,
  CalendarClock,
  Compass,
  CreditCard,
  Eye,
  Hand,
  Heart,
  Hourglass,
  MessageCircle,
  PackageCheck,
  PackageOpen,
  Repeat,
  ShoppingBag,
  ShoppingCart,
  SkipForward,
  Smile,
  Star,
  Store,
  Trophy,
  Truck,
  Undo2,
  Workflow,
  XCircle,
  type LucideIcon
} from 'lucide-react'
import type { SlotKey, StageKey } from './map'

/** One icon per place on the journey, the same on every Flows page. */
export const slotIcons: Record<SlotKey, LucideIcon> = {
  welcome: Hand,
  firstProduct: Compass,
  checkout: CreditCard,
  cart: ShoppingCart,
  viewed: Eye,
  active: Store,
  backInStock: Bell,
  order: Heart,
  shipped: Truck,
  delivered: PackageCheck,
  checkIn: Star,
  again: ShoppingBag,
  second: Repeat,
  best: Trophy,
  subStarted: PackageOpen,
  subCheckIn: Smile,
  subUpcoming: Box,
  subSkipped: SkipForward,
  subFailed: CalendarClock,
  subCancelled: XCircle,
  winBack: Undo2,
  lost: Hourglass
}
/** A group whose people are not counted shows this, never another number. */
export const stageIcons: Record<StageKey, LucideIcon> = {
  visitors: MessageCircle,
  signedUp: Hand,
  left: ShoppingCart,
  first: Heart,
  repeat: Repeat,
  subscribers: PackageOpen,
  best: Trophy,
  leaving: Undo2,
  lost: Hourglass
}
/** A flow of the store's own that has no place on the journey. */
export const ownFlowIcon = Workflow
export const popupIcon = MessageCircle
