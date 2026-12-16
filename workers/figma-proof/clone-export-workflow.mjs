import { exportMeasuredClone } from './clone-hybrid-export.mjs'
/** Export actual native values, then ask the leased server to measure its own HTML render. */
export async function finishMeasuredCloneExport({
  directory,
  job,
  binding,
  planned,
  built,
  call,
  uploadArtwork,
  log = () => {},
  exportNative = exportMeasuredClone
}) {
  const exported = await exportNative({
      directory,
      job,
      built,
      folder: planned.folder,
      uploadArtwork,
      log
    }),
    checked = await call({
      action: 'check-export',
      round: 0,
      mapRound: planned.mapRound,
      copyRound: planned.copyRound,
      html: exported.html,
      flagOnFailure: true
    })
  if (!checked.pass)
    return { status: 'flagged', stage: 'export', problems: checked.problems }
  return {
    status: 'ready',
    receipt: {
      draft: {
        subject: (job.request.subject ?? job.request.workspace.name).slice(
          0,
          120
        ),
        preview: (job.request.preview ?? '').slice(0, 200),
        html: exported.html,
        links: exported.links
      },
      figma: {
        fileKey: built.fileKey,
        frameId: built.assembly.rootId,
        url: built.url,
        pages: binding.pages
      }
    },
    binding: {
      fileKey: binding.fileKey,
      planKey: binding.planKey,
      pages: binding.pages
    },
    previews: checked.previews
  }
}
