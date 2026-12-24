begin;
set local lock_timeout='3s';
alter table public.ai_request_log
  drop constraint if exists ai_request_log_kind_check,
  add constraint ai_request_log_kind_check check (kind in ('chat','query','rerank','answer_meta','needs','embed','marketing_selection','property_lead_intent','lead_behavior_review','image_read'));
commit;
