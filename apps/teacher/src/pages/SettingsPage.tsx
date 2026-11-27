import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UserRound, KeyRound, ShieldCheck, LogOut, Wifi, WifiOff, Save, Info } from 'lucide-react';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  Input,
  Badge,
} from '@qr-attendance/ui';
import { useAuth } from '../features/auth';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { changeTeacherPassword, updateTeacherProfile } from '../features/settings/settingsService';

export const SettingsPage: React.FC = () => {
  const { user, profile, isOfflineAuth, signOut, updateProfile } = useAuth();
  const { isOnline, queuedCount } = useNetworkStatus();
  const navigate = useNavigate();

  const email = user?.email || profile?.email || '';

  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);

  useEffect(() => {
    if (profile?.full_name) setFullName(profile.full_name);
  }, [profile?.full_name]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSavingProfile(true);
    setProfileError(null);
    setProfileSaved(false);

    const { error } = await updateTeacherProfile(profile, fullName);
    if (error) {
      setProfileError(error);
    } else {
      const trimmed = fullName.trim();
      updateProfile({ ...profile, full_name: trimmed });
      setFullName(trimmed);
      setProfileSaved(true);
    }
    setSavingProfile(false);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setChangingPassword(true);
    setPasswordError(null);
    setPasswordSaved(false);

    const { error } = await changeTeacherPassword(
      profile,
      email,
      currentPassword,
      newPassword,
      confirmPassword
    );
    if (error) {
      setPasswordError(error);
    } else {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSaved(true);
    }
    setChangingPassword(false);
  };

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  const passwordDisabled = !isOnline || isOfflineAuth || !email;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Settings</h2>
        <p className="text-sm text-slate-500">
          Manage your account details, password, and local session settings.
        </p>
      </div>

      {/* Profile */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserRound className="h-5 w-5 text-blue-600" />
            Profile
          </CardTitle>
          <CardDescription>
            Your name is shown to colleagues and on attendance audit records.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <Input
              label="Full Name"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                setProfileSaved(false);
              }}
              disabled={!isOnline || savingProfile}
              error={profileError || undefined}
              helperText={!isOnline ? 'Profile changes require an internet connection.' : undefined}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-sm font-medium text-slate-700">Email Address</p>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-600">
                  {email || 'Not available'}
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  Managed by your school administrator.
                </p>
              </div>
              <div>
                <p className="mb-1.5 text-sm font-medium text-slate-700">Role</p>
                <Badge variant={profile?.role === 'admin' ? 'warning' : 'info'}>
                  {profile?.role === 'admin' ? 'Administrator' : 'Teacher'}
                </Badge>
              </div>
            </div>
            {profileSaved && (
              <p className="text-sm font-medium text-emerald-600">Profile updated.</p>
            )}
            <div className="flex justify-end">
              <Button
                type="submit"
                size="sm"
                leftIcon={<Save className="h-4 w-4" />}
                isLoading={savingProfile}
                disabled={!isOnline || !profile || fullName.trim() === profile?.full_name}
              >
                Save Changes
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Password */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-blue-600" />
            Password
          </CardTitle>
          <CardDescription>
            Your current password is verified before a new one is applied.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {passwordDisabled && (
            <div className="mb-4 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              <Info className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {isOfflineAuth
                  ? 'Password changes are unavailable in an offline session.'
                  : !isOnline
                    ? 'Password changes require an internet connection.'
                    : 'No account email is available. Please contact your administrator.'}
              </span>
            </div>
          )}
          <form onSubmit={handleChangePassword} className="space-y-4">
            <Input
              label="Current Password"
              type="password"
              autoComplete="current-password"
              placeholder="••••••••"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              disabled={passwordDisabled || changingPassword}
              required
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="New Password"
                type="password"
                autoComplete="new-password"
                placeholder="At least 8 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={passwordDisabled || changingPassword}
                required
              />
              <Input
                label="Confirm New Password"
                type="password"
                autoComplete="new-password"
                placeholder="Re-enter new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={passwordDisabled || changingPassword}
                error={passwordError || undefined}
                required
              />
            </div>
            {passwordSaved && (
              <p className="text-sm font-medium text-emerald-600">Password updated successfully.</p>
            )}
            <div className="flex justify-end">
              <Button
                type="submit"
                size="sm"
                variant="outline"
                isLoading={changingPassword}
                disabled={passwordDisabled}
              >
                Change Password
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Session */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-blue-600" />
            Session & Attendance Rules
          </CardTitle>
          <CardDescription>
            Information about this device and how attendance is recorded.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-xs font-medium text-slate-500">Connection</p>
              <p
                className={`mt-1 flex items-center gap-1.5 text-sm font-semibold ${
                  isOnline ? 'text-emerald-600' : 'text-rose-600'
                }`}
              >
                {isOnline ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
                {isOnline ? 'Online' : 'Offline'}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 p-3">
              <p className="text-xs font-medium text-slate-500">Queued Offline Scans</p>
              <p className="mt-1 text-sm font-semibold text-slate-900">{queuedCount}</p>
            </div>
          </div>
          <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800">
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Present/late status is decided by the server using the 07:45 AM (Asia/Manila) cutoff,
              not by this device. Manual corrections are always recorded in the attendance audit
              trail.
            </span>
          </div>
          <div className="flex justify-end border-t border-slate-100 pt-4">
            <Button
              variant="ghost"
              size="sm"
              className="text-slate-600 hover:bg-rose-50 hover:text-rose-600"
              leftIcon={<LogOut className="h-4 w-4" />}
              onClick={handleSignOut}
            >
              Sign Out
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
