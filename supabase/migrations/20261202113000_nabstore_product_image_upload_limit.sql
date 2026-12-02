update storage.buckets
set file_size_limit=4194304,
    allowed_mime_types=array['image/jpeg','image/png','image/webp','image/avif']
where id='product-images';