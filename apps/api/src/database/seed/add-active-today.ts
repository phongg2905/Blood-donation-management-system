import { database } from '../../config/database';

const TIME_ZONE = 'Asia/Ho_Chi_Minh';
const SLOT_MINUTES = 60;
const SLOT_CAPACITY = 20;
const staff = [
  { email: 'donation-staff.demo@example.local', assignment: 'CHECK_IN' as const },
  { email: 'donation-staff-2.demo@example.local', assignment: 'SCREENING' as const },
  { email: 'donation-staff-3.demo@example.local', assignment: 'COLLECTION' as const },
];

function vietnamDate(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const value = (type: string) => parts.find((part) => part.type === type)!.value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function vietnamTime(value: Date): string {
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(value);
}

async function main() {
  const now = new Date();
  const date = vietnamDate(now);
  const startsAt = new Date(`${date}T16:00:00+07:00`);
  const endsAt = new Date(`${date}T21:00:00+07:00`);
  const dayStart = new Date(`${date}T00:00:00+07:00`);
  const nextDay = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
  const name = `Hiến máu chiều tối ${date} - Trung tâm Hiến Máu Nhân Đạo`;

  if (now < startsAt || now >= endsAt) {
    throw new Error('Chỉ tạo đợt khi đang trong khung giờ 16:00–21:00 (giờ Việt Nam).');
  }

  const existing = await database.donationCampaign.findMany({
    where: { startsAt: { gte: dayStart, lt: nextDay } },
    select: { name: true },
  });
  if (existing.length > 0) {
    if (existing.length === 1 && existing[0]!.name === name) {
      console.info(`Đợt hiến hôm nay đã tồn tại: ${name}`);
      return;
    }
    throw new Error('Hôm nay đã có đợt hiến khác; cần kiểm tra lịch trước khi thêm.');
  }

  // Allow at least ten minutes to register before the first available slot.
  const halfHourMs = 30 * 60 * 1000;
  const firstSlotMs = Math.ceil((now.getTime() + 10 * 60 * 1000) / halfHourMs) * halfHourMs;
  const slots: Array<{ startsAt: Date; endsAt: Date; label: string; capacity: number }> = [];
  for (let slotStartMs = firstSlotMs; slotStartMs < endsAt.getTime(); slotStartMs += SLOT_MINUTES * 60 * 1000) {
    const slotStart = new Date(slotStartMs);
    const slotEnd = new Date(Math.min(slotStartMs + SLOT_MINUTES * 60 * 1000, endsAt.getTime()));
    slots.push({
      startsAt: slotStart,
      endsAt: slotEnd,
      label: `Ca hiến ${vietnamTime(slotStart)} - ${vietnamTime(slotEnd)}`,
      capacity: SLOT_CAPACITY,
    });
  }
  if (slots.length === 0 || slots[0]!.startsAt <= now) {
    throw new Error('Không còn khung giờ hiến trong ngày để mở đợt.');
  }

  const users = await database.user.findMany({
    where: { email: { in: staff.map((person) => person.email) }, isActive: true },
    select: { id: true, email: true },
  });
  if (users.length !== staff.length) {
    throw new Error('Thiếu tài khoản nhân viên mẫu để vận hành đợt hiến.');
  }
  const staffConflict = await database.campaignStaff.findFirst({
    where: {
      userId: { in: users.map((user) => user.id) },
      campaign: {
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
        status: { not: 'CANCELLED' },
      },
    },
  });
  if (staffConflict) {
    throw new Error('Nhân viên mẫu đã được phân công vào đợt hiến khác cùng giờ.');
  }

  const campaign = await database.$transaction(async (tx) => {
    const created = await tx.donationCampaign.create({
      data: {
        name,
        location: 'Trung tâm Hiến Máu Nhân Đạo TP.HCM - 106 Thiên Phước, Tân Bình, TP.HCM',
        organizerName: 'Hội Chữ Thập Đỏ TP. Hồ Chí Minh',
        contactPhone: '02838685507',
        description: 'Đợt hiến máu chiều tối; chỉ các ca còn thời gian trong hôm nay được mở để đăng ký.',
        status: 'OPEN',
        startsAt,
        endsAt,
        registrationOpensAt: new Date(`${date}T15:00:00+07:00`),
        registrationClosesAt: null,
        targetDonors: slots.length * SLOT_CAPACITY,
        targetBloodVolumeMl: slots.length * SLOT_CAPACITY * 350,
      },
    });
    await tx.campaignTimeSlot.createMany({
      data: slots.map((slot) => ({ ...slot, campaignId: created.id, isActive: true })),
    });
    await tx.campaignStaff.createMany({
      data: staff.map((person) => ({
        campaignId: created.id,
        userId: users.find((user) => user.email === person.email)!.id,
        assignment: person.assignment,
      })),
    });
    return created;
  });

  console.info(`Đã tạo đợt hiến ${campaign.id} ngày ${date}, ${vietnamTime(startsAt)}–${vietnamTime(endsAt)}.`);
  console.info(`Các ca còn đăng ký được: ${slots.map((slot) => slot.label).join(', ')}.`);
}

main()
  .catch((error) => {
    console.error('Không thể tạo đợt hiến đang diễn ra:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await database.$disconnect();
  });
