-- PIVOT4: explicitly authorize registered Firebase identities; never trust login alone.
-- This private gate has no API grants and initially denies every identity.
create table pivot4.authorized_identity (
  firebase_uid text primary key check (length(firebase_uid) between 1 and 128),
  access_level text not null check (access_level in ('read','write')),
  enabled boolean not null default false,
  registered_at timestamptz not null default now()
);
alter table pivot4.authorized_identity enable row level security;
revoke all on table pivot4.authorized_identity from public, anon, authenticated;
create function pivot4.identity_access(claims jsonb, required_access text)
returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce(
  required_access in ('read','write')
  and claims->>'iss'='https://securetoken.google.com/pivot-3e851'
  and claims->>'aud'='pivot-3e851'
  and claims->>'role'='authenticated'
  and coalesce(claims#>>'{firebase,sign_in_provider}','') not in ('','anonymous')
  and claims->>'sub' is not null
  and exists (
   select 1 from pivot4.authorized_identity a
    where a.firebase_uid=claims->>'sub' and a.enabled
      and (a.access_level='write' or required_access='read')
  ),false)
$$;
revoke all on function pivot4.identity_access(jsonb,text) from public,anon,authenticated;
comment on function pivot4.identity_access(jsonb,text) is 'Private preflight only: caller must provide verified token claims from trusted auth context, never client-supplied JSON. No production access granted.';
