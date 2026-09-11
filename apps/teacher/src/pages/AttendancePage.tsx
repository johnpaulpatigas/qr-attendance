import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  QrCode,
  Play,
  Users,
  CheckCircle2,
  Clock,
  HelpCircle,
  UserCheck,
  Edit3,
  Wifi,
  WifiOff,
  RefreshCw,
  CloudOff,
  AlertCircle,
  LogIn,
  LogOut,
} from 'lucide-react';
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  Button,
  Select,
  Badge,
  Modal,
} from '@qr-attendance/ui';
import type {
  ClassSectionWithDetails,
  AttendanceRecordWithStudent,
  StudentWithSection,
} from '@qr-attendance/types';
import { QrScanner } from '../features/attendance/QrScanner';
import {
  fetchClassSections,
  getCachedSectionsSync,
  fetchClassDayRecords,
  fetchClassDaySummary,
  type DayAttendanceSummary,
} from '../features/attendance/attendanceSessionService';
import { submitAttendanceScan } from '../features/attendance/attendanceRecorderService';
import {
  syncOfflineQueue,
  cacheClassRoster,
  findCachedStudent,
} from '../features/attendance/offlineQueueService';
import { useNetworkStatus } from '../hooks/useNetworkStatus';
import { useAppBackButton } from '../hooks/useAppBackButton';
import { fetchStudents } from '../features/students/studentService';
import { formatGradeSection, parseQrPayload, getUtc8DateString } from '@qr-attendance/validation';
import { ManualAttendanceModal } from '../features/attendance/ManualAttendanceModal';
import { useAuth } from '../features/auth';
import { getSupabaseClient } from '@qr-attendance/supabase';

function playScanTone(type: 'success' | 'duplicate' | 'error') {
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === 'success') {
      osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.1); // A5
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.35);
    } else if (type === 'duplicate') {
      osc.frequency.setValueAtTime(440, ctx.currentTime); // A4
      osc.frequency.setValueAtTime(440, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.3);
    } else {
      osc.frequency.setValueAtTime(220, ctx.currentTime); // A3
      gain.gain.setValueAtTime(0.2, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.4);
    }
  } catch {
    // Ignore audio context autoplay limitations
  }
}

interface ScanPromptData {
  student: {
    id: string;
    lrn: string;
    first_name: string;
    last_name: string;
    middle_name?: string | null;
    suffix?: string | null;
  };
  decodedPayload: string;
  existingTimeIn: AttendanceRecordWithStudent | null;
  existingTimeOut: AttendanceRecordWithStudent | null;
}

export const AttendancePage: React.FC = () => {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const urlSection =
    searchParams.get('section') ||
    searchParams.get('class_id') ||
    searchParams.get('classId') ||
    '';
  const urlDate = searchParams.get('date');
  const autoScan = searchParams.get('scan') === 'true' || searchParams.get('start') === 'true';

  const initialSections = getCachedSectionsSync();
  const { isOnline, queuedCount } = useNetworkStatus();
  const [isSyncing, setIsSyncing] = useState(false);
  const [sections, setSections] = useState<ClassSectionWithDetails[]>(initialSections);
  const [selectedClassId, setSelectedClassId] = useState(
    urlSection || (initialSections.length > 0 ? initialSections[0].id : '')
  );
  const [attendanceDate, setAttendanceDate] = useState(urlDate || getUtc8DateString());

  const [summary, setSummary] = useState<DayAttendanceSummary>({
    total_students: 0,
    time_in_count: 0,
    late_count: 0,
    time_out_count: 0,
    unrecorded_count: 0,
  });

  const [recentRecords, setRecentRecords] = useState<AttendanceRecordWithStudent[]>([]);
  const [isScanning, setIsScanning] = useState(autoScan);
  const [studentsInClass, setStudentsInClass] = useState<StudentWithSection[]>([]);
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);

  // Scan Action Prompt Modal State
  const [scanPrompt, setScanPrompt] = useState<ScanPromptData | null>(null);
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);

  // Android back button: stop camera scanner or close modal first
  useAppBackButton({
    onCustomBack: () => {
      if (scanPrompt) {
        setScanPrompt(null);
        return true;
      }
      if (isScanning) {
        setIsScanning(false);
        return true;
      }
      if (isManualModalOpen) {
        setIsManualModalOpen(false);
        return true;
      }
      return false;
    },
  });

  // Scan feedback banner state
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'duplicate' | 'error' | 'offline';
    title: string;
    message: string;
    studentName?: string;
  } | null>(null);

  // Load class sections
  useEffect(() => {
    fetchClassSections().then((secs) => {
      setSections(secs);
      const querySection =
        searchParams.get('section') ||
        searchParams.get('class_id') ||
        searchParams.get('classId');

      if (secs.length > 0) {
        if (querySection && secs.some((s) => s.id === querySection)) {
          setSelectedClassId(querySection);
        } else {
          setSelectedClassId((prev) => (secs.some((s) => s.id === prev) ? prev : secs[0].id));
        }
      } else {
        setSelectedClassId('');
      }
    });
  }, [searchParams]);

  // Sync state when URL params change
  useEffect(() => {
    const querySection =
      searchParams.get('section') ||
      searchParams.get('class_id') ||
      searchParams.get('classId');
    const queryDate = searchParams.get('date');

    if (querySection && sections.some((s) => s.id === querySection)) {
      setSelectedClassId(querySection);
    }
    if (queryDate) {
      setAttendanceDate(queryDate);
    }
  }, [searchParams, sections]);

  const handleClassChange = (newClassId: string) => {
    setSelectedClassId(newClassId);
    const activeSec = sections.find((s) => s.id === newClassId);

    const nextParams = new URLSearchParams(searchParams);
    if (newClassId) {
      nextParams.set('section', newClassId);
      if (activeSec?.grade_level) {
        nextParams.set('grade', String(activeSec.grade_level));
      }
    } else {
      nextParams.delete('section');
      nextParams.delete('grade');
    }
    nextParams.delete('subject');
    nextParams.delete('session');
    nextParams.delete('session_type');
    setSearchParams(nextParams, { replace: true });
  };

  const handleDateChange = (newDate: string) => {
    setAttendanceDate(newDate);
    const nextParams = new URLSearchParams(searchParams);
    if (newDate) {
      nextParams.set('date', newDate);
    } else {
      nextParams.delete('date');
    }
    setSearchParams(nextParams, { replace: true });
  };

  // Initialize day records and load students when section/date changes
  const initSession = useCallback(async () => {
    if (!selectedClassId || !user?.id) {
      setRecentRecords([]);
      setStudentsInClass([]);
      setSummary({
        total_students: 0,
        time_in_count: 0,
        late_count: 0,
        time_out_count: 0,
        unrecorded_count: 0,
      });
      return;
    }

    const [recs, stds] = await Promise.all([
      fetchClassDayRecords(selectedClassId, attendanceDate),
      fetchStudents({ sectionId: selectedClassId }),
    ]);

    const summ = await fetchClassDaySummary(selectedClassId, attendanceDate, recs);

    setSummary(summ);
    setRecentRecords(recs);
    setStudentsInClass(stds);

    // Cache students roster locally for offline recognition
    if (stds && stds.length > 0) {
      cacheClassRoster(
        selectedClassId,
        stds.map((s) => ({
          id: s.id,
          lrn: s.lrn,
          first_name: s.first_name,
          last_name: s.last_name,
          middle_name: s.middle_name,
          suffix: s.suffix,
          qr_identifier: s.qr_identifier,
          section_id: s.section_id,
        }))
      );
    }
  }, [selectedClassId, attendanceDate, user]);

  useEffect(() => {
    initSession();
  }, [initSession]);

  const handleManualSync = useCallback(async () => {
    if (isSyncing || queuedCount === 0) return;
    setIsSyncing(true);
    try {
      const syncResult = await syncOfflineQueue();
      if (syncResult.synced > 0 || syncResult.duplicates > 0) {
        await initSession();
        setFeedback({
          type: 'success',
          title: '✓ Offline Scans Synchronized',
          message: `Synced ${syncResult.synced} scan(s) successfully (${syncResult.duplicates} already up to date).`,
        });
      }
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        title: 'Sync Incomplete',
        message:
          err instanceof Error
            ? err.message
            : 'Failed to sync all queued scans. Will retry automatically.',
      });
    } finally {
      setIsSyncing(false);
    }
  }, [isSyncing, queuedCount, initSession]);

  // Automatically flush offline queue when device reconnects
  useEffect(() => {
    if (isOnline && queuedCount > 0 && !isSyncing) {
      handleManualSync();
    }
  }, [isOnline, queuedCount, isSyncing, handleManualSync]);

  // Handle incoming QR scan: Look up student and display Time In / Time Out prompt
  const handleScan = async (decodedPayload: string) => {
    if (!selectedClassId) return;

    const parsedQr = parseQrPayload(decodedPayload);
    const identifier =
      parsedQr.success && parsedQr.identifier
        ? parsedQr.identifier
        : decodedPayload.replace(/^ATTENDANCE:/i, '').trim();

    if (!identifier) {
      playScanTone('error');
      setFeedback({
        type: 'error',
        title: 'Invalid QR Code',
        message: 'Empty or malformed student QR code format.',
      });
      return;
    }

    // 1. Locate student in class roster or local cache
    let matchedStudent: {
      id: string;
      lrn: string;
      first_name: string;
      last_name: string;
      middle_name?: string | null;
      suffix?: string | null;
    } | null =
      studentsInClass.find(
        (s) =>
          s.qr_identifier === identifier ||
          s.id === identifier ||
          s.lrn === identifier
      ) || null;

    if (!matchedStudent) {
      const cached = findCachedStudent(selectedClassId, decodedPayload);
      if (cached) {
        matchedStudent = {
          id: cached.id,
          lrn: cached.lrn,
          first_name: cached.first_name,
          last_name: cached.last_name,
          middle_name: cached.middle_name,
          suffix: cached.suffix,
        };
      }
    }

    if (!matchedStudent && isOnline) {
      try {
        const { data: stdData } = await getSupabaseClient()
          .from('students')
          .select('id, lrn, first_name, last_name, middle_name, suffix, section_id')
          .or(`qr_identifier.eq.${identifier},id.eq.${identifier},lrn.eq.${identifier}`)
          .maybeSingle();

        if (stdData) {
          if (stdData.section_id !== selectedClassId) {
            playScanTone('error');
            setFeedback({
              type: 'error',
              title: 'Student Not Enrolled',
              message: `${stdData.first_name} ${stdData.last_name} is enrolled in another section.`,
            });
            return;
          }
          matchedStudent = stdData;
        }
      } catch {
        // Ignore
      }
    }

    if (!matchedStudent) {
      playScanTone('error');
      setFeedback({
        type: 'error',
        title: 'Student Not Found',
        message: 'This student QR code is not recognized in this section.',
      });
      return;
    }

    // 2. Check if Time In or Time Out has already been recorded today
    let existingTimeIn =
      recentRecords.find(
        (r) => r.student_id === matchedStudent.id && r.attendance_type === 'time_in'
      ) || null;

    let existingTimeOut =
      recentRecords.find(
        (r) => r.student_id === matchedStudent.id && r.attendance_type === 'time_out'
      ) || null;

    // Fresh online check if online
    if (isOnline) {
      try {
        const { data: currentRecords } = await getSupabaseClient()
          .from('attendance')
          .select('*')
          .eq('student_id', matchedStudent.id)
          .eq('attendance_date', attendanceDate);

        if (currentRecords && Array.isArray(currentRecords)) {
          const timeIn = currentRecords.find((r) => r.attendance_type === 'time_in');
          const timeOut = currentRecords.find((r) => r.attendance_type === 'time_out');
          if (timeIn) existingTimeIn = timeIn as unknown as AttendanceRecordWithStudent;
          if (timeOut) existingTimeOut = timeOut as unknown as AttendanceRecordWithStudent;
        }
      } catch {
        // Ignore
      }
    }

    // Play tone
    if (existingTimeIn && existingTimeOut) {
      playScanTone('duplicate');
    }

    // Open prompt modal for the teacher to choose Time In or Time Out
    setScanPrompt({
      student: matchedStudent,
      decodedPayload,
      existingTimeIn,
      existingTimeOut,
    });
  };

  // Confirm Time In or Time Out action from prompt
  const handleConfirmAction = async (action: 'time_in' | 'time_out') => {
    if (!scanPrompt || isSubmittingAction) return;

    // Prevent recording twice
    if (action === 'time_in' && scanPrompt.existingTimeIn) {
      playScanTone('duplicate');
      setFeedback({
        type: 'duplicate',
        title: 'Already Timed In',
        message: `${scanPrompt.student.first_name} ${scanPrompt.student.last_name} has already completed Time In today.`,
        studentName: `${scanPrompt.student.first_name} ${scanPrompt.student.last_name}`,
      });
      return;
    }

    if (action === 'time_out' && scanPrompt.existingTimeOut) {
      playScanTone('duplicate');
      setFeedback({
        type: 'duplicate',
        title: 'Already Timed Out',
        message: `${scanPrompt.student.first_name} ${scanPrompt.student.last_name} has already completed Time Out today.`,
        studentName: `${scanPrompt.student.first_name} ${scanPrompt.student.last_name}`,
      });
      return;
    }

    setIsSubmittingAction(true);
    try {
      const studentFullName = `${scanPrompt.student.first_name} ${scanPrompt.student.last_name}`.trim();
      const actionLabel = action === 'time_in' ? 'TIME IN' : 'TIME OUT';

      const response = await submitAttendanceScan({
        qr_payload: scanPrompt.decodedPayload,
        class_id: selectedClassId,
        attendance_date: attendanceDate,
        attendance_type: action,
        session_type: action,
        recorded_by: user?.id,
      });

      if (response.status === 'recorded' || response.status === 'queued_offline') {
        const isOfflineQueued = response.status === 'queued_offline';
        const recordedStatus = response.attendance?.status || 'present';
        playScanTone('success');
        setFeedback({
          type: isOfflineQueued ? 'offline' : 'success',
          title: isOfflineQueued
            ? `✓ Saved Offline (${actionLabel})`
            : action === 'time_in' && recordedStatus === 'late'
              ? '✓ Marked Late (Time In)'
              : `✓ Marked ${actionLabel}`,
          message: response.message,
          studentName: studentFullName,
        });

        // Update counters immediately
        setSummary((prev) => {
          if (action === 'time_in') {
            return {
              ...prev,
              time_in_count: recordedStatus === 'late' ? prev.time_in_count : prev.time_in_count + 1,
              late_count: recordedStatus === 'late' ? prev.late_count + 1 : prev.late_count,
              unrecorded_count: Math.max(0, prev.unrecorded_count - 1),
            };
          } else {
            return {
              ...prev,
              time_out_count: prev.time_out_count + 1,
            };
          }
        });

        // Update recent records
        const studentInfo = response.student || scanPrompt.student;
        const newRecord: AttendanceRecordWithStudent = {
          id:
            response.attendance?.id ||
            (typeof crypto !== 'undefined' && crypto.randomUUID
              ? crypto.randomUUID()
              : `offline_${Date.now()}`),
          student_id: studentInfo.id,
          class_id: selectedClassId,
          attendance_session_id: response.attendance?.attendance_session_id || '',
          attendance_date: attendanceDate,
          attendance_type: action,
          status: recordedStatus,
          recorded_at: response.attendance?.recorded_at || new Date().toISOString(),
          recorded_by: user?.id || '',
          source: 'qr_scan',
          notes: isOfflineQueued ? 'Recorded offline (queued for sync)' : null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          student: {
            id: studentInfo.id,
            lrn: studentInfo.lrn,
            first_name: studentInfo.first_name,
            last_name: studentInfo.last_name,
            middle_name: studentInfo.middle_name || null,
            suffix: studentInfo.suffix || null,
          },
        };

        setRecentRecords((prev) => [
          newRecord,
          ...prev.filter(
            (r) => !(r.student_id === studentInfo.id && r.attendance_type === action)
          ).slice(0, 9),
        ]);

        setScanPrompt(null);
      } else if (response.status === 'already_recorded') {
        playScanTone('duplicate');
        setFeedback({
          type: 'duplicate',
          title: 'Already Recorded',
          message: response.message,
          studentName: studentFullName,
        });
        setScanPrompt(null);
      } else {
        playScanTone('error');
        setFeedback({
          type: 'error',
          title: 'Scan Error',
          message: response.message,
          studentName: studentFullName,
        });
      }
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const activeSection = sections.find((s) => s.id === selectedClassId);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold text-slate-900">Attendance Scanner</h2>
            {isOnline ? (
              <Badge variant="success" size="sm" className="flex items-center gap-1 font-semibold">
                <Wifi className="h-3 w-3" /> Online
              </Badge>
            ) : (
              <Badge
                variant="danger"
                size="sm"
                className="flex animate-pulse items-center gap-1 font-semibold"
              >
                <WifiOff className="h-3 w-3" /> Offline Mode
              </Badge>
            )}
          </div>
          <p className="text-sm text-slate-500">
            Take classroom attendance with student QR codes (Time In & Time Out).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {queuedCount > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleManualSync}
              isLoading={isSyncing}
              leftIcon={<RefreshCw className="h-4 w-4 text-blue-600" />}
              className="border-blue-300 bg-blue-50/50 text-blue-800 hover:bg-blue-100"
            >
              Sync Queue ({queuedCount})
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsManualModalOpen(true)}
            leftIcon={<Edit3 className="h-4 w-4" />}
            disabled={studentsInClass.length === 0}
          >
            Manual Mark / Correction
          </Button>
        </div>
      </div>

      {/* Class & Date Controls Bar */}
      <Card>
        <CardContent className="p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <Select
                label="Select Class / Section"
                value={selectedClassId}
                onChange={(e) => handleClassChange(e.target.value)}
                options={
                  sections.length > 0
                    ? sections.map((s) => ({
                        value: s.id,
                        label: formatGradeSection(s.grade_level, s.section_name),
                      }))
                    : [{ value: '', label: 'No sections registered yet' }]
                }
              />
            </div>

            <div className="lg:col-span-4">
              <label className="mb-1.5 block text-sm font-medium text-slate-700">
                Attendance Date
              </label>
              <input
                type="date"
                value={attendanceDate}
                onChange={(e) => handleDateChange(e.target.value)}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-none"
              />
            </div>

            <div className="flex items-end lg:col-span-3">
              <Button
                className="w-full"
                size="md"
                variant={isScanning ? 'danger' : 'primary'}
                leftIcon={
                  isScanning ? <QrCode className="h-4 w-4" /> : <Play className="h-4 w-4" />
                }
                onClick={() => setIsScanning(!isScanning)}
                disabled={!selectedClassId}
              >
                {isScanning ? 'Stop Camera' : 'Start Camera Scanner'}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Live Feedback Alert Banner */}
      {feedback && (
        <div
          className={`animate-in fade-in slide-in-from-top-2 flex items-center justify-between rounded-2xl p-5 shadow-lg transition-all ${
            feedback.type === 'success'
              ? 'bg-emerald-600 text-white'
              : feedback.type === 'offline'
                ? 'bg-blue-600 text-white'
                : feedback.type === 'duplicate'
                  ? 'bg-amber-600 text-white'
                  : 'bg-rose-600 text-white'
          }`}
        >
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/20">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="h-7 w-7 text-white" />
              ) : feedback.type === 'offline' ? (
                <CloudOff className="h-7 w-7 text-white" />
              ) : feedback.type === 'duplicate' ? (
                <Clock className="h-7 w-7 text-white" />
              ) : (
                <AlertCircle className="h-7 w-7 text-white" />
              )}
            </div>
            <div>
              <h4 className="text-lg font-bold">{feedback.title}</h4>
              <p className="text-sm text-white/90">{feedback.message}</p>
            </div>
          </div>
          <button
            onClick={() => setFeedback(null)}
            className="rounded-lg bg-white/10 px-3 py-1 text-xs font-bold tracking-wider text-white/80 uppercase hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Grid: Camera Scanner & Metrics Panel */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Camera Scanner Viewport */}
        <div className="lg:col-span-2">
          <Card className="h-full">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <QrCode className="h-5 w-5 text-blue-600" />
                Live Camera Scanner
              </CardTitle>
              <span className="text-xs font-normal text-slate-500">
                Prompts Time In / Out after each scan
              </span>
            </CardHeader>
            <CardContent className="flex flex-col items-center">
              <QrScanner
                isActive={isScanning}
                onScan={handleScan}
                disabled={Boolean(scanPrompt)}
              />
            </CardContent>
          </Card>
        </div>

        {/* Live Counters & Recent Activity */}
        <div className="space-y-6">
          {/* Real-time Session Counters */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center justify-between text-base">
                <span>Daily Attendance Counters</span>
                <span className="text-xs font-normal text-slate-400">Live</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="flex items-center gap-2 text-sm text-slate-600">
                  <Users className="h-4 w-4 text-slate-400" /> Total Students
                </span>
                <span className="font-bold text-slate-900">{summary.total_students}</span>
              </div>

              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="flex items-center gap-2 text-sm font-medium text-emerald-600">
                  <LogIn className="h-4 w-4" /> Timed In (Present)
                </span>
                <span className="font-bold text-emerald-700">{summary.time_in_count}</span>
              </div>

              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="flex items-center gap-2 text-sm font-medium text-amber-600">
                  <Clock className="h-4 w-4" /> Timed In (Late)
                </span>
                <span className="font-bold text-amber-700">{summary.late_count}</span>
              </div>

              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="flex items-center gap-2 text-sm font-medium text-blue-600">
                  <LogOut className="h-4 w-4" /> Timed Out
                </span>
                <span className="font-bold text-blue-700">{summary.time_out_count}</span>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="flex items-center gap-2 text-sm text-slate-500">
                  <HelpCircle className="h-4 w-4 text-slate-400" /> Pending Arrival
                </span>
                <span className="font-bold text-slate-600">{summary.unrecorded_count}</span>
              </div>
            </CardContent>
          </Card>

          {/* Recent Scans Log */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center justify-between text-base">
                <span>Recent Activity</span>
                <Badge variant="outline" size="sm">
                  {recentRecords.length} scans
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {recentRecords.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  No attendance recorded yet today.
                </div>
              ) : (
                <div className="max-h-64 divide-y divide-slate-100 overflow-y-auto">
                  {recentRecords.slice(0, 6).map((rec) => {
                    const isTimeOut = rec.attendance_type === 'time_out';

                    return (
                      <div key={rec.id} className="flex items-center justify-between p-3 text-xs">
                        <div className="flex items-center gap-2">
                          <div
                            className={`flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold ${
                              isTimeOut
                                ? 'bg-blue-100 text-blue-800'
                                : rec.status === 'late'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {isTimeOut ? (
                              <LogOut className="h-3.5 w-3.5" />
                            ) : (
                              <UserCheck className="h-3.5 w-3.5" />
                            )}
                          </div>
                          <div>
                            <p className="font-semibold text-slate-900">
                              {rec.student
                                ? `${rec.student.first_name} ${rec.student.last_name}`
                                : 'Student'}
                            </p>
                            <p className="font-mono text-[10px] text-slate-400">
                              {rec.student?.lrn}
                            </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <Badge
                            variant={
                              isTimeOut
                                ? 'info'
                                : rec.status === 'present'
                                  ? 'success'
                                  : 'warning'
                            }
                            size="sm"
                          >
                            {isTimeOut
                              ? 'Time Out'
                              : rec.status === 'late'
                                ? 'Time In (Late)'
                                : 'Time In'}
                          </Badge>
                          <p className="mt-0.5 text-[10px] text-slate-400">
                            {new Date(rec.recorded_at).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Scan Action Prompt Modal (Time In / Time Out Selection & Duplicate Prevention) */}
      {scanPrompt && (
        <Modal
          isOpen={Boolean(scanPrompt)}
          onClose={() => !isSubmittingAction && setScanPrompt(null)}
          title="Attendance Action"
        >
          <div className="space-y-4">
            {/* Student Profile Overview */}
            <div className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-600 font-bold text-white shadow-xs">
                {scanPrompt.student.first_name[0]}
                {scanPrompt.student.last_name[0]}
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="truncate text-base font-bold text-slate-900">
                  {scanPrompt.student.last_name}, {scanPrompt.student.first_name}{' '}
                  {scanPrompt.student.middle_name || ''} {scanPrompt.student.suffix || ''}
                </h4>
                <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs text-slate-500">
                  <span className="font-mono">LRN: {scanPrompt.student.lrn}</span>
                  {activeSection && (
                    <>
                      <span>•</span>
                      <span>
                        {formatGradeSection(activeSection.grade_level, activeSection.section_name)}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Check if Both Actions are Already Recorded */}
            {scanPrompt.existingTimeIn && scanPrompt.existingTimeOut ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-amber-950">
                  <div className="flex items-start gap-3">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                    <div className="space-y-1">
                      <h5 className="font-bold text-sm text-amber-900">
                        Attendance Already Completed Today
                      </h5>
                      <p className="text-xs text-amber-800 leading-relaxed">
                        This learner has already completed both Time In and Time Out for today.
                        Duplicate attendance cannot be recorded.
                      </p>
                    </div>
                  </div>

                  <div className="mt-3.5 divide-y divide-amber-200/60 rounded-lg bg-white/70 px-3 py-1 text-xs">
                    <div className="flex items-center justify-between py-2">
                      <span className="font-medium text-slate-600 flex items-center gap-1.5">
                        <LogIn className="h-3.5 w-3.5 text-emerald-600" /> Time In (Arrival):
                      </span>
                      <Badge variant="success" size="sm">
                        {new Date(scanPrompt.existingTimeIn.recorded_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}{' '}
                        ({scanPrompt.existingTimeIn.status})
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between py-2">
                      <span className="font-medium text-slate-600 flex items-center gap-1.5">
                        <LogOut className="h-3.5 w-3.5 text-blue-600" /> Time Out (Departure):
                      </span>
                      <Badge variant="info" size="sm">
                        {new Date(scanPrompt.existingTimeOut.recorded_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Badge>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <Button
                    variant="primary"
                    className="w-full sm:w-auto"
                    onClick={() => setScanPrompt(null)}
                  >
                    Done / Next Student
                  </Button>
                </div>
              </div>
            ) : (
              /* Prompt buttons for Time In and Time Out */
              <div className="space-y-4">
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
                  Select Attendance Action
                </p>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {/* TIME IN BUTTON */}
                  <button
                    type="button"
                    disabled={Boolean(scanPrompt.existingTimeIn) || isSubmittingAction}
                    onClick={() => handleConfirmAction('time_in')}
                    className={`group relative flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${
                      scanPrompt.existingTimeIn
                        ? 'border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed'
                        : 'cursor-pointer border-emerald-300 bg-emerald-50/50 hover:border-emerald-500 hover:bg-emerald-100/70 hover:shadow-md active:scale-[0.98]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide ${
                          scanPrompt.existingTimeIn ? 'text-slate-500' : 'text-emerald-700'
                        }`}
                      >
                        <LogIn
                          className={`h-4 w-4 ${
                            scanPrompt.existingTimeIn ? 'text-slate-400' : 'text-emerald-600'
                          }`}
                        />{' '}
                        Time In
                      </span>
                      {scanPrompt.existingTimeIn ? (
                        <Badge variant="outline" size="sm" className="bg-slate-100 text-slate-600">
                          Already Done
                        </Badge>
                      ) : (
                        <Badge variant="success" size="sm">
                          Arrival
                        </Badge>
                      )}
                    </div>

                    <div className="mt-3">
                      {scanPrompt.existingTimeIn ? (
                        <p className="text-xs text-slate-500">
                          Timed in at{' '}
                          <strong className="text-slate-700">
                            {new Date(scanPrompt.existingTimeIn.recorded_at).toLocaleTimeString(
                              [],
                              { hour: '2-digit', minute: '2-digit' }
                            )}
                          </strong>{' '}
                          ({scanPrompt.existingTimeIn.status})
                        </p>
                      ) : (
                        <p className="text-xs font-medium text-emerald-900">
                          Record student's arrival at school
                        </p>
                      )}
                    </div>
                  </button>

                  {/* TIME OUT BUTTON */}
                  <button
                    type="button"
                    disabled={Boolean(scanPrompt.existingTimeOut) || isSubmittingAction}
                    onClick={() => handleConfirmAction('time_out')}
                    className={`group relative flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${
                      scanPrompt.existingTimeOut
                        ? 'border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed'
                        : 'cursor-pointer border-blue-300 bg-blue-50/50 hover:border-blue-500 hover:bg-blue-100/70 hover:shadow-md active:scale-[0.98]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide ${
                          scanPrompt.existingTimeOut ? 'text-slate-500' : 'text-blue-700'
                        }`}
                      >
                        <LogOut
                          className={`h-4 w-4 ${
                            scanPrompt.existingTimeOut ? 'text-slate-400' : 'text-blue-600'
                          }`}
                        />{' '}
                        Time Out
                      </span>
                      {scanPrompt.existingTimeOut ? (
                        <Badge variant="outline" size="sm" className="bg-slate-100 text-slate-600">
                          Already Done
                        </Badge>
                      ) : (
                        <Badge variant="info" size="sm">
                          Departure
                        </Badge>
                      )}
                    </div>

                    <div className="mt-3">
                      {scanPrompt.existingTimeOut ? (
                        <p className="text-xs text-slate-500">
                          Timed out at{' '}
                          <strong className="text-slate-700">
                            {new Date(scanPrompt.existingTimeOut.recorded_at).toLocaleTimeString(
                              [],
                              { hour: '2-digit', minute: '2-digit' }
                            )}
                          </strong>
                        </p>
                      ) : (
                        <p className="text-xs font-medium text-blue-900">
                          Record student's departure from school
                        </p>
                      )}
                    </div>
                  </button>
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setScanPrompt(null)}
                    disabled={isSubmittingAction}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Manual Attendance & Correction Modal */}
      <ManualAttendanceModal
        isOpen={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
        students={studentsInClass}
        classId={selectedClassId}
        attendanceDate={attendanceDate}
        onRecordUpdated={initSession}
      />
    </div>
  );
};
