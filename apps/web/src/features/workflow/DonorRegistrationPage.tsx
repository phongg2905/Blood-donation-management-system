import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, Checkbox } from '@/components/ui';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useCampaignRepository } from '@/features/campaigns/repository';
import { Feedback, QueryState } from '@/features/campaigns/components';
import { STATUS_LABELS } from '@/features/campaigns/domain';
import type { Campaign, TimeSlot } from '@/features/campaigns/types';
import {
  HEALTH_QUESTIONS,
  HEALTH_QUESTION_GROUPS,
  REGISTRATION_STATUS_LABELS,
  formatHealthAnswer,
  formatDate,
  formatSlotRange,
  hasTimeSlotEnded,
  validateHealthDeclaration,
  type FieldErrors,
} from './domain';
import { useWorkflowMutation, useWorkflowQuery } from './hooks';
import { useWorkflowRepository } from './repository';
import {
  DetailList,
  Stepper,
  type StepDefinition,
} from './components';
import type { DonorRegistration, HealthAnswers } from './types';

const STEPS: readonly StepDefinition[] = [
  { id: 'campaign', label: 'Chọn đợt hiến' },
  { id: 'slot', label: 'Chọn khung giờ' },
  { id: 'health', label: 'Khai báo sức khỏe' },
  { id: 'review', label: 'Xem lại' },
  { id: 'done', label: 'Hoàn tất' },
];

export function DonorRegistrationPage() {
  const campaignRepository = useCampaignRepository();
  const workflow = useWorkflowRepository();
  const { currentUser } = useAuth();
  const mutation = useWorkflowMutation();

  const [step, setStep] = useState(0);
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [slot, setSlot] = useState<TimeSlot | null>(null);
  const [answers, setAnswers] = useState<HealthAnswers>({});
  const [confirmed, setConfirmed] = useState(false);
  const [healthErrors, setHealthErrors] = useState<FieldErrors>({});
  const [created, setCreated] = useState<DonorRegistration | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [params, setParams] = useSearchParams();
  const preselectId = params.get('campaign');
  const preselectApplied = useRef(false);
  const [preselectMissing, setPreselectMissing] = useState(false);

  const campaigns = useWorkflowQuery('open-campaigns', () =>
    campaignRepository.list({ status: 'OPEN', page: 1, limit: 50 }),
  );
  const slotData = useWorkflowQuery(
    `slots:${campaign?.id ?? ''}`,
    async () => {
      if (!campaign)
        return {
          slots: [] as TimeSlot[],
          counts: {} as Record<string, number>,
        };
      const slots = await campaignRepository.slots(campaign.id);
      const counts: Record<string, number> = {};
      for (const s of slots) {
        if (typeof s.occupied === 'number') {
          counts[s.id] = s.occupied;
        }
      }
      return { slots, counts };
    },
    Boolean(campaign),
  );

  // Refresh the available state at the next slot end, even if the page is idle.
  useEffect(() => {
    if (step === 4) return;
    const futureEnds = [
      ...(slotData.data?.slots.map((item) => Date.parse(item.endsAt)) ?? []),
      ...(slot ? [Date.parse(slot.endsAt)] : []),
    ].filter((end) => end > nowMs);
    if (futureEnds.length === 0) return;
    const nextEnd = Math.min(...futureEnds);
    const timer = window.setTimeout(
      () => setNowMs(Date.now()),
      Math.min(2_147_483_647, Math.max(1, nextEnd - Date.now() + 1)),
    );
    return () => window.clearTimeout(timer);
  }, [nowMs, slot, slotData.data, step]);

  // A donor reaches this screen from a campaign card
  // (`/donor/register?campaign=<id>`). Apply that choice once when the open
  // campaigns arrive, then hand control to the wizard so the preselect never
  // fights the user's own selection.
  useEffect(() => {
    if (preselectApplied.current || !preselectId || !campaigns.data) return;
    preselectApplied.current = true;
    const match = campaigns.data.items.find((item) => item.id === preselectId);
    if (match) {
      setCampaign(match);
      setSlot(null);
      setStep(1);
    } else {
      setPreselectMissing(true);
    }
  }, [campaigns.data, preselectId]);

  const donorId = currentUser?.id ?? '';
  const donorName = currentUser?.fullName ?? '';

  /** Drops `?campaign=` so the URL stops advertising a choice already applied. */
  function clearPreselect() {
    if (!params.has('campaign')) return;
    const next = new URLSearchParams(params);
    next.delete('campaign');
    setParams(next, { replace: true });
  }

  function selectCampaign(next: Campaign) {
    setCampaign(next);
    setSlot(null);
    setPreselectMissing(false);
    setStep(1);
    clearPreselect();
  }

  function submitHealth() {
    const nextAnswers = { ...answers };
    if (nextAnswers.ILLNESS_LAST_WEEK !== true && nextAnswers.MEDICATION_LAST_WEEK !== true)
      delete nextAnswers.LAST_WEEK_DETAILS;
    if (nextAnswers.DONATION_COUNT === 0) delete nextAnswers.LAST_DONATION_DATE;
    const errors = validateHealthDeclaration(nextAnswers, confirmed);
    setHealthErrors(errors);
    if (Object.keys(errors).length === 0) {
      setAnswers(nextAnswers);
      setStep(3);
    }
  }

  function confirm() {
    if (!campaign || !slot) return;
    if (hasTimeSlotEnded(slot.endsAt)) {
      setNowMs(Date.now());
      return;
    }
    void mutation.run(
      () =>
        workflow.register({
          donorId,
          donorName,
          donorPhone: currentUser?.phone ?? null,
          campaign: {
            id: campaign.id,
            name: campaign.name,
            location: campaign.location,
            startsAt: campaign.startsAt,
            endsAt: campaign.endsAt,
          },
          slot: { id: slot.id, startsAt: slot.startsAt, endsAt: slot.endsAt },
          health: { answers, confirmed },
        }),
      (registration) => {
        setCreated(registration);
        setStep(4);
      },
      'Đăng ký hiến máu thành công.',
    );
  }

  const selectedSlotEnded = slot ? hasTimeSlotEnded(slot.endsAt, new Date(nowMs)) : false;

  return (
    <div className="workflow-page">
      <header className="workflow-heading">
        <div className="workflow-heading__row">
          <h1>Đặt lịch hiến máu của bạn</h1>
        </div>
      </header>
      <Stepper steps={STEPS} current={step} />

      {step === 0 && (
        <section className="workflow-card" aria-labelledby="step-campaign">
          <h2 id="step-campaign">Bước 1 · Chọn đợt hiến máu</h2>
          <QueryState {...campaigns} variant="list" count={3} />
          {preselectMissing && (
            <p className="workflow-empty" role="status">
              Đợt hiến máu bạn chọn hiện không mở đăng ký. Hãy chọn một đợt khác
              bên dưới.
            </p>
          )}
          {campaigns.data && campaigns.data.items.length === 0 && (
            <p className="workflow-empty">
              Hiện chưa có đợt hiến máu nào đang mở đăng ký.
            </p>
          )}
          <ul className="workflow-list">
            {campaigns.data?.items.map((item) => (
              <li key={item.id} className="workflow-list__item">
                <div>
                  <h3>{item.name}</h3>
                  <p className="workflow-muted">{item.location}</p>
                  <p className="workflow-muted">
                    {formatDate(item.startsAt)} → {formatDate(item.endsAt)}
                  </p>
                </div>
                <div className="workflow-list__side">
                  <span className="pill pill--success">
                    {STATUS_LABELS[item.status]}
                  </span>
                  <Button onClick={() => selectCampaign(item)}>
                    Chọn đợt này
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {step === 1 && campaign && (
        <section className="workflow-card" aria-labelledby="step-slot">
          <h2 id="step-slot">Bước 2 · Chọn khung giờ</h2>
          <p className="workflow-muted">
            {campaign.name} · {campaign.location}
          </p>
          <QueryState {...slotData} variant="list" count={3} />
          {slotData.data && slotData.data.slots.length === 0 && (
            <p className="workflow-empty">
              Đợt hiến này chưa có khung giờ khả dụng.
            </p>
          )}
          <ul className="workflow-list">
            {slotData.data?.slots
              .filter((item) => item.isActive)
              .map((item) => {
                const isEnded = hasTimeSlotEnded(item.endsAt, new Date(nowMs));
                const registered = item.occupied ?? slotData.data?.counts[item.id] ?? 0;
                const remaining = Math.max(item.capacity - registered, 0);
                const full = remaining === 0;
                const isUnavailable = isEnded || full;
                return (
                  <li key={item.id} className="workflow-list__item">
                    <div>
                      <h3>{formatSlotRange(item.startsAt, item.endsAt)}</h3>
                      <p className="workflow-muted">
                        Sức chứa {item.capacity} · đã đăng ký {registered} · còn{' '}
                        {remaining}
                      </p>
                    </div>
                    <div className="workflow-list__side">
                      <span
                        className={`pill pill--${isEnded ? 'neutral' : full ? 'danger' : 'info'}`}
                      >
                        {isEnded ? 'Đã kết thúc' : full ? 'Hết chỗ' : 'Còn chỗ'}
                      </span>
                      <Button
                        disabled={isUnavailable}
                        onClick={() => {
                          setSlot(item);
                          setStep(2);
                        }}
                      >
                        {isEnded ? 'Đã kết thúc' : full ? 'Hết chỗ' : 'Chọn khung giờ'}
                      </Button>
                    </div>
                  </li>
                );
              })}
          </ul>
          <div className="workflow-actions">
            <Button
              variant="secondary"
              onClick={() => {
                setStep(0);
                setCampaign(null);
                setSlot(null);
                clearPreselect();
              }}
            >
              Đổi đợt hiến
            </Button>
          </div>
        </section>
      )}

      {step === 2 && (
        <section className="workflow-card" aria-labelledby="step-health">
          <h2 id="step-health">Bước 3 · Khai báo sức khỏe</h2>
          <p className="workflow-muted">
            Bảng hỏi dựa trên Phần II, Phụ lục 2 Thông tư 26/2013/TT-BYT.
            Vui lòng trả lời từng mục; bác sĩ sẽ khám và kết luận tại điểm hiến máu.
            {' '}<a href="https://binhchanhhospital.vn/Images/Content/26.2013.TT.BYT%20-huong%20dan%20hoat%20dong%20truyen%20mau.pdf#page=54" target="_blank" rel="noopener noreferrer">Xem mẫu của Bộ Y tế</a>.
          </p>
          <div className="workflow-questions">
            {HEALTH_QUESTION_GROUPS.map((group) => (
              <section key={group} aria-label={group}>
                <h3>{group}</h3>
                {group === 'Tiền sử bệnh' && <p className="workflow-muted">Nếu đã từng mắc, hãy chọn Có để bác sĩ trao đổi thêm.</p>}
                {HEALTH_QUESTIONS.filter((question) => question.group === group).map((question) => (
              <fieldset key={question.code} className="workflow-question">
                <legend>{question.label}</legend>
                <div className="workflow-choice">
                  <label>
                    <input
                      type="radio"
                      name={question.code}
                      checked={answers[question.code] === false}
                      onChange={() =>
                        setAnswers((prev) => ({
                          ...prev,
                          [question.code]: false,
                        }))
                      }
                    />
                    Không
                  </label>
                  <label>
                    <input
                      type="radio"
                      name={question.code}
                      checked={answers[question.code] === true}
                      onChange={() =>
                        setAnswers((prev) => ({
                          ...prev,
                          [question.code]: true,
                        }))
                      }
                    />
                    Có
                  </label>
                </div>
                {healthErrors[question.code] && (
                  <p className="field__error">{healthErrors[question.code]}</p>
                )}
              </fieldset>
                ))}
                {group === 'Công việc và lần hiến trước' && (
                  <div className="workflow-question">
                    <label htmlFor="donation-count">Số lần bạn đã hiến máu *</label>
                    <input
                      id="donation-count"
                      type="number"
                      min="0"
                      step="1"
                      value={typeof answers.DONATION_COUNT === 'number' ? answers.DONATION_COUNT : ''}
                      onChange={(event) => setAnswers((prev) => ({
                        ...prev,
                        DONATION_COUNT: event.target.value === '' ? '' : Number(event.target.value),
                        ...(event.target.value === '0' ? { LAST_DONATION_DATE: '' } : {}),
                      }))}
                    />
                    {healthErrors.DONATION_COUNT && <p className="field__error">{healthErrors.DONATION_COUNT}</p>}
                    {typeof answers.DONATION_COUNT === 'number' && answers.DONATION_COUNT > 0 && (
                      <>
                        <label htmlFor="last-donation-date">Ngày hiến máu gần nhất *</label>
                        <input
                          id="last-donation-date"
                          type="date"
                          max={new Date().toISOString().slice(0, 10)}
                          value={typeof answers.LAST_DONATION_DATE === 'string' ? answers.LAST_DONATION_DATE : ''}
                          onChange={(event) => setAnswers((prev) => ({ ...prev, LAST_DONATION_DATE: event.target.value }))}
                        />
                        {healthErrors.LAST_DONATION_DATE && <p className="field__error">{healthErrors.LAST_DONATION_DATE}</p>}
                      </>
                    )}
                  </div>
                )}
                {group === 'Trong tuần gần nhất' &&
                  (answers.ILLNESS_LAST_WEEK === true || answers.MEDICATION_LAST_WEEK === true) && (
                    <div className="workflow-question">
                      <label htmlFor="last-week-details">Ghi rõ bệnh, triệu chứng hoặc thuốc đang dùng *</label>
                      <textarea
                        id="last-week-details"
                        rows={3}
                        value={typeof answers.LAST_WEEK_DETAILS === 'string' ? answers.LAST_WEEK_DETAILS : ''}
                        onChange={(event) => setAnswers((prev) => ({ ...prev, LAST_WEEK_DETAILS: event.target.value }))}
                      />
                      {healthErrors.LAST_WEEK_DETAILS && <p className="field__error">{healthErrors.LAST_WEEK_DETAILS}</p>}
                    </div>
                  )}
              </section>
            ))}
          </div>
          <div className="workflow-question">
            <label htmlFor="medical-notes">Thông tin sức khỏe khác muốn báo cho bác sĩ (nếu có)</label>
            <textarea
              id="medical-notes"
              rows={3}
              maxLength={1000}
              value={typeof answers.MEDICAL_NOTES === 'string' ? answers.MEDICAL_NOTES : ''}
              onChange={(event) => setAnswers((prev) => ({ ...prev, MEDICAL_NOTES: event.target.value }))}
            />
            {healthErrors.MEDICAL_NOTES && <p className="field__error">{healthErrors.MEDICAL_NOTES}</p>}
          </div>
          <Checkbox
            id="health-confirm"
            checked={confirmed}
            error={healthErrors.confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
          >
            Tôi đã hiểu và trả lời trung thực, hiện cảm thấy đủ khỏe để tự nguyện hiến máu. Tôi sẽ không hiến nếu tự thấy có nguy cơ lây truyền bệnh và sẽ báo ngay cho cơ sở tiếp nhận nếu phát hiện nguy cơ sau khi hiến.
          </Checkbox>
          <div className="workflow-actions">
            <Button variant="secondary" onClick={() => setStep(1)}>
              Quay lại
            </Button>
            <Button onClick={submitHealth}>Tiếp tục</Button>
          </div>
        </section>
      )}

      {step === 3 && campaign && slot && (
        <section className="workflow-card" aria-labelledby="step-review">
          <h2 id="step-review">Bước 4 · Xem lại thông tin</h2>
          <DetailList
            items={[
              { label: 'Đợt hiến', value: campaign.name },
              { label: 'Địa điểm', value: campaign.location },
              { label: 'Ngày', value: formatDate(campaign.startsAt) },
              {
                label: 'Khung giờ',
                value: formatSlotRange(slot.startsAt, slot.endsAt),
              },
              { label: 'Người hiến', value: donorName },
              {
                label: 'Điện thoại',
                value: currentUser?.phone ?? 'Chưa cập nhật',
              },
            ]}
          />
          <h3>Khai báo sức khỏe</h3>
          <ul className="workflow-answers">
            {HEALTH_QUESTIONS.map((question) => (
              <li key={question.code}>
                <span>{question.label}</span>
                <strong>{formatHealthAnswer(answers[question.code])}</strong>
              </li>
            ))}
            <li><span>Số lần đã hiến máu</span><strong>{formatHealthAnswer(answers.DONATION_COUNT)}</strong></li>
            {typeof answers.DONATION_COUNT === 'number' && answers.DONATION_COUNT > 0 && (
              <li><span>Ngày hiến máu gần nhất</span><strong>{formatHealthAnswer(answers.LAST_DONATION_DATE)}</strong></li>
            )}
            {typeof answers.LAST_WEEK_DETAILS === 'string' && answers.LAST_WEEK_DETAILS.trim() && (
              <li><span>Bệnh, triệu chứng hoặc thuốc trong tuần gần nhất</span><strong>{answers.LAST_WEEK_DETAILS}</strong></li>
            )}
            {typeof answers.MEDICAL_NOTES === 'string' && answers.MEDICAL_NOTES.trim() && (
              <li><span>Thông tin bổ sung</span><strong>{answers.MEDICAL_NOTES}</strong></li>
            )}
          </ul>
          {selectedSlotEnded && (
            <p className="workflow-empty" role="alert">
              Khung giờ này đã kết thúc. Vui lòng quay lại chọn khung giờ khác.
            </p>
          )}
          <Feedback error={mutation.error} />
          <div className="workflow-actions">
            <Button variant="secondary" onClick={() => setStep(2)}>
              Quay lại sửa
            </Button>
            <Button isLoading={mutation.pending} disabled={selectedSlotEnded} onClick={confirm}>
              Xác nhận đăng ký
            </Button>
          </div>
        </section>
      )}

      {step === 4 && created && (
        <section className="workflow-card" aria-labelledby="step-done">
          <h2 id="step-done">Bước 5 · Đăng ký thành công</h2>
          <div>
            <p className="workflow-muted">Mã đăng ký của bạn</p>
            <p className="workflow-code">{created.code}</p>
            <DetailList
              items={[
                { label: 'Đợt hiến', value: created.campaignName },
                { label: 'Địa điểm', value: created.location },
                {
                  label: 'Khung giờ',
                  value: formatSlotRange(
                    created.slotStartsAt,
                    created.slotEndsAt,
                  ),
                },
                {
                  label: 'Trạng thái',
                  value: REGISTRATION_STATUS_LABELS[created.status],
                },
              ]}
            />
          </div>
          <div className="workflow-actions">
            <Link className="btn btn--secondary" to="/donor/history">
              Xem lịch sử hiến máu
            </Link>
            <Button
              onClick={() => {
                setStep(0);
                setCampaign(null);
                setSlot(null);
                setAnswers({});
                setConfirmed(false);
                setCreated(null);
              }}
            >
              Đăng ký đợt khác
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
