-- =============================================================================
-- Hemera: Thrud comments — customers can EDIT their own comment (long press → Edit).
-- Deleting their own comment was already allowed (long press → Delete); replies under it go too.
-- Only the text can change; it is marked "edited". Nobody can edit someone else's comment.
-- Needs the Thrud migrations. Safe to run more than once.
-- =============================================================================

alter table public.video_comments add column if not exists edited_at timestamptz;
grant select (edited_at) on public.video_comments to anon, authenticated;

-- Only the body can be updated from the app, and only on your own comment.
revoke update on public.video_comments from anon, authenticated;
grant update (body) on public.video_comments to authenticated;

drop policy if exists "Customers edit their comments" on public.video_comments;
create policy "Customers edit their comments" on public.video_comments
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create or replace function public.video_comments_edit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.body := trim(coalesce(new.body, ''));
  if length(new.body) < 1 or length(new.body) > 300 then
    raise exception 'bad_comment: A comment needs 1 to 300 characters.';
  end if;
  -- Everything except the text stays as it was.
  new.id := old.id; new.video_id := old.video_id; new.user_id := old.user_id; new.parent_id := old.parent_id;
  new.author_name := old.author_name; new.created_at := old.created_at;
  if new.body is distinct from old.body then new.edited_at := now(); else new.edited_at := old.edited_at; end if;
  return new;
end;
$$;
drop trigger if exists video_comments_edit_trg on public.video_comments;
create trigger video_comments_edit_trg before update on public.video_comments
  for each row execute function public.video_comments_edit();

notify pgrst, 'reload schema';
select 'comment editing ready' as status;
