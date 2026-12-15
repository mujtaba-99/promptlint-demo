-- The tooltip can group overlapping findings. Count each underlying finding
-- once as opened while keeping separate counts for repeated hover events.
create view public.study_inline_highlight_engagement with (security_invoker=true) as
with rendered as (
  select r.id as request_id, r.attempt_id, r.prompt_revision as revision,
    min(coalesce(e.client_at,e.server_at)) as first_rendered_at,
    array(
      select distinct (finding->>'id')::integer
      from jsonb_path_query(r.response,'$.findings[*]') as finding
      where finding->>'id' ~ '^[1-6]$'
      order by 1
    ) as highlight_ids
  from public.study_model_requests r
  join public.study_rendered_prompt_versions v
    on v.attempt_id=r.attempt_id and v.revision=r.prompt_revision
  join public.study_events e on e.attempt_id=r.attempt_id
    and e.event_type='audit_rendered' and e.metadata->>'requestId'=r.id::text
  where r.kind='highlights' and r.status='succeeded'
  group by r.id
)
select r.request_id, r.attempt_id, a.session_id, a.stage, a.task_number, a.practice, r.revision, r.first_rendered_at,
  cardinality(r.highlight_ids) as highlights_shown,
  cardinality(h.opened_ids) as highlights_opened,
  cardinality(r.highlight_ids)-cardinality(h.opened_ids) as highlights_unopened,
  h.hover_events, r.highlight_ids, h.opened_ids, h.hover_counts_by_highlight
from rendered r
join public.study_attempts a on a.id=r.attempt_id
cross join lateral (
  with hits as (
    select e.id as event_id, finding_id
    from public.study_events e
    cross join unnest(r.highlight_ids) as finding_id
    where e.attempt_id=r.attempt_id and e.event_type='feedback_opened'
      and e.metadata->>'requestId'=r.request_id::text
      and coalesce(e.client_at,e.server_at)>=r.first_rendered_at
      and finding_id::text=any(string_to_array(e.metadata->>'findingIds',','))
  ),
  per_highlight as (
    select finding_id, count(h.event_id) as hover_count
    from unnest(r.highlight_ids) as finding_id
    left join hits h using (finding_id)
    group by finding_id
  )
  select coalesce(array_agg(finding_id order by finding_id) filter (where hover_count>0),'{}') as opened_ids,
    (select count(distinct event_id) from hits) as hover_events,
    jsonb_object_agg(finding_id,hover_count) as hover_counts_by_highlight
  from per_highlight
) h
where cardinality(r.highlight_ids)>0;

revoke all on public.study_inline_highlight_engagement from public, anon, authenticated;
grant select on public.study_inline_highlight_engagement to service_role;
