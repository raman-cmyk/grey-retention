import { servePicture } from '@/features/admin-console/store-picture'
import { templatePictureBucket } from '@/features/journey/template-library'

/** An example design a super admin uploaded (FLOW-TEMPLATES-001). */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return servePicture(templatePictureBucket, (await context.params).id)
}
