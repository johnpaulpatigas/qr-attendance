import {
  getSupabaseClient,
  saveOfflineAuthCredentials,
  updateOfflineAuthProfile,
} from '@qr-attendance/supabase';
import type { UserProfile } from '@qr-attendance/types';
import { passwordChangeSchema, profileUpdateSchema } from '@qr-attendance/validation';

export interface SettingsActionResult {
  error: string | null;
}

// Must match the storage prefix used by the teacher AuthProvider.
const OFFLINE_AUTH_PREFIX = 'teacher';

function firstValidationError(result: { error: { issues: Array<{ message: string }> } }): string {
  return result.error.issues[0]?.message ?? 'Invalid input';
}

/** Updates only the signed-in teacher's own display name (enforced by RLS). */
export async function updateTeacherProfile(
  profile: UserProfile,
  fullName: string
): Promise<SettingsActionResult> {
  const parsed = profileUpdateSchema.safeParse({ full_name: fullName });
  if (!parsed.success) return { error: firstValidationError(parsed) };

  const updatedAt = new Date().toISOString();
  const client = getSupabaseClient();
  const { error } = await client
    .from('profiles')
    .update({ full_name: parsed.data.full_name, updated_at: updatedAt })
    .eq('id', profile.id);
  if (error) return { error: error.message };

  updateOfflineAuthProfile(OFFLINE_AUTH_PREFIX, {
    ...profile,
    full_name: parsed.data.full_name,
    updated_at: updatedAt,
  });
  return { error: null };
}

/**
 * Re-verifies the current password before applying a new one. Without this,
 * temporary access to an unlocked device would be enough to take over the
 * account. The new password is never stored outside Supabase Auth, except for
 * the salted hash needed for offline sign-in on this device.
 */
export async function changeTeacherPassword(
  profile: UserProfile,
  email: string,
  currentPassword: string,
  newPassword: string,
  confirmPassword: string
): Promise<SettingsActionResult> {
  const parsed = passwordChangeSchema.safeParse({
    currentPassword,
    newPassword,
    confirmPassword,
  });
  if (!parsed.success) return { error: firstValidationError(parsed) };

  const client = getSupabaseClient();
  const { error: verifyError } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password: parsed.data.currentPassword,
  });
  if (verifyError) return { error: 'Current password is incorrect.' };

  const { error } = await client.auth.updateUser({ password: parsed.data.newPassword });
  if (error) return { error: error.message };

  await saveOfflineAuthCredentials(
    OFFLINE_AUTH_PREFIX,
    email,
    parsed.data.newPassword,
    profile,
    profile.id
  );
  return { error: null };
}
