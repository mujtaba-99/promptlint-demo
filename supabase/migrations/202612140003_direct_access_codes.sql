alter table public.study_participants
  alter column access_code_hash drop not null,
  add column access_code text,
  add constraint study_participant_one_access_code
    check (num_nonnulls(access_code, access_code_hash) = 1),
  add constraint study_participant_short_access_code
    check (access_code ~ '^[A-Z0-9]{6}$' and access_code ~ '[A-Z]' and access_code ~ '[0-9]');

-- Keep the RPC parameter name for existing hashed accounts and linked clients.
create or replace function public.study_login(p_participant uuid, p_verified_hash text, p_order integer, p_version text,
  p_assignment jsonb, p_consent_version text, p_token_hash text)
returns uuid language plpgsql set search_path = public as $$
declare person study_participants; s study_sessions;
begin
  select * into person from study_participants where id=p_participant for update;
  if person.id is null or person.status<>'enabled' or
    coalesce(person.access_code,person.access_code_hash) is distinct from p_verified_hash then
    raise exception 'study:login';
  end if;
  select * into s from study_sessions where participant_id=person.id and status<>'abandoned' order by started_at desc limit 1 for update;
  if coalesce((s.assignment->>'order')::integer,person.assigned_order) <> p_order then raise exception 'study:order'; end if;
  if s.status='withdrawn' then raise exception 'study:withdrawn'; end if;
  if s.id is null then
    insert into study_sessions(participant_id,protocol_version,assignment) values (person.id,p_version,p_assignment) returning * into s;
    insert into study_consent_records(session_id,version) values(s.id,p_consent_version);
    insert into study_events(session_id,stage,event_type) values(s.id,0,'study_started');
  end if;
  insert into study_auth_sessions(token_hash,session_id,expires_at) values(p_token_hash,s.id,now()+interval '1 day');
  return s.id;
end $$;
