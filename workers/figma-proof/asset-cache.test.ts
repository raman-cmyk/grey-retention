// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mkdtemp, writeFile, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assetUrl, syncAssets } from './asset-cache.mjs'
describe('MCP asset upload and durable cache', () => {
  it('restricts source and upload URLs to operator-approved HTTPS hosts', () => {
    for (const url of [
      'http://cdn.shopify.com/x',
      'https://127.0.0.1/a',
      'https://cdn.shopify.com@evil.example/a',
      'https://cdn.shopify.com:444/x'
    ])
      expect(() => assetUrl(url, ['cdn.shopify.com'])).toThrow(
        'asset_host_not_approved'
      )
    expect(assetUrl('https://cdn.shopify.com/a.jpg', ['cdn.shopify.com'])).toBe(
      'https://cdn.shopify.com/a.jpg'
    )
  })
  it('uses the official upload result and reuses the file-bound node after restart', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gros-assets-'))
    let uploads = 0,
      downloads = 0
    try {
      const fetcher = async (
        url: string | URL | Request,
        init?: RequestInit
      ) => {
        if (init?.method === 'POST') {
          uploads++
          expect(init.body).toBeInstanceOf(FormData)
          return Response.json({
            success: true,
            imageHash: 'a'.repeat(40),
            placedOnNodeId: '1:2'
          })
        }
        downloads++
        return new Response(new Uint8Array([255, 216, 255, 0]), {
          headers: { 'content-type': 'image/jpeg' }
        })
      }
      const perform = async (...args: unknown[]) => {
        const [directory, stage] = args as [string, string]
        await writeFile(join(directory, stage + '.intent.json'), '{}')
        return {
          execution: { costUsd: 0 },
          provider: {
            structuredContent: {
              uploads: [{ submitUrl: 'https://mcp.figma.com/upload/test' }]
            }
          }
        }
      }
      const options = {
        directory: dir,
        folder: join(dir, 'brand'),
        fileKey: 'fixture',
        sessionId: 'session',
        urls: ['https://cdn.shopify.com/a.jpg'],
        fetcher,
        perform
      }
      const cache = await syncAssets(options)
      expect(cache.images[options.urls[0]].nodeId).toBe('1:2')
      await syncAssets(options)
      expect(uploads).toBe(1)
      expect(downloads).toBe(1)
      await expect(
        syncAssets({ ...options, fileKey: 'another-file' })
      ).rejects.toThrow('wrong_asset_binding')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
  it('leaves an intent when an upload outcome is unknown', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gros-assets-'))
    try {
      const fetcher = async (
        _url: string | URL | Request,
        init?: RequestInit
      ) => {
        if (init?.method === 'POST') throw new Error('lost_response')
        return new Response(new Uint8Array([255, 216, 255, 0]), {
          headers: { 'content-type': 'image/jpeg' }
        })
      }
      const perform = async (...args: unknown[]) => {
        const [directory, stage] = args as [string, string]
        await writeFile(join(directory, stage + '.intent.json'), '{}')
        return {
          execution: { costUsd: 0 },
          provider: {
            structuredContent: {
              uploads: [{ submitUrl: 'https://mcp.figma.com/upload/test' }]
            }
          }
        }
      }
      await expect(
        syncAssets({
          directory: dir,
          folder: join(dir, 'brand'),
          fileKey: 'fixture',
          sessionId: 'session',
          urls: ['https://cdn.shopify.com/a.jpg'],
          fetcher,
          perform
        })
      ).rejects.toThrow('lost_response')
      expect(
        (await readdir(join(dir, 'brand'))).some((name) =>
          name.endsWith('.posting.json')
        )
      ).toBe(true)
      expect(
        (await readdir(dir)).some((name) => name.endsWith('.intent.json'))
      ).toBe(true)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
