import 'server-only'
import { createHash } from 'node:crypto'
import type { CampaignDb } from '../campaign-store'
import { saveCampaignProgress } from '../campaign-store'
import type { ReferenceCampaign } from '../campaign-contract'
import type { V9PromptInput } from './prompts'
import type { V9Receipts } from './run'
import { boundedEvidenceFormat } from './reference-evidence'

export class V9Yield extends Error {
  constructor(public readonly stage: string) {
    super('The next v9 step is saved for the campaign worker.')
  }
}

type Result = Parameters<V9Receipts['finish']>[1]
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const unavailable = (error: unknown) => {
  const e = error as { statusCode?: string | number; message?: string } | null
  return (
    e?.statusCode === '404' ||
    e?.statusCode === 404 ||
    /^object not found$/i.test(e?.message ?? '')
  )
}
const alreadyExists = (error: unknown) => {
  const e = error as { statusCode?: string | number; message?: string } | null
  return (
    e?.statusCode === '409' ||
    e?.statusCode === 409 ||
    /already exists|duplicate/i.test(e?.message ?? '')
  )
}

/** The campaign lease remains the authorization to dispatch, with private
 * Storage receipts retaining every answer across short-lived worker claims. */
export class V9CampaignStorage implements V9Receipts {
  private readonly bucket
  private readonly prefix
  private batch: string | null = null
  private admitted = 0
  private recoverInitialMap = false
  completed = 0
  singleDispatch = false

  constructor(
    private readonly db: CampaignDb,
    private readonly row: ReferenceCampaign
  ) {
    this.bucket = db.storage.from('reference-v9-data')
    this.prefix = `${row.tenant_id}/${row.id}`
  }

  async read<T>(name: string): Promise<T | null> {
    return this.readPath<T>(`${this.prefix}/${name}`)
  }

  private async readPath<T>(path: string): Promise<T | null> {
    const response = await this.bucket.download(path)
    if (unavailable(response.error)) return null
    if (response.error || !response.data)
      throw new Error('A saved v9 artifact could not be read.')
    return JSON.parse(await response.data.text()) as T
  }

  async write(name: string, json: unknown) {
    await this.writePath(`${this.prefix}/${name}`, json)
  }

  private async writePath(path: string, value: unknown, upsert = false) {
    const result = await this.bucket.upload(path, JSON.stringify(value), {
      contentType: 'application/json',
      upsert
    })
    if (result.error && !alreadyExists(result.error))
      throw new Error('A v9 artifact could not be stored.')
    return !result.error
  }

  async readMap<T>(key: string) {
    return this.readPath<T>(`proven/${hash(key)}.json`)
  }

  async writeMap(key: string, value: unknown) {
    await this.writePath(`proven/${hash(key)}.json`, value)
  }

  async publish(bytes: Buffer, type: 'image/png' | 'image/jpeg') {
    const checksum = createHash('sha256').update(bytes).digest('hex')
    const path = `${this.prefix}/art/${checksum}.${type === 'image/png' ? 'png' : 'jpg'}`
    const result = await this.bucket.upload(path, bytes, {
      contentType: type,
      upsert: false
    })
    if (result.error && !alreadyExists(result.error))
      throw new Error('A v9 delivery asset could not be stored.')
    const signed = await this.bucket.createSignedUrl(path, 31536000)
    if (signed.error || !signed.data?.signedUrl)
      throw new Error('The v9 asset could not receive its email URL.')
    return signed.data.signedUrl
  }

  async referenceEvidence(): Promise<'bounded' | 'legacy'> {
    const key = `${this.row.id}:1:1A:1`
    const path = `calls/${hash(key)}`
    const intent = await this.read<{ input?: V9PromptInput }>(
      `${path}/intent.json`
    )
    if (!intent) return 'bounded'

    const evidence = intent.input?.bundles.reference_package as
      { evidence_format?: string } | undefined
    if (evidence?.evidence_format === boundedEvidenceFormat) return 'bounded'

    // Only the original mapper request can switch formats, and only if
    // runAi rejected it locally, before recording any provider or charge.
    const result = await this.read<Result>(`${path}/result.json`)
    if (result?.state !== 'blocked' || !result.runId) return 'legacy'
    const rejected = await this.db
      .from('agent_runs')
      .select('id')
      .eq('id', result.runId)
      .eq('tenant_id', this.row.tenant_id)
      .eq('agent', 'reference-v9-map')
      .eq('caller_key', key)
      .eq('verdict', 'failed')
      .eq('detail', 'rejected_request')
      .eq('cost_micro', 0)
      .is('provider', null)
      .is('model', null)
      .maybeSingle()
    if (rejected.error)
      throw new Error('The v9 mapping attempt could not be verified.')
    this.recoverInitialMap = !!rejected.data
    return this.recoverInitialMap ? 'bounded' : 'legacy'
  }

  async begin(
    key: string,
    digest: string,
    input: V9PromptInput
  ): ReturnType<V9Receipts['begin']> {
    const id = hash(key)
    const intent = `calls/${id}/intent.json`
    const previous = await this.read<{ digest: string }>(intent)
    if (previous) {
      if (previous.digest !== digest) {
        if (this.recoverInitialMap && key === `${this.row.id}:1:1A:1`)
          return { state: 'invalid' }
        return {
          state: 'blocked',
          reason:
            'The saved v9 inputs changed. Start a new design to use the new inputs.'
        }
      }
      return (
        (await this.read<Result>(`calls/${id}/result.json`)) ?? {
          state: 'started'
        }
      )
    }
    const stage = key.split(':')[2] ?? 'v9'
    // Older preparations retain their section batching. New leases admit one
    // paid request so its hold and deadline cannot interfere with the next.
    const batch = stage.startsWith('1B-') ? '1B' : key
    if (
      this.batch &&
      (this.singleDispatch || this.batch !== batch || this.admitted >= 3)
    )
      throw new V9Yield(stage)
    this.batch = batch
    this.admitted++
    if (
      !(await this.writePath(`${this.prefix}/${intent}`, {
        digest,
        input,
        startedAt: new Date().toISOString()
      }))
    )
      return { state: 'started' }
    await saveCampaignProgress(this.db, this.row, {
      progress: `GROS v9 · ${stage}`
    })
    return { state: 'claimed' }
  }

  async finish(key: string, output: Result) {
    const id = hash(key)
    const intent = await this.read<{ startedAt: string }>(
      `calls/${id}/intent.json`
    )
    if (!intent) throw new Error('The v9 attempt has no dispatch receipt.')
    if (
      !(await this.writePath(`${this.prefix}/calls/${id}/result.json`, {
        ...output,
        elapsedMs: Date.now() - Date.parse(intent.startedAt)
      }))
    )
      throw new Error('The v9 attempt already has an outcome.')
    this.completed++
  }
}
