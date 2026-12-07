import { useState, useEffect, useRef, useMemo } from 'react';
import { Link, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Building2,
  Calendar,
  Camera,
  Clock,
  Download,
  Droplet,
  FileText,
  HeartHandshake,
  RefreshCw,
  TestTube2,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { Button, SkeletonAppointmentList, SkeletonAppointmentDetail } from '@/components/ui';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { uploadCertificatePhoto } from '@/services/supabase';
import { useWorkflowQuery } from './hooks';
import { useWorkflowRepository } from './repository';
import { WorkflowShell } from './components';
import { hasTimeSlotEnded, parseBackendBloodType } from './domain';

/* ==========================================================================
   Date / Time Utilities
   ========================================================================== */

function formatDdMmYyyy(dateStr?: string | null): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

function isValidPastDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value &&
    date.getTime() <= Date.now();
}

function formatSlotRangeTime(slotStartsAt?: string | null, slotEndsAt?: string | null): string {
  if (!slotStartsAt) return 'Theo lịch hẹn';
  const start = new Date(slotStartsAt);
  if (isNaN(start.getTime())) return slotStartsAt;
  const startH = String(start.getHours()).padStart(2, '0');
  const startM = String(start.getMinutes()).padStart(2, '0');
  const day = String(start.getDate()).padStart(2, '0');
  const month = String(start.getMonth() + 1).padStart(2, '0');
  const year = start.getFullYear();

  if (slotEndsAt) {
    const end = new Date(slotEndsAt);
    if (!isNaN(end.getTime())) {
      const endH = String(end.getHours()).padStart(2, '0');
      const endM = String(end.getMinutes()).padStart(2, '0');
      return `${startH}:${startM} đến ${endH}:${endM} - ${day}/${month}/${year}`;
    }
  }
  return `${startH}:${startM} - ${day}/${month}/${year}`;
}

function add84Days(dateStr?: string | null): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + 84);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

/* ==========================================================================
   Unified Appointment Model for Lịch sử đặt hẹn
   ========================================================================== */

export interface UnifiedAppointment {
  id: string;
  registrationId?: string;
  code: string;
  campaignName: string;
  location: string;
  startsAt: string;
  endsAt?: string;
  date: string;
  status: 'COMPLETED' | 'CANCELLED' | 'NO_SHOW' | 'CONFIRMED' | 'SCHEDULED' | 'PENDING';
  statusLabel: string;
  volumeMl?: number | null;
  bloodGroup?: string | null;
  rh?: string | null;
  testDate?: string;
  checkedInAt?: string | null;
}

function CancelAppointmentModal({
  appointment,
  onClose,
  onConfirm,
  isPending,
  error,
}: {
  appointment: UnifiedAppointment;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
  isPending: boolean;
  error: string | null;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    return () => {
      if (dialog?.open) {
        if (typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
      }
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="campaign-dialog cancel-appointment-dialog"
      aria-labelledby="cancel-appointment-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!isPending) onClose();
      }}
    >
      <div className="cancel-appointment-header">
        <h2 id="cancel-appointment-title" style={{ margin: 0, fontSize: '1.25rem', color: '#b91c1c' }}>
          Hủy lịch hẹn hiến máu
        </h2>
        <Button variant="secondary" onClick={onClose} disabled={isPending} style={{ padding: '4px 8px' }} aria-label="Đóng cửa sổ hủy lịch">
          <X size={16} />
        </Button>
      </div>

      <p style={{ marginTop: '12px', color: 'var(--color-ink-700)', fontSize: '0.95rem', lineHeight: 1.5 }}>
        Bạn có chắc chắn muốn hủy lịch hẹn hiến máu này không?
      </p>

      <div
        style={{
          background: 'var(--color-surface-sunken, #f8fafc)',
          border: '1px solid var(--color-border, #e2e8f0)',
          borderRadius: '10px',
          padding: '12px 14px',
          margin: '12px 0 16px',
        }}
      >
        <div style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--color-ink-900)', marginBottom: '4px' }}>
          {appointment.campaignName}
        </div>
        <div style={{ fontSize: '0.85rem', color: 'var(--color-ink-600)', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Building2 size={14} style={{ opacity: 0.75 }} />
          <span>{appointment.location}</span>
        </div>
        <div style={{ fontSize: '0.85rem', color: 'var(--color-ink-600)', display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px' }}>
          <Clock size={14} style={{ opacity: 0.75 }} />
          <span>{formatSlotRangeTime(appointment.startsAt, appointment.endsAt)}</span>
        </div>
      </div>

      <div style={{ marginBottom: '16px' }}>
        <label htmlFor="cancel-reason-input" style={{ display: 'block', fontWeight: 600, fontSize: '0.85rem', marginBottom: '6px', color: 'var(--color-ink-800)' }}>
          Lý do hủy lịch hẹn (không bắt buộc)
        </label>
        <textarea
          id="cancel-reason-input"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="VD: Bận việc đột xuất, sức khỏe không đảm bảo, chuyển ngày khác..."
          rows={3}
          className="input"
          style={{ width: '100%', resize: 'vertical' }}
          disabled={isPending}
        />
      </div>

      {error && (
        <div style={{ color: '#b91c1c', fontSize: '0.85rem', marginBottom: '14px', padding: '8px 12px', background: '#fef2f2', borderRadius: '6px', border: '1px solid #fecaca' }}>
          {error}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
        <Button variant="secondary" onClick={onClose} disabled={isPending}>
          Giữ lịch hẹn
        </Button>
        <Button
          variant="danger"
          isLoading={isPending}
          onClick={() => void onConfirm(reason)}
        >
          Xác nhận hủy
        </Button>
      </div>
    </dialog>
  );
}

/* ==========================================================================
   DonorHistoryPage: Redesigned matching reference Images 1, 2, 3, 4
   ========================================================================== */

export function DonorHistoryPage() {
  const workflow = useWorkflowRepository();
  const { currentUser, isLoading: authLoading } = useAuth();
  const donorId = currentUser?.id ?? '';
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedIdFromUrl = searchParams.get('id');

  const registrations = useWorkflowQuery(
    'my-registrations',
    () => workflow.myRegistrations(donorId),
    Boolean(donorId),
  );
  const history = useWorkflowQuery(
    'donor-history',
    () => workflow.history(donorId),
    Boolean(donorId),
  );

  const [activeTab, setActiveTab] = useState<'UPCOMING' | 'COMPLETED' | 'CANCELLED'>('UPCOMING');
  const [selectedAppointment, setSelectedAppointment] = useState<UnifiedAppointment | null>(null);
  const [showTestResultModal, setShowTestResultModal] = useState<boolean>(false);
  const [cancellingAppointment, setCancellingAppointment] = useState<UnifiedAppointment | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const isLoading =
    authLoading ||
    (Boolean(donorId) && (registrations.loading || history.loading)) ||
    (Boolean(donorId) && registrations.data === undefined && history.data === undefined);

  function handleSelectAppointment(item: UnifiedAppointment | null) {
    setSelectedAppointment(item);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (item) {
        next.set('id', item.id);
      } else {
        next.delete('id');
      }
      return next;
    });
  }

  async function handleConfirmCancel(reason: string) {
    if (!cancellingAppointment?.registrationId) return;
    try {
      setIsCancelling(true);
      setCancelError(null);
      if (workflow.cancel) {
        await workflow.cancel(cancellingAppointment.registrationId, reason.trim() || undefined);
      }
      setCancellingAppointment(null);
      registrations.retry();
      if (selectedAppointment?.id === cancellingAppointment.id) {
        handleSelectAppointment(null);
      }
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Không thể hủy lịch hẹn.');
    } finally {
      setIsCancelling(false);
    }
  }

  // Build unified appointment list
  const appointmentList = useMemo(() => {
  const appointmentList: UnifiedAppointment[] = [];

  // Completed donations from history
  (history.data ?? []).forEach((entry) => {
    const dateStr = entry.date || '';
    const d = dateStr ? new Date(dateStr) : null;
    const isValidDate = d !== null && !isNaN(d.getTime());
    const testDate = isValidDate
      ? formatDdMmYyyy(new Date(d.getTime() + 8 * 86400000).toISOString())
      : undefined;

    const parsed = parseBackendBloodType(entry.bloodGroup);

    appointmentList.push({
      id: `donation-${entry.id}`,
      registrationId: entry.id,
      code: entry.id,
      campaignName: entry.campaignName || 'Điểm hiến máu',
      location: entry.location || 'Địa điểm hiến máu',
      startsAt: dateStr,
      date: dateStr,
      status: 'COMPLETED',
      statusLabel: 'Đã hiến máu',
      volumeMl: entry.volumeMl ?? 350,
      bloodGroup: parsed.bloodGroup,
      rh: parsed.rh,
      testDate,
    });
  });

  // Track ids already represented from completed history to avoid duplicate items
  const completedRegIds = new Set((history.data ?? []).map((entry) => entry.id));

  // Active / cancelled registrations
  (registrations.data ?? []).forEach((reg) => {
    if (completedRegIds.has(reg.id)) {
      return;
    }

    const regDate = reg.slotStartsAt || reg.campaignStartsAt || reg.createdAt || '';
    const regEnd = reg.slotEndsAt || reg.campaignEndsAt || '';
    const isPast = Boolean(regEnd && hasTimeSlotEnded(regEnd));

    let status: UnifiedAppointment['status'] = 'CONFIRMED';
    let statusLabel = 'Đã đăng ký';

    if (reg.status === 'COMPLETED') {
      status = 'COMPLETED';
      statusLabel = 'Đã hiến máu';
    } else if (reg.status === 'CANCELLED') {
      status = 'CANCELLED';
      statusLabel = 'Đã hủy';
    } else if (reg.status === 'NO_SHOW' || (isPast && !reg.checkedInAt)) {
      status = 'NO_SHOW';
      statusLabel = 'Không đến';
    } else if (reg.checkedInAt) {
      status = 'CONFIRMED';
      statusLabel = 'Đã tiếp nhận';
    } else {
      status = 'CONFIRMED';
      statusLabel = 'Đã đăng ký';
    }

    appointmentList.push({
      id: `reg-${reg.id}`,
      registrationId: reg.id,
      code: reg.code,
      campaignName: reg.campaignName || 'Điểm hiến máu',
      location: reg.location || 'Địa điểm hiến máu',
      startsAt: regDate,
      endsAt: reg.slotEndsAt || reg.campaignEndsAt || undefined,
      date: regDate,
      status,
      statusLabel,
      volumeMl: status === 'COMPLETED' ? 350 : null,
      bloodGroup: null,
      rh: null,
      testDate: status === 'COMPLETED' && regDate ? formatDdMmYyyy(regDate) : undefined,
      checkedInAt: reg.checkedInAt,
    });
  });


  // Sort: completed and active first (safely without NaN)
  appointmentList.sort((a, b) => {
    const timeA = a.date ? new Date(a.date).getTime() : 0;
    const timeB = b.date ? new Date(b.date).getTime() : 0;
    return (isNaN(timeB) ? 0 : timeB) - (isNaN(timeA) ? 0 : timeA);
  });

  return appointmentList;
  }, [history.data, registrations.data]);

  const upcomingList = appointmentList.filter(
    (item) => item.status === 'CONFIRMED' || item.status === 'SCHEDULED' || item.status === 'PENDING',
  );
  const completedList = appointmentList.filter((item) => item.status === 'COMPLETED');
  const cancelledList = appointmentList.filter(
    (item) => item.status === 'CANCELLED' || item.status === 'NO_SHOW',
  );

  const displayedList =
    activeTab === 'UPCOMING'
      ? upcomingList
      : activeTab === 'COMPLETED'
      ? completedList
      : cancelledList;

  // Restore selected appointment from URL if present
  useEffect(() => {
    if (selectedIdFromUrl && appointmentList.length > 0) {
      const matched = appointmentList.find(
        (item) => item.id === selectedIdFromUrl || item.registrationId === selectedIdFromUrl || item.code === selectedIdFromUrl
      );
      if (matched && (!selectedAppointment || selectedAppointment.id !== matched.id)) {
        setSelectedAppointment(matched);
      }
    }
  }, [selectedIdFromUrl, appointmentList, selectedAppointment]);

  // Loading state when opening via direct link or refresh
  if (selectedIdFromUrl && isLoading && !selectedAppointment) {
    return (
      <WorkflowShell
        title=""
        actions={
          <button
            className="btn btn--secondary"
            onClick={() => handleSelectAppointment(null)}
          >
            ← Danh sách đặt hẹn
          </button>
        }
      >
        <SkeletonAppointmentDetail />
      </WorkflowShell>
    );
  }

  // DETAIL VIEW (Images 2 & 4)
  if (selectedAppointment) {
    return (
      <WorkflowShell
        title=""
        actions={
          <button
            className="btn btn--secondary"
            onClick={() => handleSelectAppointment(null)}
          >
            ← Danh sách đặt hẹn
          </button>
        }
      >
        <div className="history-detail-wrap">
          {/* Header */}
          <div className="history-detail-header">
            <h1 className="history-detail-title">Lịch sử đặt hẹn</h1>
            <div className="history-detail-status-row">
              <span>Trạng thái:</span>
              <span
                className={`appointment-pill ${
                  selectedAppointment.status === 'COMPLETED'
                    ? 'appointment-pill--completed'
                    : selectedAppointment.status === 'CANCELLED'
                    ? 'appointment-pill--cancelled'
                    : selectedAppointment.status === 'PENDING'
                    ? 'appointment-pill--pending'
                    : 'appointment-pill--confirmed'
                }`}
              >
                {selectedAppointment.statusLabel}
              </span>
            </div>
          </div>

          {/* 2-Column Grid */}
          <div className="history-detail-grid">
            {/* Column 1: Thông tin hiến máu */}
            <div className="history-panel-card">
              <h2 className="history-panel-card__title">Thông tin hiến máu</h2>
              <div className="zebra-table-list">
                <div className="zebra-table-row">
                  <span className="zebra-table-label">Mã đăng ký:</span>
                  <span className="zebra-table-value" style={{ fontWeight: 700 }}>
                    {selectedAppointment.code}
                  </span>
                </div>
                <div className="zebra-table-row">
                  <span className="zebra-table-label">Hình thức hiến:</span>
                  <span className="zebra-table-value">Hiến máu</span>
                </div>
                <div className="zebra-table-row">
                  <span className="zebra-table-label">Cơ sở tiếp nhận máu:</span>
                  <span className="zebra-table-value">
                    {selectedAppointment.campaignName}
                  </span>
                </div>
                <div className="zebra-table-row">
                  <span className="zebra-table-label">Địa chỉ:</span>
                  <span className="zebra-table-value">
                    {selectedAppointment.location}
                  </span>
                </div>
                <div className="zebra-table-row">
                  <span className="zebra-table-label">Lượng máu đã hiến:</span>
                  <span className="zebra-table-value">
                    {selectedAppointment.volumeMl ? `${selectedAppointment.volumeMl}ml` : '-'}
                  </span>
                </div>
                <div className="zebra-table-row">
                  <span className="zebra-table-label">Ngày hiến máu:</span>
                  <span className="zebra-table-value">
                    {formatDdMmYyyy(selectedAppointment.date)}
                  </span>
                </div>
              </div>
            </div>

            {/* Column 2: Kết quả xét nghiệm (only if COMPLETED) */}
            {selectedAppointment.status === 'COMPLETED' && (
              <div className="history-panel-card">
                <h2 className="history-panel-card__title">Kết quả xét nghiệm</h2>
                <div className="test-result-center">
                  <TestTube2 size={54} color="#0284c7" strokeWidth={1.8} />
                  <button
                    type="button"
                    className="test-result-link-btn"
                    onClick={() => setShowTestResultModal(true)}
                  >
                    Xem kết quả xét nghiệm
                  </button>
                  <span className="test-result-date">
                    {selectedAppointment.testDate ?? formatDdMmYyyy(selectedAppointment.date)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Centered Return & Cancel Action */}
          <div className="history-footer-actions" style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-back-outline"
              onClick={() => handleSelectAppointment(null)}
            >
              Quay về
            </button>
            {(selectedAppointment.status === 'CONFIRMED' ||
              selectedAppointment.status === 'SCHEDULED' ||
              selectedAppointment.status === 'PENDING') &&
              Boolean(selectedAppointment.registrationId) &&
              !selectedAppointment.checkedInAt &&
              (!selectedAppointment.date || new Date(selectedAppointment.date).getTime() >= Date.now()) && (
              <button
                type="button"
                className="btn btn--danger"
                onClick={() => setCancellingAppointment(selectedAppointment)}
              >
                Hủy lịch hẹn này
              </button>
            )}
          </div>
        </div>

        {cancellingAppointment && (
          <CancelAppointmentModal
            appointment={cancellingAppointment}
            onClose={() => {
              setCancellingAppointment(null);
              setCancelError(null);
            }}
            onConfirm={handleConfirmCancel}
            isPending={isCancelling}
            error={cancelError}
          />
        )}

        {/* Modal: Kết quả hiến máu (Image 3) */}
        {showTestResultModal && (
          <div
            className="test-modal-backdrop"
            onClick={() => setShowTestResultModal(false)}
          >
            <div
              className="test-modal-dialog"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="test-modal-body">
                <h2 className="test-modal-title">Kết quả hiến máu</h2>
                <p className="test-modal-subtitle">
                  Ngày thực hiện : {selectedAppointment.testDate ?? formatDdMmYyyy(selectedAppointment.date)}
                </p>

                {/* Sàng lọc Card */}
                <div className="screening-box">
                  <div className="screening-box__header">Sàng lọc & Xét nghiệm nhóm máu</div>
                  <div className="zebra-table-list">
                    <div className="zebra-table-row">
                      <span className="zebra-table-label">
                        Kết quả xét nghiệm sàng lọc
                      </span>
                      <span className="zebra-table-value">Đạt</span>
                    </div>
                    <div className="zebra-table-row">
                      <span className="zebra-table-label">Nhóm máu ABO</span>
                      <span className="zebra-table-value">
                        {selectedAppointment.bloodGroup
                          ? `Nhóm ${selectedAppointment.bloodGroup}`
                          : 'Chờ kết quả xét nghiệm phòng Lab'}
                      </span>
                    </div>
                    <div className="zebra-table-row">
                      <span className="zebra-table-label">Yếu tố Rh</span>
                      <span className="zebra-table-value">
                        {selectedAppointment.rh
                          ? (selectedAppointment.rh === 'Rh+' ? 'Dương tính (Rh+)' : 'Âm tính (Rh−)')
                          : 'Chờ kết quả xét nghiệm'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Thank You Banner */}
                <div className="thank-you-banner">
                  <HeartHandshake size={56} color="#e11d48" strokeWidth={1.8} style={{ flexShrink: 0 }} />
                  <div>
                    <div className="thank-you-banner__text">
                      Cảm ơn bạn đã hiến máu ngày{' '}
                      {formatDdMmYyyy(selectedAppointment.date)}.{' '}
                      {selectedAppointment.bloodGroup ? (
                        <>Nhóm máu khẳng định của bạn là <strong>{selectedAppointment.bloodGroup} ({selectedAppointment.rh ?? 'Rh+'})</strong>. Máu của bạn đã được kiểm định và sẵn sàng sử dụng cho người bệnh.</>
                      ) : (
                        <>Mẫu máu của bạn đang trong quá trình xét nghiệm khẳng định nhóm máu tại phòng Lab. Kết quả chi tiết sẽ được thông báo ngay khi hoàn tất.</>
                      )}{' '}
                      Ngày hiến máu tiếp theo dự kiến là từ ngày{' '}
                      {add84Days(selectedAppointment.date)}.
                    </div>
                    <div className="thank-you-banner__warning">
                      TTHMNĐ-TP và BVTMHH KHÔNG ÁP DỤNG BẤT KỲ HÌNH THỨC ĐĂNG KÝ
                      KHÁM LẠI SAU KHI HIẾN MÁU QUA LINK/APP/ZALO
                    </div>
                  </div>
                </div>
              </div>

              <div className="test-modal-footer">
                <Button
                  variant="secondary"
                  onClick={() => setShowTestResultModal(false)}
                >
                  Đóng
                </Button>
              </div>
            </div>
          </div>
        )}
      </WorkflowShell>
    );
  }

  // LIST VIEW (Image 1)
  return (
    <WorkflowShell
      title="Lịch sử đặt hẹn"
      actions={
        <Link className="btn btn--primary" to="/campaigns">
          + Đăng ký hiến máu mới
        </Link>
      }
    >
      {/* Tabs navigation without icons */}
      <div className="history-tab-nav" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'UPCOMING'}
          className={`history-tab-btn ${activeTab === 'UPCOMING' ? 'history-tab-btn--active' : ''}`}
          onClick={() => setActiveTab('UPCOMING')}
        >
          Chưa hiến <span className="history-tab-count">({isLoading ? '—' : upcomingList.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'COMPLETED'}
          className={`history-tab-btn ${activeTab === 'COMPLETED' ? 'history-tab-btn--active' : ''}`}
          onClick={() => setActiveTab('COMPLETED')}
        >
          Đã hiến <span className="history-tab-count">({isLoading ? '—' : completedList.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'CANCELLED'}
          className={`history-tab-btn ${activeTab === 'CANCELLED' ? 'history-tab-btn--active' : ''}`}
          onClick={() => setActiveTab('CANCELLED')}
        >
          Đã hủy <span className="history-tab-count">({isLoading ? '—' : cancelledList.length})</span>
        </button>
      </div>

      {isLoading ? (
        <SkeletonAppointmentList count={2} />
      ) : displayedList.length === 0 ? (
        <div className="history-empty-state">
          <p className="history-empty-text">
            {activeTab === 'UPCOMING'
              ? 'Bạn hiện không có lịch hẹn hiến máu nào đang chờ.'
              : activeTab === 'COMPLETED'
              ? 'Bạn chưa có lượt hiến máu nào đã hoàn thành.'
              : 'Không có lịch hẹn nào đã hủy.'}
          </p>
          {activeTab === 'UPCOMING' && (
            <Link className="btn btn--primary" to="/campaigns">
              + Đăng ký hiến máu ngay
            </Link>
          )}
        </div>
      ) : (
        <div className="appointment-history-wrap">
          {displayedList.map((item) => (
            <article key={item.id} className="appointment-card">
              {/* Left side: Droplet icon + text */}
              <div className="appointment-card__left">
                <div className="appointment-card__droplet">
                  <Droplet size={36} color="#e11d48" fill="#e11d48" />
                  <span className="appointment-card__droplet-label">Hiến máu</span>
                </div>

                {/* Main content */}
                <div className="appointment-card__body">
                  <h2 className="appointment-card__title">{item.campaignName}</h2>
                  <p className="appointment-card__line">
                    <Building2 size={15} style={{ flexShrink: 0, opacity: 0.75 }} />
                    <span>{item.location}</span>
                  </p>
                  <p className="appointment-card__line">
                    <Clock size={15} style={{ flexShrink: 0, opacity: 0.75 }} />
                    <span>{formatSlotRangeTime(item.startsAt, item.endsAt)}</span>
                  </p>
                </div>
              </div>

              {/* Right side: Status badge & Actions */}
              <div className="appointment-card__right">
                <span
                  className={`appointment-pill ${
                    item.status === 'COMPLETED'
                      ? 'appointment-pill--completed'
                      : item.status === 'CANCELLED'
                      ? 'appointment-pill--cancelled'
                      : item.status === 'PENDING'
                      ? 'appointment-pill--pending'
                      : 'appointment-pill--confirmed'
                  }`}
                >
                  {item.statusLabel}
                </span>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                  {(item.status === 'CONFIRMED' ||
                    item.status === 'SCHEDULED' ||
                    item.status === 'PENDING') &&
                    Boolean(item.registrationId) &&
                    !item.checkedInAt &&
                    (!item.date || new Date(item.date).getTime() >= Date.now()) && (
                    <button
                      type="button"
                      className="appointment-cancel-btn"
                      onClick={() => setCancellingAppointment(item)}
                      title="Hủy lịch hẹn"
                    >
                      <span>Hủy lịch</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="appointment-detail-btn"
                    onClick={() => handleSelectAppointment(item)}
                  >
                    <FileText size={15} />
                    <span>Xem chi tiết</span>
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {cancellingAppointment && (
        <CancelAppointmentModal
          appointment={cancellingAppointment}
          onClose={() => {
            setCancellingAppointment(null);
            setCancelError(null);
          }}
          onConfirm={handleConfirmCancel}
          isPending={isCancelling}
          error={cancelError}
        />
      )}
    </WorkflowShell>
  );
}

/* ==========================================================================
   Physical Paper Certificate Vault (Kho ảnh giấy chứng nhận vật lý)
   ========================================================================== */

export interface PhysicalCertificateRecord {
  id: string;
  donorId: string;
  /** Serial number printed on the paper certificate. */
  code: string;
  identityNumber?: string;
  holderName?: string;
  birthDate?: string;
  address?: string;
  donationDate: string;
  facilityName: string;
  location?: string;
  volumeMl: number;
  bloodGroup: string;
  imageUrl: string;
  uploadedAt: string;
  notes?: string;
}

export function CertificatesPage() {
  const { currentUser } = useAuth();
  const donorId = currentUser?.id ?? 'default';
  const storageKey = `blood_donor_physical_certs_${donorId}`;

  const [certificates, setCertificates] = useState<PhysicalCertificateRecord[]>([]);
  const [activeLightbox, setActiveLightbox] = useState<PhysicalCertificateRecord | null>(null);
  const [showUploadModal, setShowUploadModal] = useState<boolean>(false);

  // Form states
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [filePreview, setFilePreview] = useState<string>('');
  const [formCode, setFormCode] = useState<string>('');
  const [formIdentity, setFormIdentity] = useState<string>('');
  const [formName, setFormName] = useState<string>('');
  const [formBirthDate, setFormBirthDate] = useState<string>('');
  const [formAddress, setFormAddress] = useState<string>('');
  const [formDate, setFormDate] = useState<string>('');
  const [formFacility, setFormFacility] = useState<string>('');
  const [formVolume, setFormVolume] = useState<string>('');
  const [formBloodGroup, setFormBloodGroup] = useState<string>('');
  const [formNotes, setFormNotes] = useState<string>('');
  const [uploadError, setUploadError] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const prefilledForDonor = useRef<string | null>(null);

  function openUploadModal() {
    if (currentUser && prefilledForDonor.current !== currentUser.id) {
      setFormIdentity(currentUser.citizenId ?? '');
      setFormName(currentUser.fullName ?? '');
      setFormBirthDate(currentUser.dateOfBirth?.slice(0, 10) ?? '');
      prefilledForDonor.current = currentUser.id;
    }
    setUploadError('');
    setShowUploadModal(true);
  }

  // Load from localStorage and purge any old mock demo records
  useEffect(() => {
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) {
        const parsed = JSON.parse(stored) as PhysicalCertificateRecord[];
        if (Array.isArray(parsed)) {
          // Filter out mock seed certificates
          const realCerts = parsed.filter(
            (c) =>
              c.id !== 'cert-physical-108' &&
              c.id !== 'cert-physical-435' &&
              c.donorId !== 'seed-donor',
          );
          setCertificates(realCerts);
          localStorage.setItem(storageKey, JSON.stringify(realCerts));
          return;
        }
      }
    } catch {
      // Ignore parse error
    }
    setCertificates([]);
    try {
      localStorage.setItem(storageKey, JSON.stringify([]));
    } catch {
      // Ignore storage error
    }
  }, [storageKey]);


  // Handle file select or photo capture
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setUploadError('Vui lòng chọn ảnh JPG, PNG hoặc WebP.');
      return;
    }

    setUploadError('');
    setSelectedFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFilePreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  // Save new certificate with Supabase Storage integration
  const handleSaveCertificate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!filePreview && !selectedFile) {
      setUploadError('Vui lòng chụp hoặc tải ảnh tờ giấy chứng nhận.');
      return;
    }
    if (!formIdentity.trim() || !formName.trim() || !formBirthDate || !formAddress.trim() || !formCode.trim()) {
      setUploadError('Vui lòng nhập đầy đủ giấy tờ tùy thân, họ tên, ngày sinh, địa chỉ và số sêri đúng theo giấy chứng nhận.');
      return;
    }
    if (!isValidPastDate(formBirthDate) || (formDate && !isValidPastDate(formDate))) {
      setUploadError('Vui lòng kiểm tra lại ngày sinh và ngày hiến máu.');
      return;
    }
    if (certificates.some((cert) => cert.code.trim().toLowerCase() === formCode.trim().toLowerCase())) {
      setUploadError('Số sêri này đã có trong kho chứng nhận.');
      return;
    }
    if (!formFacility.trim()) {
      setUploadError('Vui lòng nhập đơn vị hoặc cơ sở tiếp nhận máu.');
      return;
    }
    const volumeMl = Number(formVolume);
    if (!Number.isInteger(volumeMl) || volumeMl <= 0 || volumeMl > 1000) {
      setUploadError('Vui lòng nhập lượng máu ghi trên giấy chứng nhận (ml).');
      return;
    }

    try {
      setIsUploading(true);
      setUploadError('');

      let finalImageUrl = filePreview;
      if (selectedFile) {
        const uploadResult = await uploadCertificatePhoto(selectedFile, donorId);
        finalImageUrl = uploadResult.publicUrl;
      }

      const newRecord: PhysicalCertificateRecord = {
        id: `cert-user-${Date.now()}`,
        donorId,
        code: formCode.trim(),
        identityNumber: formIdentity.trim(),
        holderName: formName.trim(),
        birthDate: formBirthDate,
        address: formAddress.trim(),
        donationDate: formDate,
        facilityName: formFacility.trim(),
        volumeMl,
        bloodGroup: formBloodGroup,
        imageUrl: finalImageUrl,
        uploadedAt: new Date().toISOString(),
        notes: formNotes.trim(),
      };

      const updated = [newRecord, ...certificates];
      try {
        localStorage.setItem(storageKey, JSON.stringify(updated));
      } catch {
        throw new Error('Không thể lưu chứng nhận trên trình duyệt này. Vui lòng kiểm tra dung lượng lưu trữ và thử lại.');
      }
      setCertificates(updated);

      // Reset and close
      setSelectedFile(null);
      setFilePreview('');
      setFormCode('');
      setFormIdentity('');
      setFormName('');
      setFormBirthDate('');
      setFormAddress('');
      setFormDate('');
      setFormFacility('');
      setFormVolume('');
      setFormBloodGroup('');
      setFormNotes('');
      prefilledForDonor.current = null;
      setUploadError('');
      setShowUploadModal(false);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Có lỗi khi lưu và tải ảnh chứng nhận');
    } finally {
      setIsUploading(false);
    }
  };

  // Delete certificate
  const handleDeleteCertificate = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm('Bạn có chắc chắn muốn xoá ảnh giấy chứng nhận này khỏi kho lưu trữ?')) {
      return;
    }
    const updated = certificates.filter((c) => c.id !== id);
    setCertificates(updated);
    try {
      localStorage.setItem(storageKey, JSON.stringify(updated));
    } catch {
      // Ignore storage error
    }
  };

  return (
    <WorkflowShell title="Kho ảnh giấy chứng nhận hiến máu">
      {/* Hero explanation banner */}
      <div className="cert-vault-hero">
        <div>
          <h2 className="cert-vault-hero__title" style={{ margin: 0 }}>
            Kho lưu trữ Giấy chứng nhận hiến máu tình nguyện
          </h2>
        </div>
        <button
          type="button"
          className="btn btn--primary"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}
          onClick={openUploadModal}
        >
          <Camera size={18} />
          <span>Chụp / Tải ảnh chứng nhận mới</span>
        </button>
      </div>
      <p className="workflow-muted">
        Thông tin trong kho ảnh này hiện được lưu trên trình duyệt đang sử dụng; ảnh được tải lên kho lưu trữ khi bạn chọn Lưu.
      </p>

      {/* Gallery Grid */}
      {certificates.length === 0 ? (
        <p className="workflow-empty">
          Chưa có ảnh giấy chứng nhận nào được lưu.
        </p>
      ) : (
        <div className="cert-gallery-grid">
          {certificates.map((cert) => (
            <article key={cert.id} className="cert-photo-card">
              {/* Media photo thumbnail */}
              <div
                className="cert-photo-card__media"
                onClick={() => setActiveLightbox(cert)}
                title="Bấm để phóng to ảnh"
              >
                <img
                  src={cert.imageUrl}
                  alt={`Giấy chứng nhận ${cert.code}`}
                  className="cert-photo-card__img"
                  loading="lazy"
                />
                <div className="cert-photo-card__overlay">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <ZoomIn size={16} /> Phóng to ảnh
                  </span>
                </div>
                {cert.bloodGroup && <div className="cert-photo-card__badge">{cert.bloodGroup}</div>}
              </div>

              {/* Card body */}
              <div className="cert-photo-card__body">
                <div className="cert-photo-card__code">
                  <span>{cert.code}</span>
                  <span style={{ fontSize: '0.85rem', color: '#e11d48' }}>
                    {cert.volumeMl}ml
                  </span>
                </div>
                <div className="cert-photo-card__facility">{cert.facilityName}</div>
                {cert.holderName && <div className="cert-photo-card__facility">{cert.holderName}</div>}
                <div className="cert-photo-card__meta">
                  {cert.donationDate && <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                    <Calendar size={14} style={{ opacity: 0.8 }} />
                    Ngày hiến: {formatDdMmYyyy(cert.donationDate)}
                  </span>}
                </div>
                {cert.notes && (
                  <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '4px 0 0' }}>
                    {cert.notes}
                  </p>
                )}
              </div>

              {/* Action buttons */}
              <div className="cert-photo-card__actions">
                <button
                  type="button"
                  className="btn btn--secondary"
                  style={{ fontSize: '0.82rem', padding: '4px 10px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                  onClick={() => setActiveLightbox(cert)}
                >
                  <ZoomIn size={14} /> Xem ảnh lớn
                </button>
                <a
                  href={cert.imageUrl}
                  download={`giay-chung-nhan-${cert.code}.jpg`}
                  className="btn btn--secondary"
                  style={{ fontSize: '0.82rem', padding: '4px 10px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <Download size={14} /> Tải ảnh
                </a>
                <button
                  type="button"
                  className="btn btn--danger"
                  style={{ fontSize: '0.82rem', padding: '4px 10px', display: 'inline-flex', alignItems: 'center' }}
                  onClick={(e) => handleDeleteCertificate(cert.id, e)}
                  title="Xoá ảnh này"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Lightbox Zoom Modal */}
      {activeLightbox && (
        <div
          className="cert-lightbox-backdrop"
          onClick={() => setActiveLightbox(null)}
        >
          <div
            className="cert-lightbox-content"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={activeLightbox.imageUrl}
              alt={activeLightbox.code}
              className="cert-lightbox-img"
            />
          </div>
          <div className="cert-lightbox-toolbar">
            <span style={{ color: '#ffffff', fontWeight: 600, fontSize: '0.95rem' }}>
              {activeLightbox.code} · {activeLightbox.facilityName}
              {activeLightbox.donationDate && ` (${formatDdMmYyyy(activeLightbox.donationDate)})`}
            </span>
            <a
              href={activeLightbox.imageUrl}
              download={`chung-nhan-${activeLightbox.code}.jpg`}
              className="btn btn--primary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <Download size={16} />
              <span>Tải ảnh về máy</span>
            </a>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setActiveLightbox(null)}
            >
              Đóng
            </button>
          </div>
        </div>
      )}

      {/* Upload / Camera Modal */}
      {showUploadModal && (
        <div
          className="test-modal-backdrop"
          onClick={() => setShowUploadModal(false)}
        >
          <div
            className="test-modal-dialog cert-modal-dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <form onSubmit={handleSaveCertificate}>
              <div className="test-modal-body">
                <h2 className="test-modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
                  <Camera size={22} color="#e11d48" />
                  <span>Chụp hoặc tải ảnh giấy chứng nhận</span>
                </h2>

                {uploadError && (
                  <div
                    style={{
                      background: '#fee2e2',
                      border: '1px solid #f87171',
                      color: '#991b1b',
                      padding: '8px 12px',
                      borderRadius: '6px',
                      marginBottom: '14px',
                      fontSize: '0.88rem',
                    }}
                  >
                    {uploadError}
                  </div>
                )}

                {/* Dropzone / File input */}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  ref={fileInputRef}
                  style={{ display: 'none' }}
                  onChange={handleFileChange}
                />

                {filePreview ? (
                  <div style={{ textAlign: 'center', marginBottom: '16px' }}>
                    <img
                      src={filePreview}
                      alt="Xem trước ảnh chụp"
                      style={{
                        maxHeight: '220px',
                        maxWidth: '100%',
                        objectFit: 'contain',
                        borderRadius: '8px',
                        border: '1px solid #cbd5e1',
                      }}
                    />
                    <div style={{ marginTop: '8px' }}>
                      <button
                        type="button"
                        className="btn btn--secondary"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <RefreshCw size={15} />
                        <span>Chọn hoặc chụp ảnh khác</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className="cert-dropzone"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <div style={{ marginBottom: '8px', color: '#2563eb' }}>
                      <Camera size={44} strokeWidth={1.5} />
                    </div>
                    <p style={{ fontWeight: 600, color: '#1e3a8a', margin: '0 0 4px' }}>
                      Bấm vào đây để Chụp ảnh hoặc Tải ảnh giấy chứng nhận từ máy
                    </p>
                    <p style={{ fontSize: '0.82rem', color: '#64748b', margin: 0 }}>
                      Tải ảnh mặt trong của giấy chứng nhận: đủ bốn góc, không chói và rõ chữ. Hỗ trợ JPG, PNG, WebP.
                    </p>
                  </div>
                )}

                {/* Read the values from the photographed paper; do not invent defaults. */}
                <p className="workflow-muted">Họ tên, số giấy tờ và ngày sinh (nếu có) được điền sẵn từ tài khoản; bạn có thể sửa hoặc xóa. Địa chỉ cần nhập đúng theo giấy chứng nhận.</p>
                <div className="cert-form-grid">
                  <label className="cert-form-field">
                    <span>Giấy tờ tùy thân *</span>
                    <input type="text" className="form-input" placeholder="Số giấy tờ ghi trên giấy chứng nhận" value={formIdentity} onChange={(e) => setFormIdentity(e.target.value)} required />
                  </label>
                  <label className="cert-form-field">
                    <span>Họ và tên *</span>
                    <input type="text" className="form-input" placeholder="Họ tên ghi trên giấy chứng nhận" value={formName} onChange={(e) => setFormName(e.target.value)} required />
                  </label>
                  <label className="cert-form-field">
                    <span>Ngày sinh *</span>
                    <input type="date" className="form-input" value={formBirthDate} onChange={(e) => setFormBirthDate(e.target.value)} required />
                  </label>
                  <label className="cert-form-field">
                    <span>Địa chỉ *</span>
                    <input type="text" className="form-input" placeholder="Địa chỉ ghi trên giấy chứng nhận" value={formAddress} onChange={(e) => setFormAddress(e.target.value)} required />
                  </label>
                  <label className="cert-form-field">
                    <span>Cơ sở tiếp nhận máu *</span>
                    <input type="text" className="form-input" placeholder="Cơ sở ghi trên giấy chứng nhận" value={formFacility} onChange={(e) => setFormFacility(e.target.value)} required />
                  </label>
                  <label className="cert-form-field">
                    <span>Lượng máu đã hiến (ml) *</span>
                    <input type="number" className="form-input" min="1" max="1000" step="1" placeholder="Ví dụ: 250" value={formVolume} onChange={(e) => setFormVolume(e.target.value)} required />
                  </label>
                  <label className="cert-form-field">
                    <span>Số sêri *</span>
                    <input type="text" className="form-input" placeholder="Số sêri ở góc dưới giấy chứng nhận" value={formCode} onChange={(e) => setFormCode(e.target.value)} required />
                  </label>
                  <label className="cert-form-field">
                    <span>Ngày hiến máu (nếu có ghi)</span>
                    <input type="date" className="form-input" value={formDate} onChange={(e) => setFormDate(e.target.value)} />
                  </label>
                  <label className="cert-form-field">
                    <span>Nhóm máu (nếu có ghi)</span>
                    <select className="form-input" value={formBloodGroup} onChange={(e) => setFormBloodGroup(e.target.value)}>
                      <option value="">Chọn nếu có ghi trên giấy</option>
                      <option value="A Rh+">A Rh+</option>
                      <option value="A Rh-">A Rh-</option>
                      <option value="B Rh+">B Rh+</option>
                      <option value="B Rh-">B Rh-</option>
                      <option value="O Rh+">O Rh+</option>
                      <option value="O Rh-">O Rh-</option>
                      <option value="AB Rh+">AB Rh+</option>
                      <option value="AB Rh-">AB Rh-</option>
                    </select>
                  </label>
                </div>

                <div style={{ marginTop: '12px' }}>
                  <label style={{ display: 'block', fontSize: '0.84rem', fontWeight: 600, marginBottom: '4px' }}>
                    Ghi chú thêm (không bắt buộc)
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Ví dụ: Lần hiến máu thứ 4 tại trường..."
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                  />
                </div>
              </div>

              <div className="test-modal-footer">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setShowUploadModal(false)}
                  disabled={isUploading}
                >
                  Huỷ
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  style={{ marginLeft: '10px' }}
                  disabled={isUploading}
                >
                  {isUploading ? 'Đang lưu & tải ảnh lên...' : 'Lưu vào kho chứng nhận'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </WorkflowShell>
  );
}

/* ==========================================================================
   CertificateDetailPage: Physical Certificate Photo Inspector
   ========================================================================== */

export function CertificateDetailPage() {
  const { certificateId = '' } = useParams();
  const navigate = useNavigate();
  const { currentUser } = useAuth();
  const donorId = currentUser?.id ?? 'default';
  const storageKey = `blood_donor_physical_certs_${donorId}`;

  const [cert, setCert] = useState<PhysicalCertificateRecord | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) {
        const parsed = JSON.parse(stored) as PhysicalCertificateRecord[];
        const found = parsed.find((item) => item.id === certificateId);
        if (found) {
          setCert(found);
          setLoading(false);
          return;
        }
      }
    } catch {
      // Ignore
    }

    setCert(null);
    setLoading(false);
  }, [certificateId, storageKey]);

  return (
    <WorkflowShell
      title="Chi tiết giấy chứng nhận"
      back="/donor/certificates"
      backLabel="Kho chứng nhận"
    >
      {loading ? <p role="status">Đang tải giấy chứng nhận...</p> : cert ? (
        <div style={{ maxWidth: '840px', margin: '0 auto' }}>
          <div className="history-panel-card" style={{ textAlign: 'center', marginBottom: '20px' }}>
            <img
              src={cert.imageUrl}
              alt={cert.code}
              style={{
                maxWidth: '100%',
                maxHeight: '480px',
                objectFit: 'contain',
                borderRadius: '8px',
                border: '1px solid #cbd5e1',
                boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
              }}
            />
          </div>

          <div className="history-panel-card">
            <h2 className="history-panel-card__title">Thông tin giấy chứng nhận</h2>
            <div className="zebra-table-list">
              <div className="zebra-table-row">
                <span className="zebra-table-label">Số sêri:</span>
                <span className="zebra-table-value">{cert.code}</span>
              </div>
              <div className="zebra-table-row">
                <span className="zebra-table-label">Giấy tờ tùy thân:</span>
                <span className="zebra-table-value">{cert.identityNumber || 'Chưa ghi'}</span>
              </div>
              <div className="zebra-table-row">
                <span className="zebra-table-label">Họ và tên:</span>
                <span className="zebra-table-value">{cert.holderName || 'Chưa ghi'}</span>
              </div>
              <div className="zebra-table-row">
                <span className="zebra-table-label">Ngày sinh:</span>
                <span className="zebra-table-value">{cert.birthDate ? formatDdMmYyyy(cert.birthDate) : 'Chưa ghi'}</span>
              </div>
              <div className="zebra-table-row">
                <span className="zebra-table-label">Địa chỉ:</span>
                <span className="zebra-table-value">{cert.address || 'Chưa ghi'}</span>
              </div>
              <div className="zebra-table-row">
                <span className="zebra-table-label">Cơ sở tiếp nhận máu:</span>
                <span className="zebra-table-value">{cert.facilityName}</span>
              </div>
              <div className="zebra-table-row">
                <span className="zebra-table-label">Ngày hiến máu:</span>
                <span className="zebra-table-value">{cert.donationDate ? formatDdMmYyyy(cert.donationDate) : 'Chưa ghi'}</span>
              </div>
              <div className="zebra-table-row">
                <span className="zebra-table-label">Lượng máu đã hiến:</span>
                <span className="zebra-table-value">{cert.volumeMl}ml</span>
              </div>
              <div className="zebra-table-row">
                <span className="zebra-table-label">Nhóm máu:</span>
                <span className="zebra-table-value">{cert.bloodGroup || 'Chưa ghi'}</span>
              </div>
              {cert.notes && (
                <div className="zebra-table-row">
                  <span className="zebra-table-label">Ghi chú:</span>
                  <span className="zebra-table-value">{cert.notes}</span>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', marginTop: '24px' }}>
              <a
                href={cert.imageUrl}
                download={`giay-chung-nhan-${cert.code}.jpg`}
                className="btn btn--primary"
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Download size={16} />
                <span>Tải ảnh về máy</span>
              </a>
              <Button variant="secondary" onClick={() => window.print()}>
                In trang này
              </Button>
              <Button variant="secondary" onClick={() => navigate('/donor/certificates')}>
                Quay về kho chứng nhận
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <p className="workflow-empty">Không tìm thấy giấy chứng nhận này.</p>
      )}
    </WorkflowShell>
  );
}
