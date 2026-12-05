import { Prisma } from '@prisma/client';
import type { CampaignStatus } from '@blood/shared-types';
import { database } from '../../config/database';

export interface CampaignListFilter {
  search?: string | undefined;
  sort?: 'asc' | 'desc' | undefined;
  status?: CampaignStatus | 'UPCOMING' | undefined;
  excludeDraft?: boolean | undefined;
  from?: Date | undefined;
  to?: Date | undefined;
  skip: number;
  take: number;
}

function whereFromFilter(
  filter: Pick<
    CampaignListFilter,
    'status' | 'excludeDraft' | 'from' | 'to' | 'search'
  >,
  now: Date = new Date(),
): Prisma.DonationCampaignWhereInput {
  let statusCondition: Prisma.DonationCampaignWhereInput = {};

  if (filter.status === 'UPCOMING') {
    statusCondition = {
      status: 'OPEN',
      registrationOpensAt: { gt: now },
    };
  } else if (filter.status === 'OPEN') {
    statusCondition = {
      status: 'OPEN',
      AND: [
        {
          OR: [
            { registrationOpensAt: null },
            { registrationOpensAt: { lte: now } },
          ],
        },
        {
          OR: [
            { registrationClosesAt: null },
            { registrationClosesAt: { gt: now } },
          ],
        },
      ],
    };
  } else if (filter.status) {
    statusCondition = { status: filter.status };
  } else if (filter.excludeDraft) {
    statusCondition = { status: { notIn: ['DRAFT', 'CANCELLED'] } };
  }

  return {
    ...statusCondition,
    ...(filter.search
      ? {
          OR: [
            { name: { contains: filter.search, mode: 'insensitive' as const } },
            {
              location: {
                contains: filter.search,
                mode: 'insensitive' as const,
              },
            },
            {
              organizerName: {
                contains: filter.search,
                mode: 'insensitive' as const,
              },
            },
          ],
        }
      : {}),
    ...(filter.from
      ? {
          endsAt: { gte: filter.from },
        }
      : {}),
    ...(filter.to
      ? {
          startsAt: { lte: filter.to },
        }
      : {}),
  };
}

// Campaign status maintenance should not add two writes to every page read.
// One shared sweep per process keeps boundaries current without making nearby
// list/detail requests repeat the same updates.
const CAMPAIGN_SYNC_INTERVAL_MS = 15_000;
let nextCampaignSyncAt = 0;
let campaignSyncInFlight: Promise<void> | null = null;

export const campaignRepository = {
  /** No capacity-style contention here — a plain transaction is enough. */
  transaction: <T>(work: (tx: Prisma.TransactionClient) => Promise<T>) =>
    database.$transaction(work),

  async list(filter: CampaignListFilter) {
    const where = whereFromFilter(filter);
    const include = {
      staff: {
        select: { userId: true, assignment: true },
      },
      _count: {
        select: {
          registrations: {
            where: { status: { not: 'CANCELLED' } },
          },
        },
      },
    } as const;

    if (filter.status) {
      const [items, total] = await Promise.all([
        database.donationCampaign.findMany({
          where,
          include,
          skip: filter.skip,
          take: filter.take,
          orderBy: { startsAt: filter.sort ?? 'asc' },
        }),
        database.donationCampaign.count({ where }),
      ]);
      return { items, total };
    }

    const openWhere: Prisma.DonationCampaignWhereInput = {
      AND: [where, { status: 'OPEN' }],
    };
    const otherWhere: Prisma.DonationCampaignWhereInput = {
      AND: [where, { status: { not: 'OPEN' } }],
    };

    const firstPageOpen = filter.skip === 0
      ? database.donationCampaign.findMany({
          where: openWhere,
          include,
          take: filter.take,
          orderBy: { startsAt: filter.sort ?? 'asc' },
        })
      : Promise.resolve(null);

    const [openCount, otherCount, openItemsOnFirstPage] = await Promise.all([
      database.donationCampaign.count({
        where: openWhere,
      }),
      database.donationCampaign.count({
        where: otherWhere,
      }),
      firstPageOpen,
    ]);
    const total = openCount + otherCount;

    if (openItemsOnFirstPage) {
      const items = [...openItemsOnFirstPage];
      if (items.length < filter.take) {
        const otherItems = await database.donationCampaign.findMany({
          where: otherWhere,
          include,
          take: filter.take - items.length,
          orderBy: { startsAt: filter.sort ?? 'asc' },
        });
        items.push(...otherItems);
      }
      return { items, total };
    }

    let items: Prisma.DonationCampaignGetPayload<{
      include: typeof include;
    }>[] = [];
    if (filter.skip < openCount) {
      const openTake = Math.min(filter.take, openCount - filter.skip);
      const openItems = await database.donationCampaign.findMany({
        where: openWhere,
        include,
        skip: filter.skip,
        take: openTake,
        orderBy: { startsAt: filter.sort ?? 'asc' },
      });
      items.push(...openItems);

      const remainingTake = filter.take - items.length;
      if (remainingTake > 0) {
        const otherItems = await database.donationCampaign.findMany({
          where: otherWhere,
          include,
          skip: 0,
          take: remainingTake,
          orderBy: { startsAt: filter.sort ?? 'asc' },
        });
        items.push(...otherItems);
      }
    } else {
      const otherSkip = filter.skip - openCount;
      items = await database.donationCampaign.findMany({
        where: otherWhere,
        include,
        skip: otherSkip,
        take: filter.take,
        orderBy: { startsAt: filter.sort ?? 'asc' },
      });
    }

    return { items, total };
  },

  findById: (id: string) =>
    database.donationCampaign.findUnique({
      where: { id },
      include: {
        staff: {
          select: { userId: true, assignment: true },
        },
        _count: {
          select: {
            registrations: {
              where: { status: { not: 'CANCELLED' } },
            },
          },
        },
      },
    }),

  findByIdTx: (tx: Prisma.TransactionClient, id: string) =>
    tx.donationCampaign.findUnique({ where: { id } }),

  create: (
    tx: Prisma.TransactionClient,
    data: Prisma.DonationCampaignUncheckedCreateInput,
  ) => tx.donationCampaign.create({ data }),

  update: (
    tx: Prisma.TransactionClient,
    id: string,
    data: Prisma.DonationCampaignUncheckedUpdateInput,
  ) => tx.donationCampaign.update({ where: { id }, data }),

  syncExpiredCampaigns(now: Date = new Date()): Promise<void> {
    if (campaignSyncInFlight) return campaignSyncInFlight;
    if (Date.now() < nextCampaignSyncAt) return Promise.resolve();
    campaignSyncInFlight = (async () => {
      await database.donationCampaign.updateMany({
        where: {
          status: { in: ['OPEN', 'CLOSED'] },
          endsAt: { lte: now },
        },
        data: { status: 'COMPLETED' },
      });
      await database.donationCampaign.updateMany({
        where: {
          status: 'OPEN',
          registrationClosesAt: { lte: now },
          endsAt: { gt: now },
        },
        data: { status: 'CLOSED' },
      });
      nextCampaignSyncAt = Date.now() + CAMPAIGN_SYNC_INTERVAL_MS;
    })().finally(() => {
      campaignSyncInFlight = null;
    });
    return campaignSyncInFlight;
  },
};
