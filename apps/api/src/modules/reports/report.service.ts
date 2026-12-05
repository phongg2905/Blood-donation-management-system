import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { parseDomain } from '../../common/helpers/domain-validation';
import { database } from '../../config/database';

const querySchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  campaignId: z.string().uuid().optional(),
});

export const reportService = {
  async donations(query: unknown) {
    const filter = parseDomain(querySchema, query);
    const from = filter.from
      ? Prisma.sql`AND d."donatedAt" >= ${filter.from}`
      : Prisma.empty;
    const to = filter.to
      ? Prisma.sql`AND d."donatedAt" <= ${filter.to}`
      : Prisma.empty;
    const matchingCampaign = filter.campaignId
      ? Prisma.sql`AND r."campaignId" = ${filter.campaignId}::uuid`
      : Prisma.empty;
    const selectedCampaign = filter.campaignId
      ? Prisma.sql`WHERE c."id" = ${filter.campaignId}::uuid`
      : Prisma.empty;

    // Aggregate in PostgreSQL. The API receives one row per campaign rather
    // than every completed donation and its nested relations.
    const result = await database.$queryRaw<Array<{
      campaignId: string;
      campaignName: string;
      donations: number;
      volumeMl: number;
      uniqueDonors: number;
      totalDonations: number;
      totalVolumeMl: number;
      totalUniqueDonors: number;
    }>>(Prisma.sql`
      WITH matching AS (
        SELECT d."id", d."volumeMl", r."donorId", r."campaignId"
        FROM "Donation" d
        JOIN "Screening" s ON s."id" = d."screeningId"
        JOIN "CheckIn" ci ON ci."id" = s."checkInId"
        JOIN "Registration" r ON r."id" = ci."registrationId"
        WHERE d."status" = 'COMPLETED' ${from} ${to} ${matchingCampaign}
      ), totals AS (
        SELECT COUNT(*)::int AS "totalDonations",
          COALESCE(SUM("volumeMl"), 0)::int AS "totalVolumeMl",
          COUNT(DISTINCT "donorId")::int AS "totalUniqueDonors"
        FROM matching
      ), campaign_stats AS (
        SELECT "campaignId", COUNT(*)::int AS donations,
          COALESCE(SUM("volumeMl"), 0)::int AS "volumeMl",
          COUNT(DISTINCT "donorId")::int AS "uniqueDonors"
        FROM matching GROUP BY "campaignId"
      )
      SELECT c."id" AS "campaignId", c."name" AS "campaignName",
        COALESCE(s.donations, 0)::int AS donations,
        COALESCE(s."volumeMl", 0)::int AS "volumeMl",
        COALESCE(s."uniqueDonors", 0)::int AS "uniqueDonors",
        t."totalDonations", t."totalVolumeMl", t."totalUniqueDonors"
      FROM "DonationCampaign" c
      LEFT JOIN campaign_stats s ON s."campaignId" = c."id"
      CROSS JOIN totals t
      ${selectedCampaign}
      ORDER BY c."name" ASC
    `);
    const rows = result.map((item) => ({
      campaignId: item.campaignId,
      campaignName: item.campaignName,
      donations: item.donations,
      units: item.donations,
      volumeMl: item.volumeMl,
      uniqueDonors: item.uniqueDonors,
    }));
    const totalDonations = result[0]?.totalDonations ?? 0;
    const totalVolumeMl = result[0]?.totalVolumeMl ?? 0;
    return {
      rows,
      totals: {
        donations: totalDonations,
        units: totalDonations,
        volumeMl: totalVolumeMl,
        uniqueDonors: result[0]?.totalUniqueDonors ?? 0,
      },
      totalDonations,
      totalVolumeMl,
    };
  },

  async overview() {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    const [
      totalDonors,
      completedDonations,
      todayRegistrations,
      acceptedBags,
      recentLogs,
    ] = await Promise.all([
      database.donorProfile.count(),
      database.donation.findMany({
        where: { status: 'COMPLETED' },
        select: { volumeMl: true, donatedAt: true },
      }),
      database.registration.findMany({
        where: {
          timeSlot: {
            startsAt: { gte: startOfDay, lte: endOfDay },
          },
        },
        select: { status: true },
      }),
      database.bloodBag.findMany({
        where: { status: 'ACCEPTED' },
        select: { bloodType: true, volumeMl: true },
      }),
      database.auditLog.findMany({
        take: 5,
        orderBy: { createdAt: 'desc' },
        include: { actor: { select: { fullName: true, email: true } } },
      }),
    ]);

    const totalDonations = completedDonations.length;
    const totalVolumeMl = completedDonations.reduce(
      (sum: number, d: { volumeMl: number | null }) => sum + (d.volumeMl ?? 0),
      0,
    );
    const todayAppointments = todayRegistrations.length;
    const todayCheckedIn = todayRegistrations.filter(
      (r: { status: string }) => r.status === 'COMPLETED' || r.status === 'CONFIRMED',
    ).length;

    const ALL_BLOOD_TYPES = [
      'A_POSITIVE',
      'A_NEGATIVE',
      'B_POSITIVE',
      'B_NEGATIVE',
      'AB_POSITIVE',
      'AB_NEGATIVE',
      'O_POSITIVE',
      'O_NEGATIVE',
    ] as const;

    const BLOOD_TYPE_LABELS: Record<string, string> = {
      A_POSITIVE: 'A+',
      A_NEGATIVE: 'A-',
      B_POSITIVE: 'B+',
      B_NEGATIVE: 'B-',
      AB_POSITIVE: 'AB+',
      AB_NEGATIVE: 'AB-',
      O_POSITIVE: 'O+',
      O_NEGATIVE: 'O-',
    };

    const bagCountMap = new Map<string, { units: number; volumeMl: number }>();
    for (const bt of ALL_BLOOD_TYPES) {
      bagCountMap.set(bt, { units: 0, volumeMl: 0 });
    }
    for (const bag of acceptedBags) {
      if (bag.bloodType) {
        const item = bagCountMap.get(bag.bloodType);
        if (item) {
          item.units += 1;
          item.volumeMl += bag.volumeMl ?? 0;
        }
      }
    }

    const inventory = ALL_BLOOD_TYPES.map((bt) => {
      const data = bagCountMap.get(bt) ?? { units: 0, volumeMl: 0 };
      const targetUnits = 50;
      const percentage = Math.min(
        100,
        Math.round((data.units / targetUnits) * 100),
      );
      let status: 'safe' | 'warning' | 'critical' | 'purple' = 'safe';
      if (percentage < 25) status = 'critical';
      else if (percentage < 55) status = 'warning';
      else if (bt.includes('NEGATIVE')) status = 'purple';

      return {
        bloodType: bt,
        label: BLOOD_TYPE_LABELS[bt] || bt,
        units: data.units,
        volumeMl: data.volumeMl,
        percentage,
        status,
      };
    });

    const monthlyTrend: { month: string; donations: number; volumeMl: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const nextD = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      const mDonations = completedDonations.filter((cd: { donatedAt: Date | null; volumeMl: number | null }) => {
        if (!cd.donatedAt) return false;
        const dt = new Date(cd.donatedAt);
        return dt >= d && dt < nextD;
      });
      monthlyTrend.push({
        month: `T${d.getMonth() + 1}`,
        donations: mDonations.length,
        volumeMl: mDonations.reduce((sum: number, item: { volumeMl: number | null }) => sum + (item.volumeMl ?? 0), 0),
      });
    }

    const recentActivities = recentLogs.map((log: {
      id: string;
      action: string;
      entityType: string;
      createdAt: Date;
      actor: { fullName: string | null; email: string } | null;
    }) => ({
      id: log.id,
      action: log.action,
      entityType: log.entityType,
      createdAt: log.createdAt.toISOString(),
      actor: log.actor?.fullName || log.actor?.email || 'Hệ thống',
    }));

    return {
      kpi: {
        totalDonors,
        totalDonations,
        totalVolumeMl,
        todayAppointments,
        todayCheckedIn,
        safeInventoryDays: Math.max(1, Math.round(acceptedBags.length / 8)),
      },
      inventory,
      monthlyTrend,
      recentActivities,
    };
  },
};
