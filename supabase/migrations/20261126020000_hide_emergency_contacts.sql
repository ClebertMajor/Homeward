-- Emergency contacts are switched off (hidden) until real texting (Twilio + A2P 10DLC) is
-- set up. Nothing is deleted: tables, contacts and their consent status stay as they are,
-- so switching the feature back on is the reverse of this file.
--
-- What stops:
-- * No texts to contacts when an SOS starts or ends, or after a missed check-in
--   (the three triggers are disabled, not dropped).
-- * The app can no longer add contacts, resend consent texts, or play demo replies
--   (execute revoked from signed-in users).
--
-- What still works:
-- * SOS to everyone in the night (push) is unchanged; it never depended on contacts.
-- * Inbound STOP/START handling (private.handle_inbound_sms) stays on, so opt-outs are
--   always honored.
-- * Removing a contact and deleting your account still work.
--
-- To switch back on: `enable trigger` the three triggers and grant execute again.

alter table public.sos_alerts disable trigger sos_alerts_text_contacts;
alter table public.sos_alerts disable trigger sos_alerts_text_contacts_ended;
alter table public.notifications disable trigger notifications_missed_text_contacts;

revoke execute on function
  public.add_emergency_contact(text, text),
  public.resend_contact_consent(uuid),
  public.demo_contact_reply(uuid, text)
from authenticated;
