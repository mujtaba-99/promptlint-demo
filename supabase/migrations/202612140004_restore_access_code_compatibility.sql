-- Restore the nullable legacy column on projects that removed it after switching to direct codes.
alter table public.study_participants
  add column if not exists access_code_hash text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.study_participants'::regclass
      and conname = 'study_participant_one_access_code'
  ) then
    alter table public.study_participants
      add constraint study_participant_one_access_code
      check (num_nonnulls(access_code, access_code_hash) = 1);
  end if;
end;
$$;
