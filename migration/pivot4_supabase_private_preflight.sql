-- PIVOT4 migration: private readiness checks only; never publish historical snapshots.
create view pivot4_import.cutover_parking_readiness
with (security_invoker=true) as
select s.run_id,s.property_id,s.slot_no,s.source_status,s.mapped_status,
  case when s.mapped_status='unknown' then 'HOLD_STATUS_UNMAPPED'
       when s.mapped_status='vacant' and not s.candidate_vacant then 'HOLD_OCCUPANCY_MARKERS'
       when s.mapped_status='vacant' then 'VACANT_CANDIDATE_RECHECK_ORIGINAL'
       else 'RECORDED_NONVACANT' end as readiness,
  false as eligible_for_live_availability
from pivot4_import.parking_preview s;
revoke all on pivot4_import.cutover_parking_readiness from public, anon, authenticated;
create view pivot4_import.cutover_readiness_summary
with (security_invoker=true) as
select r.run_id,r.source_read_time,r.counts_match,
       count(*) filter (where p.readiness like 'HOLD_%') as unresolved_slots,
       count(*) filter (where p.readiness='VACANT_CANDIDATE_RECHECK_ORIGINAL') as vacant_candidates,
       count(*) filter (where p.readiness='RECORDED_NONVACANT') as recorded_nonvacant,
       count(p.slot_no) as slots,
       false as ready_for_production
from pivot4_import.snapshot_validation r
left join pivot4_import.cutover_parking_readiness p using(run_id)
group by r.run_id,r.source_read_time,r.counts_match;
revoke all on pivot4_import.cutover_readiness_summary from public, anon, authenticated;

-- Firestore typed document decoding for private PIVOT4 staging.
-- Original source_document always remains intact. Unknown types fail closed.
create function pivot4_import.decode_firestore_value(v jsonb)
returns jsonb language plpgsql immutable strict set search_path='' as $$
declare out_v jsonb;
begin
 if jsonb_typeof(v)<>'object' or (select count(*) from jsonb_object_keys(v))<>1 then raise exception 'INVALID_FIRESTORE_VALUE'; end if;
 if v ? 'stringValue' then return v->'stringValue';
 elsif v ? 'integerValue' then return to_jsonb((v->>'integerValue')::bigint);
 elsif v ? 'booleanValue' then return v->'booleanValue';
 elsif v ? 'nullValue' then return 'null'::jsonb;
 elsif v ? 'timestampValue' then return v->'timestampValue';
 elsif v ? 'arrayValue' then
   select coalesce(jsonb_agg(pivot4_import.decode_firestore_value(e.val) order by e.ord),'[]'::jsonb) into out_v
   from jsonb_array_elements(coalesce(v#>'{arrayValue,values}','[]'::jsonb)) with ordinality e(val,ord);
   return out_v;
 elsif v ? 'mapValue' then
   select coalesce(jsonb_object_agg(e.key,pivot4_import.decode_firestore_value(e.value)),'{}'::jsonb) into out_v
   from jsonb_each(coalesce(v#>'{mapValue,fields}','{}'::jsonb)) e;
   return out_v;
 else raise exception 'UNSUPPORTED_FIRESTORE_VALUE_TYPE';
 end if;
end $$;
revoke all on function pivot4_import.decode_firestore_value(jsonb) from public,anon,authenticated;
create view pivot4_import.cutover_document_preview with (security_invoker=true) as
select run_id,document_path,source_document->>'updateTime' as source_update_time,
       pivot4_import.decode_firestore_value(jsonb_build_object('mapValue',jsonb_build_object('fields',source_document->'fields'))) as decoded
from pivot4_import.snapshot_documents;
revoke all on pivot4_import.cutover_document_preview from public,anon,authenticated;
