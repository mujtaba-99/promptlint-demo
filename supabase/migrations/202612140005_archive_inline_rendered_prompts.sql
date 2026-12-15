-- Keep one draft per attempt for recovery. Archive only revisions with visible highlights.
create table public.study_inline_drafts (
  attempt_id uuid primary key references public.study_attempts on delete cascade,
  revision integer not null check (revision > 0),
  prompt text not null,
  saved_at timestamptz not null
);

alter table public.study_inline_drafts enable row level security;
revoke all on public.study_inline_drafts from public, anon, authenticated;
grant select, insert, update, delete on public.study_inline_drafts to service_role;

alter table public.study_attempts
  drop constraint study_attempts_id_final_inline_revision_fkey;
alter table public.study_model_requests
  drop constraint study_model_requests_attempt_id_prompt_revision_fkey,
  add column prompt_fingerprint bytea;

-- Preserve old pilot records and restore the most recent draft of any attempt still open.
insert into public.study_inline_drafts(attempt_id,revision,prompt,saved_at)
  select distinct on (v.attempt_id) v.attempt_id,v.revision,v.prompt,v.saved_at
  from public.study_prompt_versions v
  join public.study_attempts a on a.id=v.attempt_id
  where a.finalized_at is null and a.condition='A'
  order by v.attempt_id,v.revision desc;

create view public.study_rendered_prompt_versions with (security_invoker=true) as
select v.* from public.study_prompt_versions v
where exists (
  select 1 from public.study_model_requests r
  join public.study_events e on e.attempt_id=r.attempt_id and e.metadata->>'requestId'=r.id::text
  where r.attempt_id=v.attempt_id and r.prompt_revision=v.revision
    and r.kind='highlights' and r.status='succeeded'
    and e.event_type='audit_rendered' and jsonb_path_exists(r.response,'$.findings[0]')
);
revoke all on public.study_rendered_prompt_versions from public, anon, authenticated;
grant select on public.study_rendered_prompt_versions to service_role;

create or replace function public.study_finish_attempt(p_attempt uuid, p_mode text, p_now timestamptz)
returns void language plpgsql set search_path = public as $$
declare a study_attempts; v study_inline_drafts; m study_chat_messages; t timestamptz; content text;
begin
  select * into a from study_attempts where id=p_attempt for update;
  if a.id is null or a.finalized_at is not null then return; end if;
  t := case when p_mode='timeout' then a.deadline_at else least(p_now,a.deadline_at) end;
  if a.condition='A' then
    select * into v from study_inline_drafts where attempt_id=a.id and saved_at<=t;
  else
    select * into m from study_chat_messages where attempt_id=a.id and sent_at<=t order by sent_at desc,id desc limit 1;
  end if;
  content := coalesce(v.prompt,m.content,'');
  update study_attempts set stopped_at=t,finalized_at=p_now,submission_mode=p_mode,
    completion_seconds=extract(epoch from t-started_at),final_prompt=content,final_inline_revision=v.revision,
    final_chat_message_id=m.id,no_prompt_submitted=length(btrim(content))=0,
    final_counts=jsonb_build_object(
      'savedPromptVersions',(select count(*) from study_rendered_prompt_versions where attempt_id=a.id and saved_at<=t),
      'chatMessages',(select count(*) from study_chat_messages where attempt_id=a.id and sent_at<=t),
      'feedbackRequested',(select count(*) from study_model_requests where attempt_id=a.id and requested_at<=t),
      'feedbackSucceeded',(select count(*) from study_model_requests where attempt_id=a.id and status='succeeded' and finished_at<=t),
      'feedbackOpened',(select count(*) from study_events where attempt_id=a.id and event_type='feedback_opened' and server_at<=t)
    ) where id=a.id;
  delete from study_inline_drafts where attempt_id=a.id;
  insert into study_events(session_id,attempt_id,stage,event_type,metadata)
    values(a.session_id,a.id,a.stage,case when p_mode='timeout' then 'task_timed_out' else 'task_submitted' end,
      jsonb_build_object('practice',a.practice,'mode',p_mode));
end $$;

create or replace function public.study_snapshot(p_session uuid, p_tab uuid)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('id',s.id,'protocolVersion',s.protocol_version,'status',s.status,'stageIndex',s.stage,
    'stage',s.assignment->'stages'->s.stage,'serverTime',clock_timestamp(),
    'task',s.assignment->'tasks'->(s.assignment->'stages'->s.stage->>'taskNumber'),
    'readOnly',coalesce(s.editor_id<>p_tab and s.lease_until>clock_timestamp(),false),
    'attempt',case when a.id is null then null else jsonb_build_object(
      'id',a.id,'startedAt',a.started_at,'deadlineAt',a.deadline_at,'finished',a.finalized_at is not null,
      'prompt',coalesce(v.prompt,a.final_prompt,''),'revision',coalesce(v.revision,a.final_inline_revision,0),'draft',coalesce(d.draft,''),
      'draftRevision',coalesce(d.revision,0),'messages',coalesce(msg.items,'[]'),
      'audits',coalesce(audit.items,'[]')) end,
    'survey',case when sv.session_id is null then null else jsonb_build_object('answers',sv.answers,'revision',sv.revision) end,
    'questions',s.assignment->'surveys'->(s.assignment->'stages'->s.stage->>'survey'))
  from study_sessions s
  left join study_attempts a on a.session_id=s.id and a.stage=s.stage
  left join study_inline_drafts v on v.attempt_id=a.id
  left join study_chat_drafts d on d.attempt_id=a.id
  left join lateral (
    select jsonb_agg(jsonb_build_object('id',m.id,'content',m.content,'feedback',q.response,'status',q.status,
      'requestId',q.id,'createdAt',m.sent_at,'error',q.error) order by m.sent_at,m.id) items
    from study_chat_messages m
    left join lateral (select * from study_model_requests where chat_message_id=m.id order by requested_at desc limit 1) q on true
    where m.attempt_id=a.id
  ) msg on true
  left join lateral (
    select jsonb_agg(jsonb_build_object('id',r.id,'kind',r.kind,'revision',r.prompt_revision,'response',r.response)
      order by r.requested_at) items from study_model_requests r
    where r.attempt_id=a.id and r.prompt_revision=coalesce(v.revision,a.final_inline_revision) and r.status='succeeded'
  ) audit on true
  left join study_surveys sv on sv.session_id=s.id and sv.stage=s.stage
  where s.id=p_session
$$;

create or replace function public.study_action(p_token text, p_order integer, p_tab uuid, p_action text, p_payload jsonb)
returns jsonb language plpgsql set search_path = public as $$
declare
  s study_sessions; a study_attempts; def jsonb; now_at timestamptz; aid uuid;
  mode text; rev integer; value text; rid uuid; target uuid; prior uuid; original study_model_requests; highlights jsonb;
begin
  select ss.* into s from study_sessions ss join study_auth_sessions au on au.session_id=ss.id
    join study_participants p on p.id=ss.participant_id
    join study_consent_records c on c.session_id=ss.id
    where au.token_hash=p_token and au.expires_at>clock_timestamp() and au.revoked_at is null and p.status='enabled'
    for update of ss;
  if s.id is null then raise exception 'study:auth'; end if;
  now_at := clock_timestamp();
  if p_action='logout' then
    update study_auth_sessions set revoked_at=now_at where token_hash=p_token;
    update study_sessions set editor_id=null,lease_until=null where id=s.id and editor_id=p_tab;
    return '{}'::jsonb;
  end if;
  if (s.assignment->>'order')::integer<>p_order then raise exception 'study:order'; end if;
  if p_action='sync' and s.status<>'active' then return study_snapshot(s.id,p_tab); end if;
  if s.status<>'active' then raise exception 'study:closed'; end if;
  def := s.assignment->'stages'->s.stage;
  select * into a from study_attempts where session_id=s.id and stage=s.stage for update;

  if a.id is not null and a.finalized_at is null and a.deadline_at<=now_at then
    perform study_finish_attempt(a.id,'timeout',now_at);
    if a.practice then select * into a from study_attempts where id=a.id;
    else
      update study_sessions set stage=stage+1 where id=s.id returning * into s;
      def := s.assignment->'stages'->s.stage;
      a := null;
    end if;
  end if;

  if p_action='sync' then
    update study_sessions set editor_id=p_tab,lease_until=now_at+interval '18 seconds',last_seen_at=now_at
      where id=s.id and (editor_id is null or editor_id=p_tab or lease_until<=now_at);
    if found and def->>'kind'='survey' then
      insert into study_events(session_id,stage,event_type) values(s.id,s.stage,'survey_started') on conflict do nothing;
    end if;
    return study_snapshot(s.id,p_tab);
  end if;
  if s.editor_id is distinct from p_tab or s.lease_until<=now_at then raise exception 'study:lease'; end if;
  if p_action='withdraw' then
    update study_sessions set status='withdrawn',completed_at=now_at where id=s.id;
    update study_auth_sessions set revoked_at=now_at where session_id=s.id;
    insert into study_events(session_id,stage,event_type) values(s.id,s.stage,'study_withdrawn');
    return jsonb_build_object('status','withdrawn');
  end if;
  if p_action='replay' then
    insert into study_replay_links(session_id,replay_id,capture_status)
      values(s.id,p_payload->>'id',p_payload->>'status')
      on conflict(session_id,replay_id) do update set capture_status=excluded.capture_status
      where study_replay_links.capture_status <> 'active';
    return '{}'::jsonb;
  end if;
  if p_action='incident' then
    aid := (p_payload->>'attemptId')::uuid;
    if p_payload->>'kind'='offline_draft_recovery' and p_payload ? 'revision' and
      exists(select 1 from study_attempts sa left join study_inline_drafts d on d.attempt_id=sa.id
        where sa.id=aid and sa.session_id=s.id and coalesce(d.revision,sa.final_inline_revision,0) >= (p_payload->>'revision')::integer) then
      return '{}'::jsonb;
    end if;
    insert into study_incidents(session_id,attempt_id,kind)
      select s.id,sa.id,p_payload->>'kind' from (select 1) x
      left join study_attempts sa on sa.id=aid and sa.session_id=s.id;
    if p_payload->>'kind'='offline_draft_recovery' then
      update study_attempts set recovery_incomplete=true where id=aid and session_id=s.id;
    end if;
    return '{}'::jsonb;
  end if;
  if p_action='event' then
    aid := (p_payload->>'attemptId')::uuid;
    -- Archive the exact prompt only after the client reports displaying non-empty highlights.
    insert into study_prompt_versions(attempt_id,revision,prompt,saved_at)
      select sa.id,r.prompt_revision,coalesce(e->>'renderedPrompt',d.prompt),now_at
      from jsonb_array_elements(p_payload->'events') e
      join study_attempts sa on sa.id=aid and sa.session_id=s.id and sa.condition='A'
      join study_model_requests r on r.id=(e->'metadata'->>'requestId')::uuid and r.attempt_id=sa.id
      left join study_inline_drafts d on d.attempt_id=sa.id and d.revision=r.prompt_revision
      where e->>'type'='audit_rendered' and r.kind='highlights' and r.status='succeeded'
        and jsonb_path_exists(r.response,'$.findings[0]')
        and r.prompt_fingerprint=sha256(convert_to(coalesce(e->>'renderedPrompt',d.prompt),'UTF8'))
      on conflict(attempt_id,revision) do nothing;
    insert into study_events(id,session_id,attempt_id,stage,event_type,client_at,metadata)
      select (e->>'id')::uuid,s.id,sa.id,coalesce(sa.stage,s.stage),e->>'type',(e->>'at')::timestamptz,coalesce(e->'metadata','{}')
      from jsonb_array_elements(p_payload->'events') e
      left join study_attempts sa on sa.id=aid and sa.session_id=s.id
      where aid is null or sa.id is not null
      on conflict(id) do nothing;
    return '{}'::jsonb;
  end if;
  if p_payload->>'stage' is distinct from s.stage::text then
    if p_action in ('submit','next','survey_submit') and (p_payload->>'stage')::integer<s.stage then
      return study_snapshot(s.id,p_tab);
    end if;
    return study_snapshot(s.id,p_tab) || '{"stale":true}';
  end if;

  if p_action='start' and def->>'kind' in ('demo','task') then
    if a.id is null then
      insert into study_attempts(session_id,stage,task_number,condition,practice,started_at,deadline_at)
        values(s.id,s.stage,(def->>'taskNumber')::integer,def->>'condition',def->>'kind'='demo',
          now_at, now_at+make_interval(secs=>(def->>'seconds')::integer)) returning * into a;
      insert into study_events(session_id,attempt_id,stage,event_type) values
        (s.id,a.id,s.stage,case when a.practice then 'demo_started' else 'task_started' end);
      insert into study_events(session_id,attempt_id,stage,event_type) values(s.id,a.id,s.stage,'stage_started')
        on conflict do nothing;
    end if;
    return study_snapshot(s.id,p_tab);
  end if;

  if p_action in ('survey_save','survey_submit') and def->>'kind'='survey' then
    rev := (p_payload->>'revision')::integer;
    insert into study_surveys(session_id,stage,version,answers,revision,saved_at)
      values(s.id,s.stage,s.assignment->>'questionnaireVersion',p_payload->'answers',rev,now_at)
      on conflict(session_id,stage) do update set answers=excluded.answers,revision=excluded.revision,saved_at=excluded.saved_at
      where study_surveys.revision<excluded.revision and study_surveys.submitted_at is null;
    if p_action='survey_submit' then
      update study_surveys set submitted_at=now_at where session_id=s.id and stage=s.stage and revision=rev;
      if not found then raise exception 'study:revision'; end if;
      insert into study_events(session_id,stage,event_type) values(s.id,s.stage,'survey_submitted');
      update study_sessions set stage=stage+1,status=case when stage=8 then 'complete' else 'active' end,
        completed_at=case when stage=8 then now_at else null end where id=s.id;
      if s.stage=8 then insert into study_events(session_id,stage,event_type) values(s.id,s.stage,'study_completed'); end if;
    end if;
    return study_snapshot(s.id,p_tab);
  end if;

  if a.id is null or a.id::text is distinct from p_payload->>'attemptId' then raise exception 'study:attempt'; end if;
  if p_action='next' and a.practice then
    perform study_finish_attempt(a.id,'next',now_at);
    insert into study_events(session_id,attempt_id,stage,event_type) values(s.id,a.id,s.stage,'demo_completed');
    update study_sessions set stage=stage+1 where id=s.id;
    return study_snapshot(s.id,p_tab);
  end if;
  if p_action='submit' and a.finalized_at is not null then return study_snapshot(s.id,p_tab); end if;
  if a.finalized_at is not null then raise exception 'study:closed'; end if;
  if p_action='submit' then
    if a.condition='A' and (p_payload ? 'revision') and (p_payload->>'revision')::integer <>
      coalesce((select revision from study_inline_drafts where attempt_id=a.id),0) then raise exception 'study:revision';
    end if;
    if a.condition='B' and (p_payload ? 'messageId') and (p_payload->>'messageId')::uuid is distinct from
      (select id from study_chat_messages where attempt_id=a.id order by sent_at desc,id desc limit 1) then
      raise exception 'study:revision';
    end if;
    perform study_finish_attempt(a.id,'manual',now_at);
    if not a.practice then update study_sessions set stage=stage+1 where id=s.id; end if;
    return study_snapshot(s.id,p_tab);
  end if;
  if p_action='save' then
    rev := (p_payload->>'revision')::integer;
    value := p_payload->>'text';
    if a.condition='A' then
      insert into study_inline_drafts(attempt_id,revision,prompt,saved_at) values(a.id,rev,value,now_at)
        on conflict(attempt_id) do update set prompt=excluded.prompt,revision=excluded.revision,saved_at=excluded.saved_at
        where study_inline_drafts.revision<excluded.revision;
    else
      insert into study_chat_drafts(attempt_id,revision,draft,saved_at) values(a.id,rev,value,now_at)
        on conflict(attempt_id) do update set draft=excluded.draft,revision=excluded.revision,saved_at=excluded.saved_at
        where study_chat_drafts.revision<excluded.revision;
    end if;
    return study_snapshot(s.id,p_tab);
  end if;
  if p_action='model_begin' then
    mode := p_payload->>'kind';
    rid := (p_payload->>'requestId')::uuid;
    prior := (p_payload->>'retryOf')::uuid;
    if prior is not null then
      select * into original from study_model_requests where id=prior and attempt_id=a.id and kind=mode and status='failed';
      if original.id is null then raise exception 'study:retry'; end if;
    end if;
    if mode='chat' and a.condition='B' then
      target := (p_payload->>'messageId')::uuid;
      if prior is null then
        insert into study_chat_messages(id,attempt_id,content,sent_at) values(target,a.id,p_payload->>'text',now_at)
          on conflict(id) do nothing;
        if found then
          insert into study_events(session_id,attempt_id,stage,event_type,metadata)
            values(s.id,a.id,s.stage,'chat_sent',jsonb_build_object('messageId',target));
        end if;
        if (p_payload->>'draftRevision')::integer>0 then
          insert into study_chat_drafts(attempt_id,revision,draft,saved_at) values(a.id,(p_payload->>'draftRevision')::integer,'',now_at)
            on conflict(attempt_id) do update set draft='',revision=excluded.revision,saved_at=excluded.saved_at
            where study_chat_drafts.revision<excluded.revision;
        end if;
      elsif original.chat_message_id<>target then raise exception 'study:retry'; end if;
      select content into value from study_chat_messages where id=target and attempt_id=a.id;
    elsif mode in ('highlights','details') and a.condition='A' then
      rev := (p_payload->>'revision')::integer;
      if prior is not null and original.prompt_revision<>rev then raise exception 'study:retry'; end if;
      select prompt into value from study_inline_drafts where attempt_id=a.id and revision=rev;
      if rev is distinct from (select revision from study_inline_drafts where attempt_id=a.id) then raise exception 'study:revision'; end if;
      if mode='details' then
        select response->'findings' into highlights from study_model_requests
          where attempt_id=a.id and prompt_revision=rev and kind='highlights' and status='succeeded'
          order by requested_at desc limit 1;
        if highlights is null or jsonb_array_length(highlights)=0 then raise exception 'study:attempt'; end if;
      end if;
    else raise exception 'study:condition';
    end if;
    if value is null then raise exception 'study:attempt'; end if;
    insert into study_model_requests(id,attempt_id,retry_of,kind,model,reasoning,prompt_revision,chat_message_id,requested_at,prompt_fingerprint)
      values(rid,a.id,prior,mode,p_payload->>'model',p_payload->>'reasoning',rev,target,now_at,
        case when mode='highlights' then sha256(convert_to(value,'UTF8')) end);
    insert into study_events(session_id,attempt_id,stage,event_type,metadata) values(s.id,a.id,s.stage,
      case when mode='chat' then 'chat_requested' else 'audit_requested' end,jsonb_build_object('requestId',rid,'retryOf',prior));
    return jsonb_build_object('text',value,'taskNumber',a.task_number,'requestId',rid,'highlights',highlights,
      'task',s.assignment->'tasks'->a.task_number::text);
  end if;
  raise exception 'study:action';
end $$;

create or replace view public.study_trial_metrics with (security_invoker=true) as
select a.id as attempt_id, a.session_id, s.protocol_version, (s.assignment->>'order')::integer as assigned_order,
  a.stage, (s.assignment->'stages'->a.stage->>'position')::integer as task_position, a.task_number, a.condition,
  a.started_at, a.deadline_at, a.stopped_at, a.finalized_at, a.completion_seconds, a.submission_mode,
  a.final_prompt, a.no_prompt_submitted, a.recovery_incomplete,
  (select count(*) from study_rendered_prompt_versions p where p.attempt_id=a.id) as saved_prompt_versions,
  (select count(*) from study_chat_messages m where m.attempt_id=a.id) as chat_messages,
  (select count(*) from study_model_requests r where r.attempt_id=a.id and r.kind='chat' and r.status='succeeded') as chat_replies,
  (select count(*) from study_model_requests r where r.attempt_id=a.id and r.kind='highlights') as audits_requested,
  (select count(*) from study_model_requests r where r.attempt_id=a.id and r.kind='highlights' and r.status='succeeded') as audits_succeeded,
  (select count(*) from study_model_requests r where r.attempt_id=a.id and r.retry_of is not null) as feedback_retries,
  (select count(*) from study_events e join study_model_requests r on r.id::text=e.metadata->>'requestId'
    where e.attempt_id=a.id and e.event_type='audit_rendered' and r.status='succeeded'
      and r.kind='highlights' and jsonb_path_exists(r.response,'$.findings[0]')) as audits_rendered,
  (select count(*) from study_events e where e.attempt_id=a.id and e.event_type='feedback_opened') as feedback_openings
from study_attempts a
join study_sessions s on s.id=a.session_id
where not a.practice and a.finalized_at is not null;
