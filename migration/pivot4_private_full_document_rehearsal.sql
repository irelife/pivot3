-- Private, non-live migration rehearsal. Preserve all Firestore document payloads.
-- This table is never a source for a production screen and cannot be accessed by app roles.
create table pivot4_import.rehearsal_documents (
  run_id uuid not null,
  document_path text not null check (length(document_path)>0),
  source_update_time timestamptz not null,
  payload jsonb not null check (jsonb_typeof(payload)='object'),
  revision bigint not null default 1 check (revision>0),
  primary key(run_id,document_path)
);
alter table pivot4_import.rehearsal_documents enable row level security;
revoke all on table pivot4_import.rehearsal_documents from public,anon,authenticated;
comment on table pivot4_import.rehearsal_documents is 'Migration rehearsal only: never display as current production data.';
-- Do not overwrite a previous rehearsal; reject if source counts are not complete.
insert into pivot4_import.rehearsal_documents(run_id,document_path,source_update_time,payload)
select d.run_id,d.document_path,d.source_update_time::timestamptz,d.decoded
from pivot4_import.cutover_document_preview d
join pivot4_import.snapshot_validation v using(run_id)
where v.counts_match;
create function pivot4_import.rehearsal_compare_and_swap(
 p_run uuid,p_path text,p_expected bigint,p_payload jsonb
) returns bigint language plpgsql security invoker set search_path='' as $$
declare next_rev bigint;
begin
 if p_expected is null or p_expected<1 or p_payload is null or jsonb_typeof(p_payload)<>'object'
 then raise exception 'INVALID_REHEARSAL_UPDATE'; end if;
 update pivot4_import.rehearsal_documents
 set payload=p_payload,revision=revision+1
 where run_id=p_run and document_path=p_path and revision=p_expected
 returning revision into next_rev;
 if not found then raise exception 'STALE_OR_MISSING_REVISION' using errcode='40001'; end if;
 return next_rev;
end $$;
revoke all on function pivot4_import.rehearsal_compare_and_swap(uuid,text,bigint,jsonb) from public,anon,authenticated;

-- Verification (reverted test mutation):
do $test$ declare run uuid; path text; orig jsonb; rev bigint; begin
 select d.run_id,d.document_path,d.payload into run,path,orig from pivot4_import.rehearsal_documents d order by d.document_path limit 1;
 if run is null then raise exception 'NO_REHEARSAL'; end if;
 begin
 rev:=pivot4_import.rehearsal_compare_and_swap(run,path,1,orig||'{"__sol_synthetic_test":true}');
 if rev<>2 then raise exception 'REVISION_FAILED'; end if;
 begin
 perform pivot4_import.rehearsal_compare_and_swap(run,path,1,orig);
 raise exception 'STALE_WRITE_ACCEPTED';
 exception when serialization_failure then null; end;
 if not exists (select 1 from pivot4_import.rehearsal_documents where run_id=run and document_path=path and revision=2 and payload->>'__sol_synthetic_test'='true') then raise exception 'CHANGED_DATA_LOST';end if;
 raise exception 'rollback test only' using errcode='PZ001';
 exception when sqlstate 'PZ001' then null; end;
end $test$;
select count(*) as source_rows,count(r.document_path) as rehearsal_rows,count(*) filter (where r.payload is distinct from d.decoded or r.source_update_time is distinct from d.source_update_time::timestamptz or r.revision<>1) as mismatches,
has_table_privilege('authenticated','pivot4_import.rehearsal_documents','SELECT') as authenticated_access,
has_table_privilege('anon','pivot4_import.rehearsal_documents','SELECT') as anonymous_access
from pivot4_import.cutover_document_preview d left join pivot4_import.rehearsal_documents r using(run_id,document_path);