/**
 * Features that are built but switched off. Turning one back on here only brings back
 * the app side; each says what else is needed.
 */
export const Features = {
  /**
   * Emergency contacts (consent texts, SOS texts, tracking links). Off until real texting
   * (Twilio + A2P 10DLC registration) is set up. To switch back on, also reverse
   * supabase/migrations/20261126020000_hide_emergency_contacts.sql (enable the three
   * triggers, grant execute again) in a new migration.
   */
  emergencyContacts: false,
} as const;
