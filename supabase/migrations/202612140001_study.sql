create table public.study_participants (
  id uuid primary key default gen_random_uuid(),
  participant_code text not null unique,
  access_code_hash text not null,
  assigned_order smallint not null check (assigned_order between 1 and 8),
  status text not null default 'enabled' check (status in ('enabled', 'revoked')),
  created_at timestamptz not null default now()
);

create table public.study_sessions (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.study_participants on delete cascade,
  protocol_version text not null,
  assignment jsonb not null,
  stage smallint not null default 0 check (stage between 0 and 9),
  status text not null default 'active' check (status in ('active', 'complete', 'withdrawn', 'abandoned')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  last_seen_at timestamptz not null default now(),
  editor_id uuid,
  lease_until timestamptz
);
create unique index study_one_active_session on public.study_sessions(participant_id) where status = 'active';
create index study_sessions_participant on public.study_sessions(participant_id, started_at desc);

create table public.study_auth_sessions (
  token_hash text primary key,
  session_id uuid not null references public.study_sessions on delete cascade,
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index study_auth_session on public.study_auth_sessions(session_id);

create table public.study_login_limits (
  bucket text primary key,
  window_started_at timestamptz not null,
  attempts integer not null
);

create table public.study_consent_records (
  session_id uuid primary key references public.study_sessions on delete cascade,
  version text not null,
  accepted_at timestamptz not null default now()
);

create table public.study_attempts (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.study_sessions on delete cascade,
  stage smallint not null,
  task_number integer not null,
  condition text not null check (condition in ('A', 'B')),
  practice boolean not null,
  started_at timestamptz not null,
  deadline_at timestamptz not null,
  stopped_at timestamptz,
  finalized_at timestamptz,
  submission_mode text check (submission_mode in ('manual', 'timeout', 'next')),
  completion_seconds numeric,
  final_prompt text,
  final_inline_revision integer,
  final_chat_message_id uuid,
  no_prompt_submitted boolean,
  recovery_incomplete boolean not null default false,
  final_counts jsonb,
  unique(session_id, stage)
);

create table public.study_prompt_versions (
  attempt_id uuid not null references public.study_attempts on delete cascade,
  revision integer not null check (revision > 0),
  prompt text not null,
  saved_at timestamptz not null,
  primary key(attempt_id, revision)
);

create table public.study_chat_drafts (
  attempt_id uuid primary key references public.study_attempts on delete cascade,
  revision integer not null check (revision > 0),
  draft text not null,
  saved_at timestamptz not null
);

create table public.study_chat_messages (
  id uuid primary key,
  attempt_id uuid not null references public.study_attempts on delete cascade,
  content text not null check (length(btrim(content)) between 1 and 20000),
  sent_at timestamptz not null
);
create index study_chat_attempt on public.study_chat_messages(attempt_id, sent_at);
alter table public.study_attempts add foreign key (id, final_inline_revision)
  references public.study_prompt_versions(attempt_id, revision);
alter table public.study_attempts add foreign key (final_chat_message_id)
  references public.study_chat_messages(id);

create table public.study_model_requests (
  id uuid primary key,
  attempt_id uuid not null references public.study_attempts on delete cascade,
  retry_of uuid references public.study_model_requests(id),
  kind text not null check (kind in ('highlights','details','chat')),
  model text not null,
  reasoning text not null,
  prompt_revision integer,
  chat_message_id uuid references public.study_chat_messages(id),
  requested_at timestamptz not null,
  first_response_at timestamptz,
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running','succeeded','failed','cancelled')),
  provider_response_id text,
  response jsonb,
  error text,
  foreign key (attempt_id, prompt_revision) references public.study_prompt_versions(attempt_id, revision),
  check (
    (kind = 'chat' and chat_message_id is not null and prompt_revision is null)
    or (kind <> 'chat' and prompt_revision is not null and chat_message_id is null)
  )
);
create index study_request_attempt on public.study_model_requests(attempt_id, requested_at);
create index study_request_message on public.study_model_requests(chat_message_id);

create table public.study_surveys (
  session_id uuid not null references public.study_sessions on delete cascade,
  stage smallint not null,
  version text not null,
  answers jsonb not null,
  revision integer not null,
  saved_at timestamptz not null,
  submitted_at timestamptz,
  primary key(session_id, stage)
);

create table public.study_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.study_sessions on delete cascade,
  attempt_id uuid references public.study_attempts on delete cascade,
  stage smallint not null,
  event_type text not null,
  client_at timestamptz,
  server_at timestamptz not null default clock_timestamp(),
  metadata jsonb not null default '{}'
);
create index study_events_session on public.study_events(session_id, server_at);
create unique index study_stage_opened_once on public.study_events(session_id,stage,event_type)
  where event_type in ('stage_started','survey_started');

create table public.study_replay_links (
  session_id uuid not null references public.study_sessions on delete cascade,
  replay_id text not null,
  capture_status text not null,
  recorded_at timestamptz not null default now(),
  primary key(session_id, replay_id)
);

create table public.study_incidents (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.study_sessions on delete cascade,
  attempt_id uuid references public.study_attempts on delete cascade,
  kind text not null,
  recorded_at timestamptz not null default now(),
  resolved_at timestamptz,
  notes text
);
create index study_incident_session on public.study_incidents(session_id, recorded_at);

do $$
declare t text;
begin
  foreach t in array array[
    'study_participants','study_sessions','study_auth_sessions','study_login_limits','study_consent_records',
    'study_attempts','study_prompt_versions','study_chat_drafts','study_chat_messages','study_model_requests',
    'study_surveys','study_events','study_replay_links','study_incidents'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

create function public.study_check_login_limit(p_bucket text, p_limit integer)
returns boolean language sql set search_path = public as $$
  insert into study_login_limits(bucket,window_started_at,attempts) values (p_bucket,now(),1)
  on conflict (bucket) do update set
    attempts = case when study_login_limits.window_started_at < now() - interval '10 minutes' then 1 else study_login_limits.attempts + 1 end,
    window_started_at = case when study_login_limits.window_started_at < now() - interval '10 minutes' then now() else study_login_limits.window_started_at end
  returning attempts <= p_limit
$$;

create function public.study_login(p_participant uuid, p_verified_hash text, p_order integer, p_version text,
  p_assignment jsonb, p_consent_version text, p_token_hash text)
returns uuid language plpgsql set search_path = public as $$
declare person study_participants; s study_sessions;
begin
  select * into person from study_participants where id=p_participant for update;
  if person.id is null or person.status<>'enabled' or person.access_code_hash<>p_verified_hash then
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

create function public.study_finish_attempt(p_attempt uuid, p_mode text, p_now timestamptz)
returns void language plpgsql set search_path = public as $$
declare a study_attempts; v study_prompt_versions; m study_chat_messages; t timestamptz; content text;
begin
  select * into a from study_attempts where id=p_attempt for update;
  if a.id is null or a.finalized_at is not null then return; end if;
  t := case when p_mode='timeout' then a.deadline_at else least(p_now,a.deadline_at) end;
  if a.condition='A' then
    select * into v from study_prompt_versions where attempt_id=a.id and saved_at<=t order by revision desc limit 1;
  else
    select * into m from study_chat_messages where attempt_id=a.id and sent_at<=t order by sent_at desc,id desc limit 1;
  end if;
  content := coalesce(v.prompt,m.content,'');
  update study_attempts set stopped_at=t,finalized_at=p_now,submission_mode=p_mode,
    completion_seconds=extract(epoch from t-started_at),final_prompt=content,final_inline_revision=v.revision,
    final_chat_message_id=m.id,no_prompt_submitted=length(btrim(content))=0,
    final_counts=jsonb_build_object(
      'savedPromptVersions',(select count(*) from study_prompt_versions where attempt_id=a.id and saved_at<=t),
      'chatMessages',(select count(*) from study_chat_messages where attempt_id=a.id and sent_at<=t),
      'feedbackRequested',(select count(*) from study_model_requests where attempt_id=a.id and requested_at<=t),
      'feedbackSucceeded',(select count(*) from study_model_requests where attempt_id=a.id and status='succeeded' and finished_at<=t),
      'feedbackOpened',(select count(*) from study_events where attempt_id=a.id and event_type='feedback_opened' and server_at<=t)
    ) where id=a.id;
  insert into study_events(session_id,attempt_id,stage,event_type,metadata)
    values(a.session_id,a.id,a.stage,case when p_mode='timeout' then 'task_timed_out' else 'task_submitted' end,
      jsonb_build_object('practice',a.practice,'mode',p_mode));
end $$;

create function public.study_snapshot(p_session uuid, p_tab uuid)
returns jsonb language sql stable set search_path = public as $$
  select jsonb_build_object('id',s.id,'protocolVersion',s.protocol_version,'status',s.status,'stageIndex',s.stage,
    'stage',s.assignment->'stages'->s.stage,'serverTime',clock_timestamp(),
    'task',s.assignment->'tasks'->(s.assignment->'stages'->s.stage->>'taskNumber'),
    'readOnly',coalesce(s.editor_id<>p_tab and s.lease_until>clock_timestamp(),false),
    'attempt',case when a.id is null then null else jsonb_build_object(
      'id',a.id,'startedAt',a.started_at,'deadlineAt',a.deadline_at,'finished',a.finalized_at is not null,
      'prompt',coalesce(v.prompt,''),'revision',coalesce(v.revision,0),'draft',coalesce(d.draft,''),
      'draftRevision',coalesce(d.revision,0),'messages',coalesce(msg.items,'[]'),
      'audits',coalesce(audit.items,'[]')) end,
    'survey',case when sv.session_id is null then null else jsonb_build_object('answers',sv.answers,'revision',sv.revision) end,
    'questions',s.assignment->'surveys'->(s.assignment->'stages'->s.stage->>'survey'))
  from study_sessions s
  left join study_attempts a on a.session_id=s.id and a.stage=s.stage
  left join lateral (select * from study_prompt_versions where attempt_id=a.id order by revision desc limit 1) v on true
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
    where r.attempt_id=a.id and r.prompt_revision=v.revision and r.status='succeeded'
  ) audit on true
  left join study_surveys sv on sv.session_id=s.id and sv.stage=s.stage
  where s.id=p_session
$$;

create function public.study_action(p_token text, p_order integer, p_tab uuid, p_action text, p_payload jsonb)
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
      exists(select 1 from study_prompt_versions where attempt_id=aid and revision >= (p_payload->>'revision')::integer) then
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
      coalesce((select max(revision) from study_prompt_versions where attempt_id=a.id),0) then raise exception 'study:revision';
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
      insert into study_prompt_versions(attempt_id,revision,prompt,saved_at)
        select a.id,rev,value,now_at where rev>coalesce((select max(revision) from study_prompt_versions where attempt_id=a.id),0);
      if found then insert into study_events(session_id,attempt_id,stage,event_type,metadata)
        values(s.id,a.id,s.stage,'prompt_saved',jsonb_build_object('revision',rev)); end if;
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
      select prompt into value from study_prompt_versions where attempt_id=a.id and revision=rev;
      if rev is distinct from (select max(revision) from study_prompt_versions where attempt_id=a.id) then raise exception 'study:revision'; end if;
      if mode='details' then
        select response->'findings' into highlights from study_model_requests
          where attempt_id=a.id and prompt_revision=rev and kind='highlights' and status='succeeded'
          order by requested_at desc limit 1;
        if highlights is null or jsonb_array_length(highlights)=0 then raise exception 'study:attempt'; end if;
      end if;
    else raise exception 'study:condition';
    end if;
    if value is null then raise exception 'study:attempt'; end if;
    insert into study_model_requests(id,attempt_id,retry_of,kind,model,reasoning,prompt_revision,chat_message_id,requested_at)
      values(rid,a.id,prior,mode,p_payload->>'model',p_payload->>'reasoning',rev,target,now_at);
    insert into study_events(session_id,attempt_id,stage,event_type,metadata) values(s.id,a.id,s.stage,
      case when mode='chat' then 'chat_requested' else 'audit_requested' end,jsonb_build_object('requestId',rid,'retryOf',prior));
    return jsonb_build_object('text',value,'taskNumber',a.task_number,'requestId',rid,'highlights',highlights,
      'task',s.assignment->'tasks'->a.task_number::text);
  end if;
  raise exception 'study:action';
end $$;

create function public.study_finish_request(p_request uuid, p_status text, p_response jsonb, p_error text,
  p_first_at timestamptz, p_provider_id text)
returns void language plpgsql set search_path = public as $$
declare r study_model_requests; a study_attempts;
begin
  update study_model_requests set status=p_status,response=p_response,error=p_error,finished_at=clock_timestamp(),
    first_response_at=p_first_at,provider_response_id=p_provider_id
    where id=p_request and status='running' returning * into r;
  if r.id is null then return; end if;
  select * into a from study_attempts where id=r.attempt_id;
  insert into study_events(session_id,attempt_id,stage,event_type,metadata) values(a.session_id,a.id,a.stage,
    case when r.kind='chat' and p_status='succeeded' then 'chat_received'
         when r.kind='chat' then 'chat_failed'
         when p_status='succeeded' then 'audit_completed' else 'audit_failed' end,
    jsonb_build_object('requestId',r.id,'status',p_status));
end $$;

-- Supabase grants EXECUTE to PUBLIC by default. These RPCs are server-only.
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in (
      'study_check_login_limit','study_login','study_finish_attempt','study_snapshot','study_action','study_finish_request')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated',f);
    execute format('grant execute on function %s to service_role',f);
  end loop;
end $$;

