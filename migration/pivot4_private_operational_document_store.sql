-- Production-shaped private store. Never select a snapshot as live without a separately verified cutover.
create table pivot4.document_generation (
 run_id uuid primary key references pivot4_import.snapshot_runs(run_id),
 phase text not null default 'prepared' check (phase in ('prepared','active','retired')),
 prepared_at timestamptz not null default clock_timestamp(),
 activated_at timestamptz,
 check ((phase='active' and activated_at is not null) or phase<>'active')
);
create unique index pivot4_one_active_generation on pivot4.document_generation ((phase)) where phase='active';
create table pivot4.documents (
 run_id uuid not null references pivot4.document_generation(run_id),
 document_path text not null check (document_path like 'pivot4/%' and length(document_path)>7),
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 source_update_time timestamptz not null,
 revision bigint not null default 1 check(revision>0),
 updated_at timestamptz not null default clock_timestamp(),
 primary key(run_id,document_path)
);
create table pivot4.document_acknowledgements (
 request_id uuid primary key,
 run_id uuid not null,
 document_path text not null,
 expected_revision bigint not null,
 new_revision bigint not null check(new_revision=expected_revision+1),
 before_payload jsonb not null,
 after_payload jsonb not null,
 actor text not null,
 recorded_at timestamptz not null default clock_timestamp(),
 foreign key(run_id,document_path) references pivot4.documents(run_id,document_path)
);
alter table pivot4.document_generation enable row level security;
alter table pivot4.documents enable row level security;
alter table pivot4.document_acknowledgements enable row level security;
revoke all on pivot4.document_generation,pivot4.documents,pivot4.document_acknowledgements from public,anon,authenticated;
create function pivot4.prepare_document_generation(p_run uuid) returns bigint
language plpgsql security invoker set search_path='' as $$
declare n bigint; expected bigint;
begin
 select expected_documents into strict expected from pivot4_import.snapshot_validation where run_id=p_run and counts_match=true;
 insert into pivot4.document_generation(run_id) values(p_run);
 insert into pivot4.documents(run_id,document_path,payload,source_update_time)
 select run_id,document_path,decoded,source_update_time::timestamptz
 from pivot4_import.cutover_document_preview where run_id=p_run;
 get diagnostics n=row_count;
 if n<>expected then raise exception 'DOCUMENT_COUNT_MISMATCH'; end if;
 return n;
end; $$;
create function pivot4.write_document(p_run uuid,p_path text,p_expected bigint,p_payload jsonb,p_request uuid,p_actor text) returns bigint
language plpgsql security invoker set search_path='' as $$
declare oldrow pivot4.documents%rowtype; prior pivot4.document_acknowledgements%rowtype;
begin
 if p_expected is null or p_expected<1 or p_payload is null or jsonb_typeof(p_payload)<>'object' or p_request is null or nullif(trim(p_actor),'') is null then raise exception 'INVALID_DOCUMENT_MUTATION'; end if;
 perform 1 from pivot4.document_generation where run_id=p_run and phase='active' for share;
 if not found then raise exception 'CUTOVER_NOT_ACTIVE'; end if;
 select * into strict oldrow from pivot4.documents where run_id=p_run and document_path=p_path for update;
 select * into prior from pivot4.document_acknowledgements where request_id=p_request;
 if found then
  if prior.run_id=p_run and prior.document_path=p_path and prior.expected_revision=p_expected and prior.after_payload=p_payload and prior.actor=p_actor then return prior.new_revision; end if;
  raise exception 'REQUEST_ID_REUSED';
 end if;
 if oldrow.revision<>p_expected then raise exception 'STALE_REVISION' using errcode='40001'; end if;
 update pivot4.documents set payload=p_payload,revision=revision+1,updated_at=clock_timestamp() where run_id=p_run and document_path=p_path;
 insert into pivot4.document_acknowledgements(request_id,run_id,document_path,expected_revision,new_revision,before_payload,after_payload,actor)
 values(p_request,p_run,p_path,p_expected,p_expected+1,oldrow.payload,p_payload,p_actor);
 return p_expected+1;
end; $$;
revoke all on function pivot4.prepare_document_generation(uuid),pivot4.write_document(uuid,text,bigint,jsonb,uuid,text) from public,anon,authenticated;
comment on table pivot4.documents is 'Operational candidate only until verified source freeze, fresh snapshot, client verification, and explicit deployment. Private; no API grants.';
comment on table pivot4.document_acknowledgements is 'Server-side idempotent write acknowledgement and before/after audit. No app direct grants.';

alter table pivot4.documents drop constraint documents_document_path_check, add constraint documents_document_path_check check (document_path='config/pivot4' or (document_path like 'pivot4/%' and length(document_path)>7));
-- Verification (run after prepare_document_generation for a validated snapshot):
do $test$
declare g uuid; d text; old_payload jsonb; req uuid:=gen_random_uuid(); v bigint;
begin
 select run_id,document_path,payload into strict g,d,old_payload from pivot4.documents where document_path like 'pivot4/data/buildings/%' order by document_path limit 1;
 begin
  perform pivot4.write_document(g,d,1,old_payload,req,'test-only');
  raise exception 'INACTIVE_WRITE_ACCEPTED';
 exception when raise_exception then if sqlerrm<>'CUTOVER_NOT_ACTIVE' then raise; end if; end;
 begin
  update pivot4.document_generation set phase='active',activated_at=clock_timestamp() where run_id=g;
  v:=pivot4.write_document(g,d,1,old_payload||'{"__sol_test":true}',req,'test-only');
  if v<>2 then raise exception 'ACK_FAILED'; end if;
  v:=pivot4.write_document(g,d,1,old_payload||'{"__sol_test":true}',req,'test-only');
  if v<>2 then raise exception 'RETRY_FAILED'; end if;
  begin
   perform pivot4.write_document(g,d,1,old_payload,gen_random_uuid(),'test-only');
   raise exception 'STALE_ACCEPTED';
  exception when serialization_failure then null; end;
  if not exists(select 1 from pivot4.document_acknowledgements where request_id=req and before_payload=old_payload and after_payload=old_payload||'{"__sol_test":true}') then raise exception 'AUDIT_FAILED'; end if;
  raise exception 'rollback verification' using errcode='PZ001';
 exception when sqlstate 'PZ001' then null; end;
end $test$;
select count(*) as source_documents,count(d.document_path) as new_documents,count(*) filter(where d.payload is distinct from s.decoded or d.source_update_time is distinct from s.source_update_time::timestamptz or d.revision<>1) as mismatches,
(select count(*) from pivot4.document_generation where phase='active') as active_generations,
(select count(*) from pivot4.document_acknowledgements) as test_residue,
has_table_privilege('anon','pivot4.documents','SELECT') as anonymous_read,
has_table_privilege('authenticated','pivot4.documents','SELECT') as authenticated_read,
has_function_privilege('authenticated','pivot4.write_document(uuid,text,bigint,jsonb,uuid,text)','EXECUTE') as authenticated_write
from pivot4_import.cutover_document_preview s left join pivot4.documents d using(run_id,document_path);
