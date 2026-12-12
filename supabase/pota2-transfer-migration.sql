-- Run once in Supabase SQL Editor for Pota2 cross-device transfer.
-- A 12-character single-use code stays valid for 7 days. The server moves
-- the sender's ranking ownership only after the destination confirms receipt.
begin;

create table if not exists public.pota2_transfer_codes (
 code text primary key check (code ~ '^[A-F0-9]{12}$'),
 owner_id uuid not null references auth.users(id) on delete cascade,
 payload jsonb not null,
 expires_at timestamptz not null,
 claimed_by uuid references auth.users(id) on delete set null,
 completed_at timestamptz,
 created_at timestamptz not null default now()
);
create index if not exists pota2_transfer_codes_owner_idx on public.pota2_transfer_codes(owner_id);
alter table public.pota2_transfer_codes enable row level security;
revoke all on public.pota2_transfer_codes from anon,authenticated;
grant usage on schema public to authenticated;

create or replace function public.pota2_transfer_send(p_payload jsonb)
returns text language plpgsql security definer set search_path=public,pg_temp as $$
declare
 v_uid uuid:=auth.uid();
 v_code text;
 v_attempt integer;
begin
 if v_uid is null then raise exception 'Authentication required'; end if;
 if jsonb_typeof(p_payload)<>'object'
   or not (p_payload ? 'poketama-2-progress-v2')
   or octet_length(p_payload::text)>3000000 then
   raise exception 'Invalid game save (maximum 3MB)';
 end if;
 if not exists(select 1 from public.ranking_profiles where user_id=v_uid) then
   -- The ranking profile is optional; a game without any ranking history transfers too.
   null;
 end if;
 -- Never invalidate a code already claimed by another device.
 if exists(select 1 from public.pota2_transfer_codes
   where owner_id=v_uid and claimed_by is not null and completed_at is null and expires_at>now()) then
   raise exception 'A transfer is already being received';
 end if;
 delete from public.pota2_transfer_codes where owner_id=v_uid and claimed_by is null;
 for v_attempt in 1..8 loop
   v_code:=upper(left(replace(gen_random_uuid()::text,'-',''),12));
   begin
     insert into public.pota2_transfer_codes(code,owner_id,payload,expires_at)
     values(v_code,v_uid,p_payload,now()+interval '7 days');
     return v_code;
   exception when unique_violation then null;
   end;
 end loop;
 raise exception 'Could not issue a unique transfer code';
end;
$$;

create or replace function public.pota2_transfer_claim(p_code text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 v_uid uuid:=auth.uid();
 v_code text:=upper(btrim(p_code));
 v_row public.pota2_transfer_codes%rowtype;
begin
 if v_uid is null then raise exception 'Authentication required'; end if;
 if v_code !~ '^[A-F0-9]{12}$' then raise exception 'Invalid transfer code'; end if;
 select * into v_row from public.pota2_transfer_codes
 where code=v_code for update;
 if not found or v_row.expires_at<=now() then raise exception 'Transfer code not found or expired'; end if;
 if v_row.owner_id=v_uid then raise exception 'Cannot transfer to the same account'; end if;
 if v_row.completed_at is not null then raise exception 'Transfer already completed'; end if;
 if v_row.claimed_by is not null and v_row.claimed_by<>v_uid then
   raise exception 'Transfer code already claimed';
 end if;
 if exists(select 1 from public.ranking_profiles where user_id=v_uid) then
   raise exception 'This account already has ranking data';
 end if;
 update public.pota2_transfer_codes set claimed_by=v_uid where code=v_code;
 return v_row.payload;
end;
$$;

create or replace function public.pota2_transfer_finish(p_code text)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare
 v_uid uuid:=auth.uid();
 v_row public.pota2_transfer_codes%rowtype;
 v_profile jsonb;
 v_first jsonb;
 v_second jsonb;
 v_first_records jsonb;
 v_second_records jsonb;
begin
 if v_uid is null then raise exception 'Authentication required'; end if;
 select * into v_row from public.pota2_transfer_codes where code=upper(btrim(p_code)) for update;
 if not found or v_row.claimed_by is distinct from v_uid then
   raise exception 'Transfer was not claimed by this account';
 end if;
 if v_row.completed_at is not null then return true; end if;
 if v_row.expires_at<=now() then raise exception 'Transfer code expired'; end if;
 if exists(select 1 from public.ranking_profiles where user_id=v_uid) then
   raise exception 'Destination already has ranking data';
 end if;

 select to_jsonb(p) into v_profile from public.ranking_profiles p where p.user_id=v_row.owner_id for update;
 if v_profile is not null then
   select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into v_first
     from public.ranking_hall x where x.user_id=v_row.owner_id;
   select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into v_second
     from public.ranking_hall2 x where x.user_id=v_row.owner_id;
   select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into v_first_records
     from public.ranking_hall_records x where x.user_id=v_row.owner_id;
   select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) into v_second_records
     from public.ranking_hall2_records x where x.user_id=v_row.owner_id;

   -- Removing the old profile cascades its leaderboard rows. Restore them
   -- under the receiving user in the same atomic database transaction.
   delete from public.ranking_profiles where user_id=v_row.owner_id;
   insert into public.ranking_profiles
     select (jsonb_populate_record(null::public.ranking_profiles,
       v_profile || jsonb_build_object('user_id',v_uid))).*;
   insert into public.ranking_hall
     select (jsonb_populate_record(null::public.ranking_hall,
       x.value || jsonb_build_object('user_id',v_uid))).*
     from jsonb_array_elements(v_first) x;
   insert into public.ranking_hall2
     select (jsonb_populate_record(null::public.ranking_hall2,
       x.value || jsonb_build_object('user_id',v_uid))).*
     from jsonb_array_elements(v_second) x;
   insert into public.ranking_hall_records
     select (jsonb_populate_record(null::public.ranking_hall_records,
       x.value || jsonb_build_object('user_id',v_uid))).*
     from jsonb_array_elements(v_first_records) x;
   insert into public.ranking_hall2_records
     select (jsonb_populate_record(null::public.ranking_hall2_records,
       x.value || jsonb_build_object('user_id',v_uid))).*
     from jsonb_array_elements(v_second_records) x;
 end if;
 update public.pota2_transfer_codes set completed_at=now(),payload='{}'::jsonb
 where code=v_row.code;
 return true;
end;
$$;

revoke all on function public.pota2_transfer_send(jsonb) from public,anon;
revoke all on function public.pota2_transfer_claim(text) from public,anon;
revoke all on function public.pota2_transfer_finish(text) from public,anon;
grant execute on function public.pota2_transfer_send(jsonb) to authenticated;
grant execute on function public.pota2_transfer_claim(text) to authenticated;
grant execute on function public.pota2_transfer_finish(text) to authenticated;
commit;
notify pgrst,'reload schema';
