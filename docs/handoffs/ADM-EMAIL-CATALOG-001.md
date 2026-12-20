# Admin email library

Admins can find whole emails under **Admin → Email library**. A super admin can upload multiple email files or submit a link to a Figma design file, page, section or frame. Each resulting email is classified and indexed with its niche, email type, brand, summary, angle, offer, season and up to ten evidence-based search phrases.

The release uses the existing platform label model, budget, scheduler and prompt library. Figma intake requires the server-side `FIGMA_EMAIL_LIBRARY_TOKEN` with `file_content:read` and access to the source documents. Use a visual label model for screenshots, Figma frames and PDFs. File imports find email-sized frames, then export and classify in batches. For an atypical layout, select the email frame or section and use its link. A text export with remote-only images may need a screenshot because the catalog does not load tracking URLs.

The source bucket and catalog table are private. The authenticated admin page can serve a normalized image preview or an attachment download. Source and job inserts are atomic. Duplicate uploads and repeated imports preserve labelled entries. Retry and the scheduled worker recover deferred and unlabelled entries.

The Email library tab shares the existing admin templates route. Uploads and queue recovery use the existing library service entry points to fit the hosting plan’s function limit.
