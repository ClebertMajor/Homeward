begin;
select plan(8);

select has_table('public', 'campuses', 'campuses table exists');

select is(
  (select relrowsecurity from pg_class where oid = 'public.campuses'::regclass),
  true,
  'RLS is enabled on campuses'
);

-- Signed-out user can read LSU
set local role anon;
select is(
  (select security_phone from public.campuses where slug = 'lsu'),
  '+12255783231',
  'anon can read LSU security phone'
);

-- Signed-in user can read LSU
reset role;
set local role authenticated;
select is(
  (select count(*)::int from public.campuses where slug = 'lsu'),
  1,
  'authenticated can read LSU'
);

-- Clients cannot write
select throws_ok(
  $$insert into public.campuses (slug, name, short_name, timezone, security_phone, security_phone_label, center_lat, center_lng)
    values ('fake', 'Fake U', 'FU', 'UTC', '+15555550100', 'x', 0, 0)$$,
  '42501', null, 'authenticated cannot insert campuses'
);
select throws_ok(
  $$update public.campuses set security_phone = '+15555550100' where slug = 'lsu'$$,
  '42501', null, 'authenticated cannot update campuses'
);
select throws_ok(
  $$delete from public.campuses where slug = 'lsu'$$,
  '42501', null, 'authenticated cannot delete campuses'
);

-- Inactive campuses are hidden from clients
reset role;
insert into public.campuses (slug, name, short_name, timezone, security_phone, security_phone_label, center_lat, center_lng, is_active)
values ('hidden', 'Hidden U', 'HU', 'UTC', '+15555550100', 'x', 0, 0, false);
set local role authenticated;
select is(
  (select count(*)::int from public.campuses where slug = 'hidden'),
  0,
  'inactive campuses are not visible to clients'
);

select * from finish();
rollback;
