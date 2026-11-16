-- M5: emergency contacts and texts (decided 2026-11-18, see docs/decisions.md).
--
-- Rules (CLAUDE.md "Emergency contacts"):
-- * Adding a contact sends a consent text. They get SOS texts only after replying YES.
--   Pending and opted-out contacts get nothing else, ever.
-- * STOP (and the usual synonyms) opts that phone number out of everything, for every
--   user, immediately. START opts back in (they still have to say YES again).
-- * An SOS texts your confirmed contacts with a tracking link (unique token per SOS per
--   contact, expires after 24 hours, shows no location once the SOS ends). Resolving,
--   false alarm, or the SOS closing sends them a follow-up.
-- * Missed check-ins text contacts only if you turn that on (off by default).
--
-- Delivery: every text goes into public.sms_messages. In 'demo' mode (the default, no
-- Twilio account) texts are "delivered" straight to the app's demo inbox, and the demo
-- inbox can simulate the contact's replies through the same handler a Twilio webhook will
-- call. In 'twilio' mode texts are queued for a sender (added when Twilio is set up) and
-- demo replies are refused, so nobody can fake a contact's consent.
-- Phone numbers and message bodies never go to logs.

-- ---------------------------------------------------------------------------
-- Server config (one place for the product name on the database side)
-- ---------------------------------------------------------------------------

create table private.config (
  key    text primary key,
  value  text not null
);

insert into private.config (key, value) values
  ('app_name', 'Homeward'),                         -- working name; change here to rename texts
  ('sms_mode', 'demo'),                             -- 'demo' | 'twilio'
  ('tracking_link_prefix', 'safetyapp://track/');   -- the web page replaces this in M7

create function private.config_value(p_key text)
returns text
language sql stable security definer set search_path = ''
as $$
  select value from private.config where key = p_key
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column text_contacts_on_missed_check_in boolean not null default false;

create table public.emergency_contacts (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  name           text not null check (char_length(btrim(name)) between 1 and 40),
  -- US numbers only for now (LSU launch), E.164.
  phone          text not null check (phone ~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$'),
  status         text not null default 'pending' check (status in ('pending', 'confirmed', 'opted_out')),
  consent_sent_at timestamptz,
  confirmed_at   timestamptz,
  opted_out_at   timestamptz,
  created_at     timestamptz not null default now(),
  unique (user_id, phone),
  check ((status = 'confirmed') = (confirmed_at is not null))
);

create index emergency_contacts_phone on public.emergency_contacts (phone);

-- A phone that said STOP. Applies to every user's contact with that number.
create table private.sms_opt_outs (
  phone         text primary key,
  opted_out_at  timestamptz not null default now()
);

create table public.sms_messages (
  id           uuid primary key default gen_random_uuid(),
  -- Whose contact this is about (the inbox owner). Null for texts from unknown numbers.
  user_id      uuid references auth.users (id) on delete cascade,
  contact_id   uuid references public.emergency_contacts (id) on delete cascade,
  direction    text not null check (direction in ('outbound', 'inbound')),
  kind         text not null check (kind in (
                 'consent', 'confirmed', 'opted_out', 'opted_in', 'help',
                 'sos', 'sos_resolved', 'check_in_missed', 'reply')),
  phone        text not null,
  body         text not null,
  -- Tracking link in an SOS text (the inbox shows a button for it).
  link_token   text,
  -- Makes sends idempotent (e.g. one SOS text per SOS per contact).
  dedupe_key   text unique,
  status       text not null check (status in ('demo', 'queued', 'sent', 'failed', 'received')),
  created_at   timestamptz not null default now(),
  sent_at      timestamptz
);

create index sms_messages_user on public.sms_messages (user_id, created_at desc);
create index sms_messages_contact on public.sms_messages (contact_id);
create index sms_messages_queued on public.sms_messages (created_at) where status = 'queued';

-- One link per SOS per contact.
create table private.sos_contact_links (
  token        text primary key,
  sos_id       uuid not null references public.sos_alerts (id) on delete cascade,
  contact_id   uuid not null references public.emergency_contacts (id) on delete cascade,
  expires_at   timestamptz not null,
  created_at   timestamptz not null default now(),
  unique (sos_id, contact_id)
);

alter table private.config enable row level security;
alter table private.sms_opt_outs enable row level security;
alter table private.sos_contact_links enable row level security;
alter table public.emergency_contacts enable row level security;
alter table public.sms_messages enable row level security;
revoke all on private.config, private.sms_opt_outs, private.sos_contact_links from public, anon, authenticated;
revoke all on public.emergency_contacts, public.sms_messages from anon, authenticated;
grant select on public.emergency_contacts, public.sms_messages to authenticated;

create policy "See your own emergency contacts"
  on public.emergency_contacts for select to authenticated
  using (user_id = auth.uid());

-- Your demo inbox: texts to and from your contacts.
create policy "See texts about your own contacts"
  on public.sms_messages for select to authenticated
  using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- Sending
-- ---------------------------------------------------------------------------

-- Queues one text (or "delivers" it to the demo inbox). Returns false if it was a repeat
-- (same dedupe key) or the number has opted out.
create function private.queue_sms(
  p_contact_id uuid,
  p_kind text,
  p_body text,
  p_dedupe_key text default null,
  p_link_token text default null,
  p_ignore_opt_out boolean default false
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_contact record;
  v_demo boolean := coalesce(private.config_value('sms_mode'), 'demo') = 'demo';
begin
  select id, user_id, phone into v_contact from public.emergency_contacts where id = p_contact_id;
  if not found then
    return false;
  end if;
  -- Opted-out numbers get nothing (except the one confirmation that they opted out).
  if not p_ignore_opt_out and exists (select 1 from private.sms_opt_outs where phone = v_contact.phone) then
    return false;
  end if;
  insert into public.sms_messages (user_id, contact_id, direction, kind, phone, body, link_token, dedupe_key, status, sent_at)
  values (v_contact.user_id, v_contact.id, 'outbound', p_kind, v_contact.phone, p_body, p_link_token, p_dedupe_key,
          case when v_demo then 'demo' else 'queued' end,
          case when v_demo then now() end)
  on conflict (dedupe_key) do nothing;
  return found;
end;
$$;

-- "Clay" from "Clay Major" for texts to people who may not know the app.
create function private.sender_name(p_user_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce((select display_name from public.profiles where id = p_user_id), 'Someone')
$$;

-- "11:02 PM" in the user's campus timezone.
create function private.local_time(p_user_id uuid, p_at timestamptz)
returns text
language sql stable security definer set search_path = ''
as $$
  select ltrim(to_char(p_at at time zone coalesce(
    (select c.timezone from public.profiles p join public.campuses c on c.id = p.campus_id where p.id = p_user_id),
    'America/Chicago'), 'HH12:MI AM'), '0')
$$;

create function private.send_consent(p_contact_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v record;
  v_sent boolean;
begin
  select id, user_id, status into v from public.emergency_contacts where id = p_contact_id;
  if not found or v.status <> 'pending' then
    return false;
  end if;
  v_sent := private.queue_sms(
    p_contact_id, 'consent',
    format('%s added you as an emergency contact on %s. If they send an SOS, you''ll get a text with where they are. Reply YES to agree or STOP to opt out. Msg & data rates may apply.',
           private.sender_name(v.user_id), private.config_value('app_name'))
    -- No dedupe key: resending is rate-limited instead (resend_contact_consent).
  );
  if v_sent then
    update public.emergency_contacts set consent_sent_at = now() where id = p_contact_id;
  end if;
  return v_sent;
end;
$$;

-- ---------------------------------------------------------------------------
-- Replies (Twilio webhook later; the demo inbox now)
-- ---------------------------------------------------------------------------

-- Handles a text from p_phone. Returns what it did: 'opted_out', 'opted_in', 'confirmed',
-- 'help', or 'ignored'.
create function private.handle_inbound_sms(p_phone text, p_body text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_word text := upper(regexp_replace(coalesce(p_body, ''), '[^A-Za-z]', '', 'g'));
  v_app text := private.config_value('app_name');
  v_demo boolean := coalesce(private.config_value('sms_mode'), 'demo') = 'demo';
  v_contact record;
  v_result text := 'ignored';
begin
  -- Keep a record of the reply in each matching inbox (the demo shows it).
  insert into public.sms_messages (user_id, contact_id, direction, kind, phone, body, status, sent_at)
  select c.user_id, c.id, 'inbound', 'reply', p_phone, left(coalesce(p_body, ''), 320), 'received', now()
  from public.emergency_contacts c where c.phone = p_phone;

  if v_word in ('STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'OPTOUT', 'REVOKE') then
    insert into private.sms_opt_outs (phone) values (p_phone) on conflict (phone) do nothing;
    update public.emergency_contacts
    set status = 'opted_out', opted_out_at = now(), confirmed_at = null
    where phone = p_phone and status <> 'opted_out';
    -- Drop anything still waiting to go to them.
    delete from public.sms_messages where phone = p_phone and status = 'queued';
    -- Twilio sends its own STOP confirmation on real numbers; the demo shows one.
    if v_demo then
      for v_contact in select id from public.emergency_contacts where phone = p_phone loop
        perform private.queue_sms(v_contact.id, 'opted_out',
          format('You''re opted out of %s texts and won''t get any more. Reply START to opt back in.', v_app),
          null, null, true);
      end loop;
    end if;
    return 'opted_out';
  end if;

  if v_word in ('START', 'UNSTOP') then
    delete from private.sms_opt_outs where phone = p_phone;
    -- Opting back in doesn't confirm anyone: each person has to ask again (YES).
    for v_contact in
      update public.emergency_contacts set status = 'pending', opted_out_at = null
      where phone = p_phone and status = 'opted_out'
      returning id
    loop
      perform private.send_consent(v_contact.id);
    end loop;
    return 'opted_in';
  end if;

  if v_word in ('YES', 'Y') then
    -- Confirms the most recent request (each consent text names who asked).
    select id, user_id into v_contact from public.emergency_contacts
    where phone = p_phone and status = 'pending' and consent_sent_at is not null
    order by consent_sent_at desc, created_at desc limit 1;
    if found then
      update public.emergency_contacts set status = 'confirmed', confirmed_at = now() where id = v_contact.id;
      perform private.queue_sms(v_contact.id, 'confirmed',
        format('Thanks! You''re %s''s emergency contact on %s. Reply STOP anytime to opt out.',
               private.sender_name(v_contact.user_id), v_app));
      v_result := 'confirmed';
    end if;
    return v_result;
  end if;

  if v_word in ('HELP', 'INFO') then
    for v_contact in select id from public.emergency_contacts where phone = p_phone loop
      perform private.queue_sms(v_contact.id, 'help',
        format('%s: texts when someone who listed you as an emergency contact sends an SOS. Reply STOP to opt out.', v_app),
        null, null, true);
    end loop;
    return 'help';
  end if;

  return 'ignored';
end;
$$;

-- ---------------------------------------------------------------------------
-- SOS and missed check-in texts (triggers, so the SOS and check-in code don't change)
-- ---------------------------------------------------------------------------

create function private.sos_text_contacts()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_contact record;
  v_token text;
  v_name text := private.sender_name(new.user_id);
begin
  for v_contact in
    select id from public.emergency_contacts where user_id = new.user_id and status = 'confirmed'
  loop
    v_token := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_');
    insert into private.sos_contact_links (token, sos_id, contact_id, expires_at)
    values (v_token, new.id, v_contact.id, new.created_at + interval '24 hours')
    on conflict (sos_id, contact_id) do nothing;
    if found then
      perform private.queue_sms(
        v_contact.id, 'sos',
        format('SOS from %s on %s at %s. Their friends were alerted. See where they are: %s%s If you think they''re in danger, call 911.',
               v_name, private.config_value('app_name'), private.local_time(new.user_id, new.created_at),
               private.config_value('tracking_link_prefix'), v_token),
        format('sos:%s:%s', new.id, v_contact.id),
        v_token
      );
    end if;
  end loop;
  return null;
end;
$$;

create trigger sos_alerts_text_contacts
  after insert on public.sos_alerts
  for each row execute function private.sos_text_contacts();

-- Everyone who got the SOS text gets the follow-up. (A contact you removed in the meantime
-- doesn't: removing them deletes their link. A contact who said STOP doesn't either.)
create function private.sos_text_contacts_ended()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_link record;
  v_name text := private.sender_name(new.user_id);
  v_body text;
begin
  v_body := case new.status
    when 'resolved' then
      case when new.resolved_by = new.user_id then format('%s marked themselves safe. Their SOS on %s is over.', v_name, private.config_value('app_name'))
           else format('%s''s SOS on %s was marked resolved by a friend.', v_name, private.config_value('app_name')) end
    when 'false_alarm' then format('%s''s SOS on %s was a false alarm. They''re OK.', v_name, private.config_value('app_name'))
    else format('%s''s SOS on %s has ended.', v_name, private.config_value('app_name'))
  end;
  for v_link in select contact_id from private.sos_contact_links where sos_id = new.id loop
    perform private.queue_sms(v_link.contact_id, 'sos_resolved', v_body, format('sos_resolved:%s:%s', new.id, v_link.contact_id));
  end loop;
  return null;
end;
$$;

create trigger sos_alerts_text_contacts_ended
  after update of status on public.sos_alerts
  for each row when (old.status = 'active' and new.status <> 'active')
  execute function private.sos_text_contacts_ended();

-- Missed check-in: only if you turned it on. Once per missed check-in (per due time).
create function private.missed_check_in_text_contacts()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_contact record;
begin
  if not coalesce((select text_contacts_on_missed_check_in from public.profiles where id = new.subject_id), false) then
    return null;
  end if;
  for v_contact in
    select id from public.emergency_contacts where user_id = new.subject_id and status = 'confirmed'
  loop
    perform private.queue_sms(
      v_contact.id, 'check_in_missed',
      format('%s missed a check-in on %s during their night out. Their friends were told. You may want to text or call them.',
             private.sender_name(new.subject_id), private.config_value('app_name')),
      format('missed:%s:%s:%s', new.session_id, extract(epoch from new.due_at)::bigint, v_contact.id)
    );
  end loop;
  return null;
end;
$$;

create trigger notifications_missed_text_contacts
  after insert on public.notifications
  for each row when (new.kind = 'check_in_missed')
  execute function private.missed_check_in_text_contacts();

-- ---------------------------------------------------------------------------
-- Tracking link (no sign-in; the token is the key). The M7 web page uses this too.
-- ---------------------------------------------------------------------------

-- What a contact sees from their link. Null for unknown or expired links (nothing about
-- whether the link ever existed). Once the SOS ends: status only, no location.
create function public.tracking_info(p_token text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v record;
begin
  if p_token is null or char_length(p_token) <> 32 then
    return null;
  end if;
  select a.id, a.user_id, a.status, a.latitude, a.longitude, a.accuracy_m, a.location_at,
         a.battery_level, a.created_at, a.resolved_at, l.expires_at
  into v
  from private.sos_contact_links l
  join public.sos_alerts a on a.id = l.sos_id
  where l.token = p_token;
  if not found or v.expires_at < now() then
    return null;
  end if;
  return jsonb_build_object(
    'name', private.sender_name(v.user_id),
    'status', v.status,
    'sentAt', v.created_at,
    'resolvedAt', v.resolved_at,
    'location', case when v.status = 'active' and v.latitude is not null then jsonb_build_object(
      'latitude', v.latitude, 'longitude', v.longitude, 'accuracyM', v.accuracy_m, 'recordedAt', v.location_at) end,
    'batteryLevel', case when v.status = 'active' then v.battery_level end,
    'responses', case when v.status = 'active' then coalesce((
      select jsonb_agg(jsonb_build_object('name', private.sender_name(r.user_id), 'response', r.response, 'at', r.updated_at)
                       order by r.updated_at)
      from public.sos_responses r where r.sos_id = v.id), '[]'::jsonb) else '[]'::jsonb end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Client-callable functions (RPC)
-- ---------------------------------------------------------------------------

-- Adds a contact and texts them for consent. Up to 5 contacts. A number that opted out
-- stays opted out (they'd have to text START).
create function public.add_emergency_contact(p_name text, p_phone text)
returns public.emergency_contacts
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_row public.emergency_contacts;
begin
  if p_phone is null or p_phone !~ '^\+1[2-9][0-9]{2}[2-9][0-9]{6}$' then
    raise exception 'invalid_phone' using errcode = '22023';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 40 then
    raise exception 'invalid_contact_name' using errcode = '22023';
  end if;
  if (select count(*) from public.emergency_contacts where user_id = v_uid) >= 5 then
    raise exception 'too_many_contacts' using errcode = '22023';
  end if;
  if exists (select 1 from public.emergency_contacts where user_id = v_uid and phone = p_phone) then
    raise exception 'contact_exists' using errcode = '22023';
  end if;

  insert into public.emergency_contacts (user_id, name, phone, status, opted_out_at)
  select v_uid, btrim(p_name), p_phone,
         case when o.phone is null then 'pending' else 'opted_out' end,
         o.opted_out_at
  from (select 1) one left join private.sms_opt_outs o on o.phone = p_phone
  returning * into v_row;

  if v_row.status = 'pending' then
    perform private.send_consent(v_row.id);
    select * into v_row from public.emergency_contacts where id = v_row.id;
  end if;
  return v_row;
end;
$$;

create function public.remove_emergency_contact(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  delete from public.emergency_contacts where id = p_id and user_id = v_uid;
end;
$$;

-- Sends the consent text again (pending only, at most every 10 minutes).
create function public.resend_contact_consent(p_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v record;
begin
  select status, consent_sent_at into v from public.emergency_contacts where id = p_id and user_id = v_uid;
  if not found then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if v.status <> 'pending' then
    raise exception 'contact_not_pending' using errcode = '22023';
  end if;
  if v.consent_sent_at > now() - interval '10 minutes' then
    raise exception 'consent_sent_recently' using errcode = '22023';
  end if;
  perform private.send_consent(p_id);
end;
$$;

create function public.set_missed_check_in_texts(p_enabled boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  update public.profiles set text_contacts_on_missed_check_in = coalesce(p_enabled, false) where id = v_uid;
end;
$$;

-- Which mode texts are in ('demo' shows the demo inbox in the app).
create function public.sms_mode()
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce(private.config_value('sms_mode'), 'demo')
$$;

-- Demo only: pretend your contact replied (YES / STOP / START / HELP). Goes through the
-- same handler as a real reply. Refused once real texting is on.
create function public.demo_contact_reply(p_contact_id uuid, p_body text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_phone text;
begin
  if public.sms_mode() <> 'demo' then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select phone into v_phone from public.emergency_contacts where id = p_contact_id and user_id = v_uid;
  if not found then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return private.handle_inbound_sms(v_phone, p_body);
end;
$$;

revoke all on function
  private.config_value(text),
  private.queue_sms(uuid, text, text, text, text, boolean),
  private.sender_name(uuid),
  private.local_time(uuid, timestamptz),
  private.send_consent(uuid),
  private.handle_inbound_sms(text, text),
  private.sos_text_contacts(),
  private.sos_text_contacts_ended(),
  private.missed_check_in_text_contacts()
from public, anon, authenticated;

revoke all on function
  public.add_emergency_contact(text, text),
  public.remove_emergency_contact(uuid),
  public.resend_contact_consent(uuid),
  public.set_missed_check_in_texts(boolean),
  public.sms_mode(),
  public.demo_contact_reply(uuid, text),
  public.tracking_info(text)
from public, anon;

grant execute on function
  public.add_emergency_contact(text, text),
  public.remove_emergency_contact(uuid),
  public.resend_contact_consent(uuid),
  public.set_missed_check_in_texts(boolean),
  public.sms_mode(),
  public.demo_contact_reply(uuid, text)
to authenticated;

-- The tracking link works without signing in.
grant execute on function public.tracking_info(text) to anon, authenticated;
