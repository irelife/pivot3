-- Private bundle for validating PIVOT4 UI data compatibility, never an API exposed to users.
create function pivot4_import.cutover_read_bundle(p_run uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
select jsonb_build_object(
 'run_id', v.run_id, 'source_read_time', v.source_read_time,
 'counts_match', v.counts_match, 'ready_for_production', false,
 'buildings', coalesce((
   select jsonb_object_agg(split_part(document_path,'/',4),decoded)
   from pivot4_import.cutover_document_preview
   where run_id=p_run and split_part(document_path,'/',3)='buildings'
 ),'{}'::jsonb),
 'contracts', coalesce((
   select jsonb_object_agg(split_part(document_path,'/',4),decoded)
   from pivot4_import.cutover_document_preview
   where run_id=p_run and split_part(document_path,'/',3)='contracts'
 ),'{}'::jsonb),
 'owners', (
   select decoded from pivot4_import.cutover_document_preview
   where run_id=p_run and document_path='pivot4/data/misc/owners'
 ),
 'review_slots', coalesce((
   select jsonb_agg(jsonb_build_object('property_id',property_id,'slot_no',slot_no,'readiness',readiness) order by property_id,slot_no)
   from pivot4_import.cutover_parking_readiness where run_id=p_run and readiness like 'HOLD_%'
 ),'[]'::jsonb)
) from pivot4_import.snapshot_validation v where v.run_id=p_run and v.counts_match;
$$;
revoke all on function pivot4_import.cutover_read_bundle(uuid) from public,anon,authenticated;