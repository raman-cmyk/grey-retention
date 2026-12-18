update storage.buckets
set allowed_mime_types=array_append(allowed_mime_types,'text/html')
where id='reference-campaigns' and not ('text/html'=any(allowed_mime_types));
