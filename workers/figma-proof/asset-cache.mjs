import { readFile, mkdir, writeFile, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { atomicJson, runStage } from './run-stage.mjs'
import { resultObject } from './proof-policy.mjs'

export function assetUrl(value, hosts) {
  const url = new URL(value)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (url.port && url.port !== '443') ||
    isIP(url.hostname) ||
    !hosts.includes(url.hostname) ||
    /(?:^|\.)(?:localhost|local|internal)$/.test(url.hostname)
  )
    throw new Error('asset_host_not_approved')
  return url.href
}
async function picture(response) {
  if (
    !response.ok ||
    !['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(
      response.headers.get('content-type')?.split(';')[0]
    )
  )
    throw new Error('brand_image_fetch_failed')
  const reader = response.body?.getReader()
  if (!reader) throw new Error('brand_image_empty')
  const chunks = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > 8 * 1024 * 1024) throw new Error('brand_image_too_large')
      chunks.push(value)
    }
  } finally {
    await reader.cancel()
  }
  const bytes = Buffer.concat(chunks)
  const mime =
    bytes.length >= 4 &&
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255
      ? 'image/jpeg'
      : bytes.length >= 24 &&
          bytes
            .subarray(0, 8)
            .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
        ? 'image/png'
        : bytes
              .subarray(0, 6)
              .toString()
              .match(/^GIF8[79]a$/)
          ? 'image/gif'
          : bytes.subarray(0, 4).toString() === 'RIFF' &&
              bytes.subarray(8, 12).toString() === 'WEBP'
            ? 'image/webp'
            : null
  if (!mime || mime !== response.headers.get('content-type')?.split(';')[0])
    throw new Error('brand_image_signature_mismatch')
  return { bytes, mime }
}
/** Upload brand bytes using Figma-issued single-use URLs; never createImageAsync or inline base64. */
export async function syncAssets({
  directory,
  folder,
  fileKey,
  sessionId,
  urls,
  allowedHosts = ['cdn.shopify.com'],
  perform = runStage,
  allowMissing = false,
  prepared = {},
  fetcher = fetch,
  inspect
}) {
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const path = join(folder, 'assets.json')
  let cache = { fileKey, images: {} }
  try {
    cache = JSON.parse(await readFile(path, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  if (cache.fileKey !== fileKey || !cache.images)
    throw new Error('wrong_asset_binding')
  const missing = [...new Set(urls)].filter((url) => !cache.images[url])
  const failures = []
  for (let at = 0; at < missing.length; at += 12) {
    let batch = missing.slice(at, at + 12)
    const fetched = await Promise.allSettled(
      batch.map(async (source) =>
        picture(
          prepared[source]
            ? new Response(prepared[source].bytes, {
                headers: { 'content-type': prepared[source].mediaType }
              })
            : await fetcher(assetUrl(source, allowedHosts), {
                redirect: 'error',
                signal: AbortSignal.timeout(30000)
              })
        )
      )
    )
    const imageData = [],
      good = []
    fetched.forEach((result, i) => {
      if (result.status === 'fulfilled') {
        good.push(batch[i])
        imageData.push(result.value)
      } else
        failures.push({
          url: batch[i],
          reason: String(result.reason?.message ?? 'asset_unavailable')
        })
    })
    if (failures.length && !allowMissing)
      throw new Error('brand_archive_asset_unavailable')
    batch = good
    if (!batch.length) continue
    const tag = createHash('sha256')
        .update(JSON.stringify({ fileKey, batch }))
        .digest('hex')
        .slice(0, 16),
      stage = 'assets-' + tag
    const { provider, execution } = await perform(
      directory,
      stage,
      {
        tool: 'upload_assets',
        args: { fileKey, sessionId, count: batch.length }
      },
      { fileKey, assetCount: batch.length }
    )
    if (execution.costUsd !== 0) throw new Error('unexpected_model_usage')
    const data = resultObject(provider)
    if (data.uploads?.length !== batch.length)
      throw new Error('asset_upload_urls_missing')
    for (let i = 0; i < batch.length; i++) {
      const url = assetUrl(data.uploads[i].submitUrl, ['mcp.figma.com'])
      const intent = join(folder, stage + '-' + i + '.posting.json'),
        receipt = join(folder, stage + '-' + i + '.posted.json')
      await writeFile(intent, JSON.stringify({ source: batch[i] }), {
        flag: 'wx',
        mode: 0o600
      })
      const form = new FormData()
      form.append(
        'file',
        new Blob([imageData[i].bytes], { type: imageData[i].mime }),
        tag + '-' + i + (imageData[i].mime === 'image/jpeg' ? '.jpg' : '.png')
      )
      const response = await fetcher(url, {
        method: 'POST',
        body: form,
        redirect: 'error',
        signal: AbortSignal.timeout(60000)
      })
      if (!response.ok)
        throw new Error('asset_upload_failed_reconcile_before_retry')
      const result = await response.json()
      if (
        !result.success ||
        !/^[a-f0-9]{40}$/.test(result.imageHash) ||
        !/^\d+:\d+$/.test(result.placedOnNodeId)
      )
        throw new Error('invalid_uploaded_asset_evidence')
      await atomicJson(receipt, result)
      cache.images[batch[i]] = {
        nodeId: result.placedOnNodeId,
        imageHash: result.imageHash,
        ...(inspect ? { metadata: await inspect(imageData[i].bytes) } : {}),
        sourceDigest: createHash('sha256')
          .update(imageData[i].bytes)
          .digest('hex')
      }
      await atomicJson(path, cache)
      await unlink(intent)
    }
    await unlink(join(directory, stage + '.intent.json'))
  }
  return { ...cache, failures }
}
