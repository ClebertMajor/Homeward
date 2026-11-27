-- Emergency contacts switched off (20261126020000_hide_emergency_contacts.sql).
-- The promise: an SOS still reaches the night by push, and no contact is texted for
-- anything, even a confirmed contact with missed-check-in texts on. STOP still works.
begin;
select plan(14);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create function pg_temp.new_user(p_email text) returns uuid language sql as $$
  insert into auth.users (id, email, aud, role)
  values (gen_random_uuid(), p_email, 'authenticated', 'authenticated')
  returning id
$$;

create function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end;
$$;

create function pg_temp.as_admin() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

create temp table ids (k text primary key, v uuid);
create function pg_temp.id(p_k text) returns uuid language sql stable as $$
  select v from ids where k = p_k
$$;

-- Admin reads (bypass RLS).
create function pg_temp.texts_to(p_phone text) returns int language sql security definer as $$
  select count(*)::int from public.sms_messages where phone = p_phone and direction = 'outbound'
$$;
create function pg_temp.sos_pushes(p_sos text) returns int language sql security definer as $$
  select count(*)::int from public.notifications
  where sos_id = (select v from ids where k = p_sos) and kind = 'sos'
$$;
create function pg_temp.trigger_on(p_name text) returns boolean language sql security definer as $$
  select tgenabled <> 'D' from pg_trigger where tgname = p_name
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;
grant all on ids to anon, authenticated;

insert into ids values
  ('clay', pg_temp.new_user('clay@test.local')),
  ('ana',  pg_temp.new_user('ana@test.local')),
  ('lsu',  (select id from public.campuses where slug = 'lsu')),
  ('s1', gen_random_uuid());
insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  select v, initcap(k), pg_temp.id('lsu'), now() from ids where k in ('clay', 'ana');

-- Clay already has a confirmed contact from before the switch-off, with missed-check-in
-- texts turned on. Their data is kept.
insert into public.emergency_contacts (user_id, name, phone, status, consent_sent_at, confirmed_at)
values (pg_temp.id('clay'), 'Mom', '+12255550101', 'confirmed', now() - interval '1 day', now() - interval '1 day');
update public.profiles set text_contacts_on_missed_check_in = true where id = pg_temp.id('clay');

-- ---------------------------------------------------------------------------
-- Switched off, data kept
-- ---------------------------------------------------------------------------
select ok(not pg_temp.trigger_on('sos_alerts_text_contacts'), 'SOS texts to contacts are off');
select ok(not pg_temp.trigger_on('sos_alerts_text_contacts_ended'), 'SOS follow-up texts are off');
select ok(not pg_temp.trigger_on('notifications_missed_text_contacts'), 'missed check-in texts are off');
select is((select count(*)::int from public.emergency_contacts), 1, 'existing contacts are kept');

-- ---------------------------------------------------------------------------
-- The app can't start texting
-- ---------------------------------------------------------------------------
select pg_temp.as_user(pg_temp.id('clay'));
select throws_ok($$select public.add_emergency_contact('Dad', '+12255550102')$$, '42501', null,
  'adding a contact (which sends a consent text) is off');
select throws_ok(format('select public.resend_contact_consent(%L)',
    (select id from public.emergency_contacts limit 1)), '42501', null,
  'resending a consent text is off');

-- ---------------------------------------------------------------------------
-- SOS still reaches the night; nobody is texted
-- ---------------------------------------------------------------------------
insert into ids select 'n', (public.create_night('Friday', null, now(), now() + interval '5 hours')).id;
select public.start_session(pg_temp.id('n'));
select pg_temp.as_admin();
insert into public.session_participants (session_id, user_id) values (pg_temp.id('n'), pg_temp.id('ana'));

select pg_temp.as_user(pg_temp.id('clay'));
select lives_ok(format('select public.send_sos(%L, %L, 30.41, -91.18, 12, now(), 0.4, now())',
    pg_temp.id('s1'), pg_temp.id('n')), 'an SOS still goes out');
select pg_temp.as_admin();
select is(pg_temp.sos_pushes('s1'), 1, 'everyone else in the night gets the SOS push');
select is(pg_temp.texts_to('+12255550101'), 0, 'the confirmed contact is not texted');

select pg_temp.as_user(pg_temp.id('clay'));
select public.resolve_sos(pg_temp.id('s1'), 'resolved');
select pg_temp.as_admin();
select is(pg_temp.texts_to('+12255550101'), 0, '…not when the SOS is resolved either');

-- Missed check-in with texts turned on: the night is told, the contact isn't.
update public.session_participants set check_in_due_at = now() - interval '11 minutes', check_in_stage = 0
where session_id = pg_temp.id('n') and user_id = pg_temp.id('clay');
select private.process_check_ins();
select is((select count(*)::int from public.notifications
           where subject_id = pg_temp.id('clay') and kind = 'check_in_missed'), 1,
  'a missed check-in still tells the night');
select is(pg_temp.texts_to('+12255550101'), 0, '…but doesn''t text the contact');

-- ---------------------------------------------------------------------------
-- STOP is still honored
-- ---------------------------------------------------------------------------
select is(private.handle_inbound_sms('+12255550101', 'STOP'), 'opted_out', 'a contact can still text STOP');
select is((select status from public.emergency_contacts limit 1), 'opted_out', '…and is opted out right away');

select * from finish();
rollback;
