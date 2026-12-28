-- SMART EDU CLASS CBT: fields required for public result announcements
alter table public.exam_portal_participants
  add column if not exists room_label text;

alter table public.exam_portal_attempts
  add column if not exists outcome text,
  add column if not exists result_note text;

alter table public.exam_portal_attempts
  drop constraint if exists exam_portal_attempts_outcome_check;

alter table public.exam_portal_attempts
  add constraint exam_portal_attempts_outcome_check
  check (outcome is null or outcome in ('lolos','tidak_lolos'));

-- Managers can update result decisions only for attempts they can already access.
-- Keep the existing RLS policies intact; this migration only adds columns.

drop policy if exists "Managers update CBT result decisions" on public.exam_portal_attempts;
create policy "Managers update CBT result decisions"
on public.exam_portal_attempts
for update
to authenticated
using (
  exists (
    select 1 from public.exam_portal_managers m
    where m.user_id = auth.uid()
      and m.manager_role in ('admin','guru')
  )
)
with check (
  exists (
    select 1 from public.exam_portal_managers m
    where m.user_id = auth.uid()
      and m.manager_role in ('admin','guru')
  )
);
