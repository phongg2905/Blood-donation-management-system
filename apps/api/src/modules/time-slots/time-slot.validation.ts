import { z } from 'zod';
import { ERROR_CODES } from '@blood/shared-types';
import { AppError } from '../../common/errors/app.error';
import {
  assertTimeRange,
  parseDomain,
  positiveInteger,
} from '../../common/helpers/domain-validation';

const httpDate = z.union([
  z.date(),
  z.iso.datetime({ offset: true }).transform((value) => new Date(value)),
]);

export const timeSlotSchema = z.object({
  campaignId: z.string().uuid(),
  startsAt: httpDate,
  endsAt: httpDate,
  capacity: positiveInteger,
  label: z.string().trim().max(200).nullish(),
});

export function validateTimeSlot(
  input: unknown,
  campaign: { startsAt: Date; endsAt: Date },
) {
  const slot = parseDomain(timeSlotSchema, input);
  assertTimeRange(
    slot.startsAt,
    slot.endsAt,
    ERROR_CODES.TIME_SLOT_OUTSIDE_CAMPAIGN,
  );
  assertTimeRange(
    campaign.startsAt,
    campaign.endsAt,
    ERROR_CODES.CAMPAIGN_DATE_INVALID,
  );
  if (slot.startsAt < campaign.startsAt || slot.endsAt > campaign.endsAt) {
    throw AppError.badRequest(
      ERROR_CODES.TIME_SLOT_OUTSIDE_CAMPAIGN,
      'Khung giờ phải nằm trong thời gian của đợt hiến máu',
    );
  }
  return slot;
}

/** PATCH /time-slots/:id — campaignId never changes; merge-then-validate like campaign patch. */
const timeSlotPatchSchema = z.object({
  startsAt: httpDate.optional(),
  endsAt: httpDate.optional(),
  capacity: positiveInteger.optional(),
  label: z.string().trim().max(200).nullish(),
});
export function validateTimeSlotPatch(input: unknown) {
  return parseDomain(timeSlotPatchSchema, input);
}

/**
 * Mandatory Phase 1 rule: a deactivated slot can never be scheduled or
 * rescheduled, regardless of remaining capacity.
 */
export function assertTimeSlotActive(slot: { isActive: boolean }): void {
  if (!slot.isActive) {
    throw AppError.conflict(ERROR_CODES.TIME_SLOT_INACTIVE);
  }
}

/** A donor may still book while a slot is in progress; the end is exclusive. */
export function assertTimeSlotNotEnded(
  slot: { endsAt: Date },
  now: Date = new Date(),
): void {
  if (now >= slot.endsAt) {
    throw AppError.conflict(
      ERROR_CODES.REGISTRATION_WINDOW_CLOSED,
      'Khung giờ đã kết thúc',
    );
  }
}

/** CANCELLED and WAITLISTED registrations are excluded from `occupied` upstream. */
export function assertTimeSlotHasCapacity(
  capacity: number,
  occupied: number,
): void {
  if (occupied >= capacity) {
    throw AppError.conflict(ERROR_CODES.TIME_SLOT_FULL);
  }
}
