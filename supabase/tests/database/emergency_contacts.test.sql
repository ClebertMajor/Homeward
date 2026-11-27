-- Emergency contacts (M5): consent, STOP, who gets texted, tracking links.
-- The core promise: pending and opted-out contacts provably receive nothing.
--
-- The feature is switched off for now (20261126020000_hide_emergency_contacts.sql; see
-- contacts_hidden.test.sql). These tests switch it back on inside this transaction, so the
-- texting logic stays tested for when it returns. Everything is rolled back at the end.
begin;
select plan(65);

alter table public.sos_alerts enable trigger sos_alerts_text_contacts;
alter table public.sos_alerts enable trigger sos_alerts_text_contacts_ended;
alter table public.notifications enable trigger notifications_missed_text_contacts;
grant execute on function
  public.add_emergency_contact(text, text),
  public.resend_contact_consent(uuid),
  public.demo_contact_reply(uuid, text)
to authenticated;

-- ---------------------------------------------------------------------------
-- Helpers (same as sos.test.sql)
-- ---------------------------------------------------------------------------
create function pg_temp.new_user(p_email text) returns uuid language sql as $$
  insert into auth.users (id, email, aud, role)
  values (gen_random_uuid(), p_email, 'authenticated', 'authenticated')
  returning id
$$;

create function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  reset role;
  if p_uid is null then
    perform set_config('request.jwt.claims', '', true);
    perform set_config('role', 'anon', true);
  else
    perform set_config('request.jwt.claims',
      json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
  end if;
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
grant execute on all functions in schema pg_temp to anon, authenticated;
grant all on ids to anon, authenticated;

-- Admin reads (bypass RLS).
create function pg_temp.texts(p_phone text, p_kind text) returns int language sql security definer as $$
  select count(*)::int from public.sms_messages where phone = p_phone and kind = p_kind and direction = 'outbound'
$$;
create function pg_temp.all_texts(p_phone text) returns int language sql security definer as $$
  select count(*)::int from public.sms_messages where phone = p_phone and direction = 'outbound'
$$;
create function pg_temp.status(p_contact text) returns text language sql security definer as $$
  select status from public.emergency_contacts where id = (select v from ids where k = p_contact)
$$;
create function pg_temp.reply(p_phone text, p_body text) returns text language sql security definer as $$
  select private.handle_inbound_sms(p_phone, p_body)
$$;
create function pg_temp.token(p_sos text, p_contact text) returns text language sql security definer as $$
  select token from private.sos_contact_links
  where sos_id = (select v from ids where k = p_sos) and contact_id = (select v from ids where k = p_contact)
$$;
create function pg_temp.backdate_consent(p_contact text) returns void language sql security definer as $$
  update public.emergency_contacts set consent_sent_at = now() - interval '11 minutes'
  where id = (select v from ids where k = p_contact)
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- Phones (fake 555 numbers).
create temp table phones (k text primary key, v text);
insert into phones values
  ('mom',  '+12255550101'), ('dad', '+12255550102'), ('rm', '+12255550103'),
  ('sis',  '+12255550104'), ('extra', '+12255550105');
grant all on phones to anon, authenticated;
create function pg_temp.ph(p_k text) returns text language sql stable as $$ select v from phones where k = p_k $$;
grant execute on function pg_temp.ph(text) to anon, authenticated;

insert into ids values
  ('clay', pg_temp.new_user('clay@test.local')),
  ('ana',  pg_temp.new_user('ana@test.local')),
  ('lsu',  (select id from public.campuses where slug = 'lsu')),
  ('s1', gen_random_uuid()), ('s2', gen_random_uuid());
insert into public.profiles (id, display_name, campus_id, age_confirmed_at)
  select v, initcap(k), pg_temp.id('lsu'), now() from ids where k in ('clay', 'ana');

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.emergency_contacts'::regclass), 'RLS on emergency_contacts');
select ok((select relrowsecurity from pg_class where oid = 'public.sms_messages'::regclass), 'RLS on sms_messages');
select is(public.sms_mode(), 'demo', 'texts start in demo mode');

-- ---------------------------------------------------------------------------
-- Adding contacts
-- ---------------------------------------------------------------------------
select pg_temp.as_user(null);
select throws_ok($$select public.add_emergency_contact('Mom', '+12255550101')$$, '42501', null,
  'signed-out people can''t add contacts');

select pg_temp.as_user(pg_temp.id('clay'));
select throws_ok($$select public.add_emergency_contact('Mom', '2255550101')$$, '22023', 'invalid_phone',
  'phone numbers must be +1 and 10 digits');
select throws_ok($$select public.add_emergency_contact('', '+12255550101')$$, '22023', 'invalid_contact_name',
  'contacts need a name');

insert into ids select 'mom', (public.add_emergency_contact('Mom', pg_temp.ph('mom'))).id;
select is(pg_temp.status('mom'), 'pending', 'a new contact is pending');
select is(pg_temp.texts(pg_temp.ph('mom'), 'consent'), 1, 'they get a consent text');
select ok((select body like 'Clay added you as an emergency contact on Homeward.%Reply YES%STOP%'
           from public.sms_messages where phone = pg_temp.ph('mom') and kind = 'consent'),
  'the consent text says who, the app, YES and STOP');
select is((select status from public.sms_messages where phone = pg_temp.ph('mom') and kind = 'consent'), 'demo',
  'in demo mode it goes to the demo inbox');
select throws_ok(format('select public.add_emergency_contact(%L, %L)', 'Mom again', pg_temp.ph('mom')),
  '22023', 'contact_exists', 'no duplicate contacts');

insert into ids select 'dad', (public.add_emergency_contact('Dad', pg_temp.ph('dad'))).id;
insert into ids select 'rm',  (public.add_emergency_contact('Roommate', pg_temp.ph('rm'))).id;
insert into ids select 'sis', (public.add_emergency_contact('Sis', pg_temp.ph('sis'))).id;
select public.add_emergency_contact('Extra', '+12255550199');
select throws_ok(format('select public.add_emergency_contact(%L, %L)', 'One too many', pg_temp.ph('extra')),
  '22023', 'too_many_contacts', 'up to 5 contacts');

-- Who can see.
select is((select count(*)::int from public.emergency_contacts), 5, 'you see your contacts');
select is((select count(*)::int from public.sms_messages where kind = 'consent'), 5, 'and your demo inbox');
select pg_temp.as_user(pg_temp.id('ana'));
select is((select count(*)::int from public.emergency_contacts), 0, 'nobody else sees your contacts');
select is((select count(*)::int from public.sms_messages), 0, '…or your texts');
select throws_ok(format('select public.demo_contact_reply(%L, %L)', pg_temp.id('mom'), 'YES'),
  '42501', 'not_allowed', 'nobody else can reply for your contact');
select public.remove_emergency_contact(pg_temp.id('mom'));
select is(pg_temp.status('mom'), 'pending', 'nobody else can remove your contact');

-- Resending.
select pg_temp.as_user(pg_temp.id('clay'));
select throws_ok(format('select public.resend_contact_consent(%L)', pg_temp.id('mom')),
  '22023', 'consent_sent_recently', 'resending waits 10 minutes');
select pg_temp.backdate_consent('mom');
select public.resend_contact_consent(pg_temp.id('mom'));
select is(pg_temp.texts(pg_temp.ph('mom'), 'consent'), 2, 'then the consent text goes again');

-- ---------------------------------------------------------------------------
-- Replies
-- ---------------------------------------------------------------------------
select is(public.demo_contact_reply(pg_temp.id('mom'), ' yes! '), 'confirmed', 'Mom replies YES (any case, punctuation)');
select is(pg_temp.status('mom'), 'confirmed', 'Mom is confirmed');
select is(pg_temp.texts(pg_temp.ph('mom'), 'confirmed'), 1, 'Mom gets a thank-you with how to STOP');
select is((select count(*)::int from public.sms_messages where phone = pg_temp.ph('mom') and direction = 'inbound'), 1,
  'the reply shows in the inbox');

select public.demo_contact_reply(pg_temp.id('rm'), 'YES');
select is(public.demo_contact_reply(pg_temp.id('dad'), 'STOP'), 'opted_out', 'Dad replies STOP');
select is(pg_temp.status('dad'), 'opted_out', 'Dad is opted out right away');
select is(pg_temp.texts(pg_temp.ph('dad'), 'opted_out'), 1, 'the demo shows the opt-out confirmation');
select is(public.demo_contact_reply(pg_temp.id('dad'), 'YES'), 'ignored', 'YES after STOP does nothing');
select is(pg_temp.status('dad'), 'opted_out', '…Dad stays opted out');
select is(public.demo_contact_reply(pg_temp.id('sis'), 'lol what'), 'ignored', 'other replies change nothing');
select is(pg_temp.status('sis'), 'pending', 'Sis is still pending');

-- STOP applies to that number for everyone.
select pg_temp.as_user(pg_temp.id('ana'));
insert into ids select 'ana_dad', (public.add_emergency_contact('Mr. Major', pg_temp.ph('dad'))).id;
select is(pg_temp.status('ana_dad'), 'opted_out', 'someone else adding an opted-out number: opted out from the start');
select is(pg_temp.texts(pg_temp.ph('dad'), 'consent'), 1, '…and no consent text is sent to them');
insert into ids select 'ana_rm', (public.add_emergency_contact('Roomie', pg_temp.ph('rm'))).id;
select pg_temp.as_admin();
select is(pg_temp.reply(pg_temp.ph('rm'), 'STOP'), 'opted_out', 'Roommate texts STOP');
select ok(pg_temp.status('rm') = 'opted_out' and pg_temp.status('ana_rm') = 'opted_out',
  'STOP opts that number out for every user, including where they''d confirmed');

-- START opts back in, but doesn't confirm anyone.
select is(pg_temp.reply(pg_temp.ph('dad'), 'START'), 'opted_in', 'Dad texts START');
select ok(pg_temp.status('dad') = 'pending' and pg_temp.status('ana_dad') = 'pending', 'Dad is pending again everywhere');
select is(pg_temp.texts(pg_temp.ph('dad'), 'consent'), 3, 'each person''s consent text goes out again');
update public.emergency_contacts set consent_sent_at = now() - interval '1 minute' where id = pg_temp.id('dad');
select pg_temp.reply(pg_temp.ph('dad'), 'YES');
select ok(pg_temp.status('ana_dad') = 'confirmed' and pg_temp.status('dad') = 'pending',
  'YES confirms the most recent request only');

-- ---------------------------------------------------------------------------
-- SOS texts
-- ---------------------------------------------------------------------------
-- Clay: Mom confirmed, Dad pending, Roommate opted out, Sis pending.
select pg_temp.as_user(pg_temp.id('clay'));
insert into ids select 'n', (public.create_night('Friday', null, now(), now() + interval '5 hours')).id;
select public.start_session(pg_temp.id('n'));
select public.send_sos(pg_temp.id('s1'), pg_temp.id('n'), 30.41, -91.18, 12, now(), 0.4, now());

select pg_temp.as_admin();
select is(pg_temp.texts(pg_temp.ph('mom'), 'sos'), 1, 'a confirmed contact gets the SOS text');
select is(pg_temp.texts(pg_temp.ph('dad'), 'sos'), 0, 'a pending contact gets nothing');
select is(pg_temp.texts(pg_temp.ph('sis'), 'sos'), 0, '…nothing');
select is(pg_temp.texts(pg_temp.ph('rm'), 'sos'), 0, 'an opted-out contact gets nothing');
select ok((select body like 'SOS from Clay on Homeward at %See where they are: safetyapp://track/%call 911.'
           from public.sms_messages where phone = pg_temp.ph('mom') and kind = 'sos'),
  'the SOS text says who, when, the link, and 911');
select ok(position('30.41' in (select body from public.sms_messages where phone = pg_temp.ph('mom') and kind = 'sos')) = 0,
  'no coordinates in the text itself');
select is(char_length(pg_temp.token('s1', 'mom')), 32, 'each contact gets their own link');
select is((select link_token from public.sms_messages where phone = pg_temp.ph('mom') and kind = 'sos'),
  pg_temp.token('s1', 'mom'), 'the inbox can open it');

-- The link (no sign-in).
select pg_temp.as_user(null);
select is((public.tracking_info(pg_temp.token('s1', 'mom')) -> 'location' ->> 'latitude')::float, 30.41::float,
  'the link shows where they are, without signing in');
select is(public.tracking_info(pg_temp.token('s1', 'mom')) ->> 'name', 'Clay', '…and who');
select ok(public.tracking_info('x' || repeat('a', 31)) is null, 'a made-up link shows nothing');
select ok(public.tracking_info(null) is null, 'no link, nothing');
select throws_ok($$select count(*) from private.sos_contact_links$$, '42501', null, 'links can''t be listed');

-- Retries and repeats.
select pg_temp.as_user(pg_temp.id('clay'));
select public.send_sos(pg_temp.id('s1'), pg_temp.id('n'));
select pg_temp.as_admin();
select is(pg_temp.texts(pg_temp.ph('mom'), 'sos'), 1, 'a retried SOS doesn''t text twice');

-- STOP mid-SOS: no follow-up either.
select pg_temp.reply(pg_temp.ph('mom'), 'STOP');
select pg_temp.as_user(pg_temp.id('clay'));
select public.resolve_sos(pg_temp.id('s1'), 'resolved');
select pg_temp.as_admin();
select is(pg_temp.texts(pg_temp.ph('mom'), 'sos_resolved'), 0, 'a contact who said STOP mid-SOS gets no follow-up');
select pg_temp.as_user(null);
select ok(public.tracking_info(pg_temp.token('s1', 'mom')) -> 'location' = 'null'::jsonb,
  'once it''s over, the link shows no location');
select is(public.tracking_info(pg_temp.token('s1', 'mom')) ->> 'status', 'resolved', '…just that they''re safe');

-- Follow-up after resolve.
select pg_temp.reply(pg_temp.ph('mom'), 'START');
select pg_temp.reply(pg_temp.ph('mom'), 'YES');
select pg_temp.as_user(pg_temp.id('clay'));
select public.send_sos(pg_temp.id('s2'), pg_temp.id('n'), 30.41, -91.18, 12, now(), 0.4, now());
select public.resolve_sos(pg_temp.id('s2'), 'false_alarm');
select pg_temp.as_admin();
select is(pg_temp.texts(pg_temp.ph('mom'), 'sos_resolved'), 1, 'false alarm: the contact gets a follow-up');
select ok((select body like 'Clay''s SOS on Homeward was a false alarm.%' from public.sms_messages
           where phone = pg_temp.ph('mom') and kind = 'sos_resolved'), '…saying it was a false alarm');

-- Links expire after 24 hours.
update private.sos_contact_links set expires_at = now() - interval '1 second' where sos_id = pg_temp.id('s2');
select pg_temp.as_user(null);
select ok(public.tracking_info(pg_temp.token('s2', 'mom')) is null, 'an expired link shows nothing');

-- ---------------------------------------------------------------------------
-- Missed check-ins (off by default)
-- ---------------------------------------------------------------------------
select pg_temp.as_admin();
update public.session_participants set check_in_due_at = now() - interval '11 minutes', check_in_stage = 0
where session_id = pg_temp.id('n') and user_id = pg_temp.id('clay');
insert into public.session_participants (session_id, user_id) values (pg_temp.id('n'), pg_temp.id('ana'));
update public.session_participants set check_in_due_at = now() - interval '11 minutes', check_in_stage = 0
where session_id = pg_temp.id('n') and user_id = pg_temp.id('clay');
select private.process_check_ins();
select is(pg_temp.texts(pg_temp.ph('mom'), 'check_in_missed'), 0, 'missed check-ins don''t text contacts by default');

select pg_temp.as_user(pg_temp.id('clay'));
select public.set_missed_check_in_texts(true);
select public.check_in(pg_temp.id('n'));
select pg_temp.as_admin();
update public.session_participants set check_in_due_at = now() - interval '12 minutes', check_in_stage = 0
where session_id = pg_temp.id('n') and user_id = pg_temp.id('clay');
select private.process_check_ins();
select is(pg_temp.texts(pg_temp.ph('mom'), 'check_in_missed'), 1, 'with it on, confirmed contacts are texted once');
select is(pg_temp.texts(pg_temp.ph('dad'), 'check_in_missed'), 0, '…pending ones still aren''t');

-- ---------------------------------------------------------------------------
-- The core promise, across everything above
-- ---------------------------------------------------------------------------
select is((select count(*)::int from public.sms_messages m
           join public.emergency_contacts c on c.id = m.contact_id
           where m.direction = 'outbound' and m.kind in ('sos', 'sos_resolved', 'check_in_missed')
             and c.phone in (pg_temp.ph('dad'), pg_temp.ph('sis'), pg_temp.ph('rm'))
             and c.user_id = pg_temp.id('clay')), 0,
  'unconfirmed and opted-out contacts got no SOS or check-in texts at all');

-- Real texting on: demo replies are refused.
update private.config set value = 'twilio' where key = 'sms_mode';
select pg_temp.as_user(pg_temp.id('clay'));
select throws_ok(format('select public.demo_contact_reply(%L, %L)', pg_temp.id('sis'), 'YES'),
  '42501', 'not_allowed', 'with real texting on, nobody can fake a contact''s YES');
select pg_temp.as_admin();
update private.config set value = 'demo' where key = 'sms_mode';

-- Removing a contact.
select pg_temp.as_user(pg_temp.id('clay'));
select public.remove_emergency_contact(pg_temp.id('sis'));
select is((select count(*)::int from public.emergency_contacts where id = pg_temp.id('sis')), 0, 'you can remove a contact');

select * from finish();
rollback;
