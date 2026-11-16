-- M4 step 3: push delivery of the check-in outbox (decided 2026-11-16, see docs/decisions.md).
--
-- * Phones register an Expo push token (public.push_tokens). For the test demo this works
--   in Expo Go on iPhone with no paid Apple account: Expo's push service delivers through
--   Expo Go's own Apple credentials. A real build later uses the same tokens API and the
--   same sender; only the Apple key (uploaded to Expo) changes.
-- * The server sends, never the phone: pg_cron runs private.send_pushes() every minute.
--   It POSTs to Expo's push service with pg_net (asynchronous), and on the next run reads
--   the answer: "ok" marks the alert delivered, DeviceNotRegistered deletes the dead token,
--   anything else is retried (3 tries, alerts older than 30 minutes are dropped).
-- * Phones that already schedule their own local reminders (local_reminders = true) don't
--   also get pushed reminders about themselves, so nobody gets each reminder twice.
--   Alerts to the rest of the night (missed / OK) are always pushed.
-- * Lock-screen text never includes locations, and tokens are never logged.

create extension if not exists pg_net;

-- ---------------------------------------------------------------------------
-- Tokens
-- ---------------------------------------------------------------------------

create table public.push_tokens (
  token            text primary key
                     check (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{1,200}\]$'),
  user_id          uuid not null references auth.users (id) on delete cascade,
  -- This phone schedules its own check-in reminders, so don't push those to it.
  local_reminders  boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index push_tokens_user on public.push_tokens (user_id);

alter table public.push_tokens enable row level security;
revoke all on public.push_tokens from anon, authenticated;
grant select on public.push_tokens to authenticated;

create policy "See your own devices"
  on public.push_tokens for select to authenticated
  using (user_id = auth.uid());

-- Registers this phone for your alerts. If the phone was signed in as someone else, it
-- moves to you. Keeps your 5 most recent phones.
create function public.register_push_token(p_token text, p_local_reminders boolean default false)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if p_token is null or p_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{1,200}\]$' then
    raise exception 'invalid_push_token' using errcode = '22023';
  end if;
  insert into public.push_tokens (token, user_id, local_reminders)
  values (p_token, v_uid, coalesce(p_local_reminders, false))
  on conflict (token) do update
    set user_id = excluded.user_id,
        local_reminders = excluded.local_reminders,
        updated_at = now();
  delete from public.push_tokens
  where user_id = v_uid
    and token not in (
      select token from public.push_tokens where user_id = v_uid
      order by updated_at desc, created_at desc limit 5
    );
end;
$$;

-- Stops alerts to this phone (sign-out). Only your own tokens.
create function public.unregister_push_token(p_token text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  delete from public.push_tokens where token = p_token and user_id = v_uid;
end;
$$;

revoke all on function
  public.register_push_token(text, boolean),
  public.unregister_push_token(text)
from public, anon;

grant execute on function
  public.register_push_token(text, boolean),
  public.unregister_push_token(text)
to authenticated;

-- ---------------------------------------------------------------------------
-- Delivery state on the outbox
-- ---------------------------------------------------------------------------

alter table public.notifications
  add column push_attempts    smallint not null default 0,
  add column push_request_id  bigint,        -- pg_net request in flight
  add column push_tokens      text[],        -- tokens of that request, in message order
  add column push_sent_at     timestamptz,
  add column push_last_error  text;          -- short code only (e.g. http_500), never content

create index notifications_push_in_flight on public.notifications (push_request_id)
  where push_request_id is not null;

-- The push for one alert, without the recipient token ("to"). Null if the night is gone.
create function private.push_message(p_notification_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v record;
  v_title text;
  v_body text;
  v_left integer;
begin
  select n.kind, n.due_at, n.session_id, n.subject_id, p.title as night,
         coalesce(pr.display_name, 'Someone') as name
  into v
  from public.notifications n
  join public.sessions s on s.id = n.session_id
  join public.plans p on p.id = s.plan_id
  left join public.profiles pr on pr.id = n.subject_id
  where n.id = p_notification_id;
  if not found then
    return null;
  end if;

  case v.kind
    when 'check_in_reminder' then
      v_title := 'Time to check in';
      v_body := format('Tap to let %s know you’re OK.', v.night);
    when 'check_in_urgent' then
      v_title := 'You missed a check-in';
      v_left := ceil(extract(epoch from (v.due_at + interval '10 minutes' - now())) / 60);
      v_body := case
        when v_left > 0 then format('Your night will be told in %s min unless you check in.', v_left)
        else 'Your night has been told. Check in to let them know you’re OK.'
      end;
    when 'check_in_missed' then
      v_title := format('%s missed a check-in', v.name);
      v_body := format('Open %s to check on them.', v.night);
    when 'check_in_ok' then
      v_title := format('%s is OK', v.name);
      v_body := format('They checked in for %s.', v.night);
  end case;

  return jsonb_build_object(
    'title', v_title,
    'body', v_body,
    'data', jsonb_build_object('sessionId', v.session_id, 'kind', v.kind),
    'sound', 'default',
    'priority', 'high',
    'ttl', 3600,
    -- Breaks through Focus where the user allows it (a real build needs the entitlement;
    -- elsewhere iOS treats it as a normal alert).
    'interruptionLevel', case when v.kind in ('check_in_urgent', 'check_in_missed')
                              then 'time-sensitive' else 'active' end,
    -- A newer alert replaces the older one on the lock screen:
    -- your louder reminder replaces the first; "is OK" replaces "missed a check-in".
    'collapseId', case when v.kind in ('check_in_reminder', 'check_in_urgent')
                       then format('checkin:%s:self', v.session_id)
                       else format('checkin:%s:%s', v.session_id, v.subject_id) end
  );
end;
$$;

-- Applies Expo's answer for one alert. p_status is the HTTP status (null if the request
-- failed), p_content the response body, p_error pg_net's error (timeout etc.).
create function private.apply_push_result(p_notification_id uuid, p_status integer, p_content text, p_error text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_tokens text[];
  v_delivered timestamptz;
  v_body jsonb;
  v_tickets jsonb;
  v_ticket jsonb;
  v_ok boolean := false;
  v_err text;
  i integer;
begin
  select push_tokens, delivered_at into v_tokens, v_delivered
  from public.notifications where id = p_notification_id for update;
  if not found or v_delivered is not null then
    return;
  end if;

  if p_status = 200 then
    begin
      v_body := p_content::jsonb;
    exception when others then
      v_body := null;
    end;
    v_tickets := v_body -> 'data';
    if jsonb_typeof(v_tickets) = 'object' then
      v_tickets := jsonb_build_array(v_tickets);
    end if;
    if jsonb_typeof(v_tickets) = 'array' then
      for i in 0 .. jsonb_array_length(v_tickets) - 1 loop
        v_ticket := v_tickets -> i;
        if v_ticket ->> 'status' = 'ok' then
          v_ok := true;
        else
          v_err := coalesce(v_ticket -> 'details' ->> 'error', 'ticket_error');
          if v_err = 'DeviceNotRegistered' and i < coalesce(array_length(v_tokens, 1), 0) then
            delete from public.push_tokens where token = v_tokens[i + 1];
          end if;
        end if;
      end loop;
    else
      v_err := 'bad_response';
    end if;
  else
    v_err := coalesce('http_' || p_status, left(p_error, 80), 'no_response');
  end if;

  if v_ok then
    update public.notifications
    set delivered_at = now(), push_request_id = null, push_last_error = null
    where id = p_notification_id;
  else
    update public.notifications
    set push_request_id = null, push_last_error = left(coalesce(v_err, 'error'), 80)
    where id = p_notification_id;
  end if;
end;
$$;

-- Reads finished requests; requests with no answer after 5 minutes are retried.
create function private.collect_push_results()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v record;
begin
  for v in
    select n.id, r.status_code, r.content,
           case when r.timed_out then 'timeout' else r.error_msg end as error
    from public.notifications n
    join net._http_response r on r.id = n.push_request_id
    where n.delivered_at is null and n.push_request_id is not null
  loop
    perform private.apply_push_result(v.id, v.status_code, v.content, v.error);
  end loop;

  update public.notifications n
  set push_request_id = null, push_last_error = 'no_response'
  where n.delivered_at is null and n.push_request_id is not null
    and n.push_sent_at < now() - interval '5 minutes'
    and not exists (select 1 from net._http_response r where r.id = n.push_request_id);
end;
$$;

-- Sends what's waiting. Safe to run any time: an alert is in flight at most once, and a
-- delivered alert is never sent again. Returns how many requests were sent.
create function private.send_pushes()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_n record;
  v_tokens text[];
  v_message jsonb;
  v_messages jsonb;
  v_request bigint;
  v_count integer := 0;
begin
  perform private.collect_push_results();

  for v_n in
    select n.id, n.recipient_id, n.kind
    from public.notifications n
    where n.delivered_at is null
      and n.push_request_id is null
      and n.push_attempts < 3
      and n.created_at > now() - interval '30 minutes'
    order by n.created_at
    limit 100
    for update skip locked
  loop
    select array_agg(t.token order by t.token) into v_tokens
    from public.push_tokens t
    where t.user_id = v_n.recipient_id
      and not (t.local_reminders and v_n.kind in ('check_in_reminder', 'check_in_urgent'));
    continue when v_tokens is null;

    v_message := private.push_message(v_n.id);
    continue when v_message is null;

    select jsonb_agg(v_message || jsonb_build_object('to', u.token) order by u.ord)
    into v_messages
    from unnest(v_tokens) with ordinality as u(token, ord);

    v_request := net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      body := v_messages,
      headers := '{"Content-Type": "application/json", "Accept": "application/json"}'::jsonb,
      timeout_milliseconds := 10000
    );

    update public.notifications
    set push_request_id = v_request,
        push_tokens = v_tokens,
        push_sent_at = now(),
        push_attempts = push_attempts + 1
    where id = v_n.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function
  private.push_message(uuid),
  private.apply_push_result(uuid, integer, text, text),
  private.collect_push_results(),
  private.send_pushes()
from public, anon, authenticated;

-- Its own job, so a delivery problem can never hold up the check-in ladder.
select cron.schedule('send-pushes', '* * * * *', $$select private.send_pushes()$$);
