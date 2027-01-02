/**
 * PICK-107: the email side of notifications, behind `NotificationPort`
 * (V2-000; it moved here from features/workflow/domain/contracts.ts, which
 * re-exports it, so lib needs nothing from features). The fake keeps each
 * email in memory and sends nothing. The live one is
 * features/gros-emails/notice-mailer.ts (EMAIL-SET-001).
 */
/** One email: `template` is the notice's kind, `idempotencyKey` its id. */
export type SentNotice = {
  tenantId: string
  recipientId: string
  template: string
  idempotencyKey: string
  /** The notice's own line, and the page of the app it opens. */
  message: string
  href: string | null
}

export interface NotificationPort {
  /** Throws when the email did not go out. */
  deliver(input: SentNotice): Promise<{ reference: string; simulated: boolean }>
}
export type NotificationMailer = NotificationPort

export class FakeNotificationMailer implements NotificationMailer {
  readonly sent: SentNotice[] = []

  async deliver(input: SentNotice) {
    // Asked twice for one notice, it keeps one (a real provider would too).
    if (!this.sent.some((s) => s.idempotencyKey === input.idempotencyKey))
      this.sent.push({ ...input })
    return { reference: `fake-${input.idempotencyKey}`, simulated: true }
  }
}
