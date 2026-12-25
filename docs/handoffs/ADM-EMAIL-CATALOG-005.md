# ADM-EMAIL-CATALOG-005 — Preview uploaded email files

The Admin Email library displayed only `preview_path` images. HTML uploads without a saved screenshot opened a blank envelope placeholder, although their original download and labels existed. This was reproduced on two uploaded emails in the live admin library.

The dialog now loads the complete archived HTML, EML or text source on demand from the existing admin-authorized source endpoint. It reuses `parseCatalogUpload`, including MIME decoding and bounded embedded-image replacement, and the existing original-email sanitizer. The client displays the result through `srcDoc` in an empty-sandbox iframe with no referrer. Downloads and image/Figma previews keep their existing behavior. A failed preview offers the original download. Switching emails aborts the old load and prevents a delayed response from showing the wrong email.

Existing uploads need no reimport or label job. Cards retain their current thumbnails. No paid model request, migration or global security-header change is part of this patch. The owner explicitly approved merging and deployment after checks pass, followed by live verification.

Validation: 45 focused tests pass across the catalog and original-preview sanitizer, including HTML without a screenshot, EML decoding, disabled scripts/navigation, admin authorization, failed downloads and delayed preview navigation. Standalone TypeScript (4 GiB Node heap) and changed-file ESLint also pass. Earlier parallel build/typecheck attempts hit memory limits, and the broad test run was stopped after timeout failures outside the changed feature; hosted checks remain required.

Next consumer: finish hosted release checks, deploy and verify existing uploads on the live admin library.
