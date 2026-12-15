create or replace view public.study_post_condition_results with (security_invoker=true) as
select r.session_id,r.stage,r.version,r.answers,r.submitted_at,
  s.assignment->'stages'->r.stage->>'condition' as condition,
  (s.assignment->'stages'->r.stage->>'block')::integer as condition_block,
  (select avg((r.answers->>item)::numeric)
   from unnest(array['mental','physical','temporal','performance','effort','frustration']) as item) as raw_tlx_mean,
  case when s.assignment->'surveys'->'condition' @> '[{"type":"tlx_7"}]'::jsonb then 1 else 0 end as tlx_scale_min,
  case when s.assignment->'surveys'->'condition' @> '[{"type":"tlx_7"}]'::jsonb then 7 else 100 end as tlx_scale_max
from public.study_surveys r join public.study_sessions s on s.id=r.session_id
where r.submitted_at is not null and s.assignment->'stages'->r.stage->>'survey'='condition';
