-- Guard: every kind of alert the server can queue is one this suite knows about, and the
-- tests that check its push text are listed here. Adding a new kind without push text and a
-- test makes this fail, so "the action happened but no notification went out" can't slip in.
--
-- Where each kind's push text is tested:
--   check_in_reminder, check_in_urgent, check_in_missed, check_in_ok  check_ins.test.sql, push.test.sql
--   sos, sos_response, sos_resolved                                    sos.test.sql
--   heading_home, got_home, home_reminder, home_overdue                heading_home.test.sql
--   dd_leaving, dd_cancelled, dd_not_in_car, dd_left_behind            designated_drivers.test.sql
begin;
select plan(2);

select is(
  (select array_agg(k order by k) from (
     select (regexp_matches(pg_get_constraintdef(oid), '''([a-z_]+)''', 'g'))[1] as k
     from pg_constraint where conname = 'notifications_kind_check'
   ) kinds),
  (select array_agg(k order by k) from unnest(array[
    'check_in_missed', 'check_in_ok', 'check_in_reminder', 'check_in_urgent',
    'dd_cancelled', 'dd_left_behind', 'dd_leaving', 'dd_not_in_car',
    'got_home', 'heading_home', 'home_overdue', 'home_reminder',
    'sos', 'sos_resolved', 'sos_response'
  ]::text[]) as k),
  'every alert kind is known here (add push text + a test, then add it to this list)'
);

-- The push sender has no kind filter: anything queued for someone with a phone goes out.
select ok(
  (select prosrc from pg_proc where proname = 'send_pushes') not like '% n.kind in%'
  and (select prosrc from pg_proc where proname = 'send_pushes') not like '% n.kind =%'
  and (select prosrc from pg_proc where proname = 'send_pushes') not like '% n.kind <>%',
  'the push sender doesn''t skip any kind of alert'
);

select * from finish();
rollback;
