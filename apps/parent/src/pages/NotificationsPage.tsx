import React, { useState, useEffect } from 'react';
import {
  Bell,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ShieldCheck,
  BellOff,
  RefreshCw,
} from 'lucide-react';
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  Badge,
  LoadingState,
  Button,
  EmptyState,
} from '@qr-attendance/ui';
import { useAuth } from '../features/auth';
import {
  fetchStudentNotificationLogs,
  getCachedNotificationsSync,
} from '../features/attendance/parentAttendanceService';
import { requestPushPermissionAndRegister } from '../features/notifications/fcmService';
import { retryFailedNotification } from '../features/notifications/notificationRetryService';
import { LinkStudentModal } from '../components/layout/LinkStudentModal';
import type { NotificationLog } from '@qr-attendance/types';

export const NotificationsPage: React.FC = () => {
  const { user, activeChild } = useAuth();
  const cachedLogs = activeChild ? getCachedNotificationsSync(activeChild.student_id) : null;
  const [logs, setLogs] = useState<NotificationLog[]>(cachedLogs || []);
  const [loading, setLoading] = useState(
    Boolean(activeChild && (!cachedLogs || cachedLogs.length === 0))
  );
  const [pushStatusMessage, setPushStatusMessage] = useState<string | null>(null);
  const [retryingLogId, setRetryingLogId] = useState<string | null>(null);
  const [retryMessage, setRetryMessage] = useState<string | null>(null);
  const [retryStatus, setRetryStatus] = useState<'success' | 'error' | null>(null);
  const [isLinkModalOpen, setIsLinkModalOpen] = useState(false);

  useEffect(() => {
    setRetryMessage(null);
    setRetryStatus(null);
    if (!activeChild) {
      setLoading(false);
      return;
    }
    const currentCached = getCachedNotificationsSync(activeChild.student_id);
    if (currentCached && currentCached.length > 0) {
      setLogs(currentCached);
    } else {
      setLoading(true);
    }
    fetchStudentNotificationLogs(activeChild.student_id).then((res) => {
      setLogs(res);
      setLoading(false);
    });
  }, [activeChild]);

  const requestNotificationPermission = async () => {
    if (!user) return;
    const token = await requestPushPermissionAndRegister(user.id, activeChild?.student_id);
    if (token) {
      setPushStatusMessage('Push notifications enabled for this device.');
    } else {
      setPushStatusMessage('Push notifications are not supported or were denied.');
    }
  };

  const handleRetry = async (logId: string) => {
    setRetryingLogId(logId);
    setRetryMessage(null);
    setRetryStatus(null);
    const result = await retryFailedNotification(logId);
    setRetryingLogId(null);
    setRetryMessage(result.message);
    setRetryStatus(result.success ? 'success' : 'error');
    if (result.success && activeChild) {
      setLogs(await fetchStudentNotificationLogs(activeChild.student_id));
    }
  };

  const deliveredCount = logs.filter((log) => log.status === 'sent').length;
  const failedCount = logs.filter((log) => log.status === 'failed').length;

  if (!activeChild) {
    return (
      <div className="mx-auto max-w-4xl py-8">
        <EmptyState
          icon={<BellOff className="h-6 w-6" />}
          title="No Student Linked for Notifications"
          description="Link your child's 12-digit Learner Reference Number (LRN) to receive real-time push alerts and view delivery logs when they scan at school."
          action={{
            label: 'Link Student by LRN',
            onClick: () => setIsLinkModalOpen(true),
          }}
        />
        <LinkStudentModal isOpen={isLinkModalOpen} onClose={() => setIsLinkModalOpen(false)} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Attendance Notifications</h2>
          <p className="text-sm text-slate-500">
            Real-time push alert delivery history for{' '}
            <strong className="text-slate-800">
              {activeChild.first_name} {activeChild.last_name}
            </strong>
            .
          </p>
        </div>
        <div>
          <Button
            size="sm"
            variant="primary"
            leftIcon={<Bell className="h-4 w-4" />}
            onClick={requestNotificationPermission}
          >
            Enable Device Push Alerts
          </Button>
          {pushStatusMessage && (
            <p className="mt-1 text-right text-xs text-slate-500">{pushStatusMessage}</p>
          )}
        </div>
      </div>

      {/* Push Status Banner */}
      <Card className="border-blue-100 bg-blue-50/50">
        <CardContent className="flex items-center justify-between p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-blue-900">Instant Parent Alerts Active</h4>
              <p className="text-xs text-blue-700">
                You receive instant FCM notifications whenever your student's QR code is scanned in
                class.
              </p>
            </div>
          </div>
          <Badge variant="info" size="sm">
            Active
          </Badge>
        </CardContent>
      </Card>

      {failedCount > 0 && (
        <Card className="border-amber-200 bg-amber-50/50">
          <CardContent className="flex items-start gap-3 p-4">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
            <div>
              <h4 className="text-sm font-bold text-amber-900">
                {failedCount} alert{failedCount === 1 ? '' : 's'} not delivered
              </h4>
              <p className="text-xs text-amber-800">
                Use Retry on the failed item below. Attendance records are never affected by a
                delivery failure.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {retryMessage && (
        <p
          className={`rounded-lg border px-3 py-2 text-sm ${
            retryStatus === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
          role="status"
        >
          {retryMessage}
        </p>
      )}

      {/* Notification Logs List */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Push Alert History</CardTitle>
          <Badge variant="outline" size="sm">
            {deliveredCount} Delivered
          </Badge>
        </CardHeader>
        <CardContent className="p-0">
          {loading ? (
            <LoadingState message="Loading notification logs..." />
          ) : logs.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              No notifications logged yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {logs.map((log) => {
                const isPresent = log.notification_type === 'attendance_present';
                const isLate = log.notification_type === 'attendance_late';
                return (
                  <div
                    key={log.id}
                    className="flex items-start justify-between p-4 transition-colors hover:bg-slate-50/50"
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`mt-0.5 flex h-8 w-8 items-center justify-center rounded-xl text-white ${
                          isPresent ? 'bg-emerald-600' : isLate ? 'bg-amber-600' : 'bg-rose-600'
                        }`}
                      >
                        {isPresent ? (
                          <CheckCircle2 className="h-4 w-4" />
                        ) : isLate ? (
                          <Clock className="h-4 w-4" />
                        ) : (
                          <AlertTriangle className="h-4 w-4" />
                        )}
                      </div>
                      <div className="space-y-0.5">
                        <p className="text-sm font-semibold text-slate-900">
                          {isPresent
                            ? `${activeChild.first_name} marked PRESENT`
                            : isLate
                              ? `${activeChild.first_name} marked LATE`
                              : `${activeChild.first_name} attendance notice`}
                        </p>
                        <p className="text-xs text-slate-500">
                          {log.status === 'sent'
                            ? 'Delivered via Firebase Cloud Messaging push service'
                            : 'Firebase Cloud Messaging delivery did not complete'}
                        </p>
                        <p className="font-mono text-[11px] text-slate-400">
                          {new Date(log.created_at).toLocaleString([], {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                          })}
                        </p>
                        {log.status === 'failed' && (
                          <div className="pt-1">
                            {log.error_message && (
                              <p className="text-[11px] text-rose-700">{log.error_message}</p>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                              isLoading={retryingLogId === log.id}
                              onClick={() => void handleRetry(log.id)}
                              className="mt-1"
                            >
                              Retry delivery
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>
                    <Badge
                      variant={
                        log.status === 'sent'
                          ? 'success'
                          : log.status === 'failed'
                            ? 'danger'
                            : 'warning'
                      }
                      size="sm"
                    >
                      {log.status === 'sent' ? 'Delivered' : log.status}
                    </Badge>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
