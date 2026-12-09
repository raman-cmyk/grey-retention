import { parse, type DefaultTreeAdapterMap } from 'parse5'
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import { inspectAsset, type IntakeFile } from './archive'

import {
  driveFileLimit,
  type DriveImage,
  type DriveFolder,
  type DriveListing
} from './drive-types'

export interface PublicDrive {
  list(link: string): Promise<DriveListing>
  download(file: DriveImage): Promise<IntakeFile>
}
const identifier = /^[a-zA-Z0-9_-]{10,200}$/

export function driveFolder(link: string): DriveFolder {
  let url: URL
  try {
    url = new URL(link.trim())
  } catch {
    throw new Error('Paste a Google Drive folder link.')
  }
  const match = /^\/drive\/(?:u\/\d+\/)?folders\/([\w-]+)\/?$/.exec(
    url.pathname
  )
  const id = match?.[1]
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'drive.google.com' ||
    url.port ||
    url.username ||
    url.password ||
    !id ||
    !identifier.test(id)
  )
    throw new Error('Paste a Google Drive folder link.')
  const key = url.searchParams.get('resourcekey')
  if (key && !identifier.test(key))
    throw new Error('This Drive link is invalid.')
  return { id, ...(key ? { resourceKey: key } : {}) }
}

type Node = DefaultTreeAdapterMap['node']
function textOf(node: Node): string {
  if (node.nodeName === '#text')
    return (node as DefaultTreeAdapterMap['textNode']).value
  return 'childNodes' in node ? node.childNodes.map(textOf).join(' ') : ''
}

/** Only links rendered by Drive's public folder view; never script contents. */
function driveEntries(html: string) {
  const found = new Map<string, DriveImage>()
  const folders = new Map<string, DriveFolder>()
  function visit(node: Node) {
    if ('tagName' in node && node.tagName === 'a') {
      const href = node.attrs.find((a) => a.name === 'href')?.value
      if (href) {
        try {
          const url = new URL(href, 'https://drive.google.com')
          if (
            url.hostname === 'drive.google.com' &&
            url.protocol === 'https:'
          ) {
            const id = /^\/file\/d\/([\w-]+)\//.exec(url.pathname)?.[1]
            const name = textOf(node).replace(/\s+/g, ' ').trim()
            if (
              id &&
              identifier.test(id) &&
              /\.(png|jpe?g|webp)$/i.test(name) &&
              name.length <= 250
            ) {
              const key = url.searchParams.get('resourcekey')
              found.set(id, {
                id,
                name,
                ...(key && identifier.test(key) ? { resourceKey: key } : {})
              })
            } else if (url.pathname.includes('/folders/')) {
              const folder = driveFolder(url.toString())
              folders.set(folder.id, folder)
            }
          }
        } catch {
          /* Unrelated or malformed links are not files or folders. */
        }
      }
    }
    if ('childNodes' in node) node.childNodes.forEach(visit)
  }
  visit(parse(html))
  return { files: [...found.values()], folders: [...folders.values()] }
}

export function driveImages(html: string): DriveListing {
  const { files } = driveEntries(html)
  return {
    files: files.slice(0, driveFileLimit),
    limited: files.length > driveFileLimit
  }
}

export function publicDrive(fetcher: ImageFetcher): PublicDrive {
  return {
    async list(link) {
      const root = driveFolder(link)
      const queue: { folder: DriveFolder; depth: number }[] = [
        { folder: root, depth: 0 }
      ]
      const visited = new Set<string>()
      const files = new Map<string, DriveImage>()
      const deadline = Date.now() + 20000
      let limited = false,
        unread = 0,
        bytes = 0
      while (
        queue.length &&
        files.size < driveFileLimit &&
        visited.size < 20 &&
        Date.now() < deadline
      ) {
        const batch: { folder: DriveFolder; depth: number }[] = []
        while (queue.length && batch.length < 4 && visited.size < 20) {
          const item = queue.shift()!
          if (visited.has(item.folder.id)) continue
          visited.add(item.folder.id)
          batch.push(item)
        }
        const results = await Promise.all(
          batch.map(async (item) => {
            const url = new URL('https://drive.google.com/embeddedfolderview')
            url.searchParams.set('id', item.folder.id)
            if (item.folder.resourceKey)
              url.searchParams.set('resourcekey', item.folder.resourceKey)
            const response = await fetcher.fetch(url.toString(), {
              maxBytes: 2 * 1024 * 1024,
              timeoutMs: Math.max(1, Math.min(10000, deadline - Date.now()))
            })
            if (!response.ok) {
              if (item.depth === 0)
                throw new Error(
                  'Could not open this folder. Use a folder with link access, or upload the images.'
                )
              return { item, entries: null }
            }
            bytes += response.bytes.length
            if (bytes > 8 * 1024 * 1024) {
              limited = true
              return { item, entries: null }
            }
            return {
              item,
              entries: driveEntries(new TextDecoder().decode(response.bytes))
            }
          })
        )
        for (const { item, entries } of results) {
          if (!entries) {
            unread++
            continue
          }
          for (const file of entries.files) files.set(file.id, file)
          if (item.depth < 4)
            queue.push(
              ...entries.folders.map((folder) => ({
                folder,
                depth: item.depth + 1
              }))
            )
          else if (entries.folders.length) limited = true
        }
        if (bytes > 8 * 1024 * 1024) break
      }
      if (!files.size)
        throw new Error(
          'No accessible PNG, JPEG or WebP images found. Check folder and subfolder access.'
        )
      return {
        files: [...files.values()].slice(0, driveFileLimit),
        limited:
          limited ||
          files.size > driveFileLimit ||
          queue.some((item) => !visited.has(item.folder.id)),
        ...(unread
          ? {
              warnings: [
                `${unread} subfolder${unread === 1 ? ' could' : 's could'} not be read. Images inside were skipped.`
              ]
            }
          : {})
      }
    },
    async download(file) {
      if (!identifier.test(file.id)) throw new Error('Invalid Drive image.')
      const url = new URL('https://drive.google.com/uc')
      url.searchParams.set('export', 'download')
      url.searchParams.set('id', file.id)
      if (file.resourceKey)
        url.searchParams.set('resourcekey', file.resourceKey)
      const response = await fetcher.fetch(url.toString(), {
        maxBytes: 10 * 1024 * 1024,
        timeoutMs: 10000
      })
      if (!response.ok)
        throw new Error(
          'This image could not be downloaded. Check file access and the 10 MB limit.'
        )
      return inspectAsset(file.name, response.bytes)
    }
  }
}
