create view public.study_trial_metrics with (security_invoker=true) as
select a.id as attempt_id, a.session_id, s.protocol_version, (s.assignment->>'order')::integer as assigned_order,
  a.stage, (s.assignment->'stages'->a.stage->>'position')::integer as task_position, a.task_number, a.condition,
  a.started_at, a.deadline_at, a.stopped_at, a.finalized_at, a.completion_seconds, a.submission_mode,
  a.final_prompt, a.no_prompt_submitted, a.recovery_incomplete,
  (select count(*) from study_prompt_versions p where p.attempt_id=a.id) as saved_prompt_versions,
  (select count(*) from study_chat_messages m where m.attempt_id=a.id) as chat_messages,
  (select count(*) from study_model_requests r where r.attempt_id=a.id and r.kind='chat' and r.status='succeeded') as chat_replies,
  (select count(*) from study_model_requests r where r.attempt_id=a.id and r.kind='highlights') as audits_requested,
  (select count(*) from study_model_requests r where r.attempt_id=a.id and r.kind='highlights' and r.status='succeeded') as audits_succeeded,
  (select count(*) from study_model_requests r where r.attempt_id=a.id and r.retry_of is not null) as feedback_retries,
  (select count(*) from study_events e where e.attempt_id=a.id and e.event_type='audit_rendered') as audits_rendered,
  (select count(*) from study_events e where e.attempt_id=a.id and e.event_type='feedback_opened') as feedback_openings
from study_attempts a
join study_sessions s on s.id=a.session_id
where not a.practice and a.finalized_at is not null;

create view public.study_post_condition_results with (security_invoker=true) as
select r.session_id,r.stage,r.version,r.answers,r.submitted_at,
  s.assignment->'stages'->r.stage->>'condition' as condition,
  (s.assignment->'stages'->r.stage->>'block')::integer as condition_block,
  (select avg((r.answers->>item)::numeric) from unnest(array['mental','physical','temporal','performance','effort','frustration']) as item) as raw_tlx_mean
from study_surveys r join study_sessions s on s.id=r.session_id
where r.submitted_at is not null and s.assignment->'stages'->r.stage->>'survey'='condition';

revoke all on public.study_trial_metrics,public.study_post_condition_results from public,anon,authenticated;
grant select on public.study_trial_metrics,public.study_post_condition_results to service_role;

create function public.study_end_session(p_code text,p_operation text)
returns integer language plpgsql set search_path=public as $$
declare person study_participants; affected integer;
begin
  select * into person from study_participants where participant_code=p_code for update;
  if person.id is null then raise exception 'Unknown participant code'; end if;
  if p_operation='revoke' then
    update study_participants set status='revoked' where id=person.id;
  elsif p_operation='reset' then
    update study_sessions set status='abandoned',lease_until=null where participant_id=person.id and status<>'abandoned';
  else
    raise exception 'Invalid researcher operation';
  end if;
  update study_auth_sessions au set revoked_at=now() where au.revoked_at is null and exists (
    select 1 from study_sessions s where s.id=au.session_id and s.participant_id=person.id
  );
  get diagnostics affected = ROW_COUNT;
  return affected;
end $$;
revoke execute on function public.study_end_session(text,text) from public,anon,authenticated;
grant execute on function public.study_end_session(text,text) to service_role;

