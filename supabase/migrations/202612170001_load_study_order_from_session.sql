-- Numbered study links share the same sign-in flow.
-- Resolve the order from the authenticated session before invoking the existing study actions.
create function public.study_session_action(p_token text, p_tab uuid, p_action text, p_payload jsonb)
returns jsonb language plpgsql set search_path = public as $$
declare
  saved_assignment jsonb;
  result jsonb;
begin
  select s.assignment into saved_assignment
  from public.study_auth_sessions auth
  join public.study_sessions s on s.id = auth.session_id
  where auth.token_hash = p_token;

  result := public.study_action(p_token, (saved_assignment->>'order')::integer, p_tab, p_action, p_payload);
  if result ? 'stageIndex' then
    return result || jsonb_build_object('firstCondition', saved_assignment->'stages'->0->>'condition');
  end if;
  return result;
end $$;

revoke all on function public.study_session_action(text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.study_session_action(text, uuid, text, jsonb) to service_role;
