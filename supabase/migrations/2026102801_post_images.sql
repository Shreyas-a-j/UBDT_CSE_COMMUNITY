-- =========================================================
-- Discussion images
-- Date: 2026-12-01
--
-- Adds public.posts.image_urls — up to four public R2 URLs attached to a
-- discussion alongside its text. The project has no Supabase Storage bucket,
-- so (exactly like announcements) the bytes live in Cloudflare R2 and the row
-- only stores the public URLs.
--
-- Forward-only, additive and safe to re-run. It never updates or deletes an
-- existing row and never touches another table's data.
--
-- Apply with either:
--   supabase db push
--   psql "$DATABASE_URL" -f supabase/migrations/2026102801_post_images.sql
-- Then reload PostgREST (the final NOTIFY does that for you).
-- =========================================================

alter table public.posts
  add column if not exists image_urls text[] not null default '{}';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'posts_image_urls_check'
      and conrelid = 'public.posts'::regclass
  ) then
    alter table public.posts
      add constraint posts_image_urls_check
      check (
        array_length(image_urls, 1) is null
        or array_length(image_urls, 1) between 1 and 4
      );
  end if;
end $$;

comment on column public.posts.image_urls is
  'Up to four public R2 image URLs attached to a post, stored with its text.';

notify pgrst, 'reload schema';
