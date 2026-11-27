import { getSupabaseClient, withNetworkTimeout } from '@qr-attendance/supabase';

interface RetryNotificationResponse {
  success: boolean;
  message?: string;
  sent_count?: number;
  failed_count?: number;
  skipped?: boolean;
  reason?: string;
}

export interface RetryNotificationResult {
  success: boolean;
  message: string;
}

/**
 * Asks the authorized retry function to resend a failed delivery. The browser
 * never sees the notification secret and cannot choose the message content.
 */
export async function retryFailedNotification(logId: string): Promise<RetryNotificationResult> {
  const client = getSupabaseClient();
  try {
    const { data, error } = await withNetworkTimeout(
      client.functions.invoke<RetryNotificationResponse>('retry-notification', {
        body: { log_id: logId },
      }),
      7000
    );

    if (error) {
      return { success: false, message: error.message || 'Could not retry this notification.' };
    }
    if (!data?.success) {
      return {
        success: false,
        message: data?.message || 'Could not retry this notification.',
      };
    }
    if (data.skipped) {
      return { success: true, message: 'This alert was already delivered.' };
    }

    const sent = data.sent_count || 0;
    const failed = data.failed_count || 0;
    return {
      success: true,
      message:
        failed > 0
          ? `Delivered to ${sent} device(s); ${failed} still unavailable.`
          : `Delivered to ${sent} device(s).`,
    };
  } catch {
    return { success: false, message: 'Retry timed out. Check your connection and try again.' };
  }
}
