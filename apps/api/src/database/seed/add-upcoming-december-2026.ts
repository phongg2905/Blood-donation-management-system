import { database } from '../../config/database';
import { upcomingDecemberCampaigns } from './upcoming-december-2026';

const staff = [
  { email: 'donation-staff.demo@example.local', assignment: 'CHECK_IN' as const },
  { email: 'donation-staff-2.demo@example.local', assignment: 'SCREENING' as const },
  { email: 'donation-staff-3.demo@example.local', assignment: 'COLLECTION' as const },
];

async function main() {
  const users = await database.user.findMany({
    where: { email: { in: staff.map((person) => person.email) }, isActive: true },
    select: { id: true, email: true },
  });
  if (users.length !== staff.length) {
    throw new Error('Thiếu tài khoản nhân viên mẫu để phân công các đợt hiến.');
  }

  for (const spec of upcomingDecemberCampaigns) {
    const date = spec.startsAt.toISOString().slice(0, 10);
    const dayStart = new Date(`${date}T00:00:00+07:00`);
    const nextDay = new Date(dayStart.getTime() + 24 * 60 * 60 * 1000);
    const existing = await database.donationCampaign.findMany({
      where: { startsAt: { gte: dayStart, lt: nextDay } },
      select: { name: true, startsAt: true, status: true },
    });
    if (existing.length > 0) {
      if (existing.length !== 1 || existing[0]!.name !== spec.name ||
          existing[0]!.startsAt.getTime() !== spec.startsAt.getTime() ||
          existing[0]!.status !== 'OPEN') {
        throw new Error(`Ngày ${date} đã có đợt hiến khác hoặc trùng lịch.`);
      }
      console.info(`Đã có đợt hiến ngày ${date}: ${spec.name}`);
      continue;
    }

    const conflictingStaff = await database.campaignStaff.findFirst({
      where: {
        userId: { in: users.map((user) => user.id) },
        campaign: {
          startsAt: { lt: spec.endsAt },
          endsAt: { gt: spec.startsAt },
          status: { not: 'CANCELLED' },
        },
      },
    });
    if (conflictingStaff) {
      throw new Error(`Nhân viên mẫu đã được phân công vào đợt khác ngày ${date}.`);
    }

    const slotRanges = [
      ['07:30', '09:30', 40],
      ['09:30', '11:30', 40],
      ['13:00', '15:00', 40],
      ['15:00', '16:30', 40],
    ] as const;

    await database.$transaction(async (tx) => {
      const campaign = await tx.donationCampaign.create({
        data: {
          name: spec.name,
          location: spec.location,
          organizerName: spec.organizerName,
          contactPhone: spec.contactPhone,
          description: spec.description,
          status: spec.status,
          startsAt: spec.startsAt,
          endsAt: spec.endsAt,
          registrationOpensAt: spec.registrationOpensAt,
          registrationClosesAt: spec.registrationClosesAt,
          targetDonors: spec.targetDonors,
          targetBloodVolumeMl: spec.targetBloodVolumeMl,
        },
      });
      await tx.campaignTimeSlot.createMany({
        data: slotRanges.map(([start, end, capacity]) => ({
          campaignId: campaign.id,
          label: `Ca hiến ${start} - ${end}`,
          startsAt: new Date(`${date}T${start}:00+07:00`),
          endsAt: new Date(`${date}T${end}:00+07:00`),
          capacity,
          isActive: true,
        })),
      });
      await tx.campaignStaff.createMany({
        data: staff.map((person) => ({
          campaignId: campaign.id,
          userId: users.find((user) => user.email === person.email)!.id,
          assignment: person.assignment,
        })),
      });
    });
    console.info(`Đã thêm đợt hiến ngày ${date}: ${spec.name}`);
  }
}

main()
  .catch((error) => {
    console.error('Không thể thêm đợt hiến tháng 12:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await database.$disconnect();
  });
