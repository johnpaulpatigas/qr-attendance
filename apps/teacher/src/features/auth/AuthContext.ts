import { createContext } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import type { UserProfile } from '@qr-attendance/types';

export interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  session: Session | null;
  isOfflineAuth: boolean;
  isLoading: boolean;
  signInWithEmail: (email: string, pass: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ error: Error | null }>;
  /** Updates the in-memory and cached profile after a successful profile edit. */
  updateProfile: (profile: UserProfile) => void;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);
