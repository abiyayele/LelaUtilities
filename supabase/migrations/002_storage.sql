-- Storage bucket for meter photos
insert into storage.buckets (id, name, public)
values ('meter-photos', 'meter-photos', true)
on conflict (id) do nothing;

-- Public read (photo URLs embedded in PM views)
create policy "public_read_meter_photos"
  on storage.objects for select
  using (bucket_id = 'meter-photos');

-- Service role handles uploads (via submit-reading API route)
-- No direct client upload policy needed
