import type { RequestHandler } from 'express';
import { Router } from 'express';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '@blood/shared-types';
import { AppError } from '../../common/errors/app.error';
import { paramId } from '../../common/helpers/http';
import { sendList, sendSuccess } from '../../common/helpers/response';
import { database } from '../../config/database';
import { requireAuth } from '../../middlewares/auth.middleware';
import { requirePermission } from '../../middlewares/permission.middleware';
import { auditContextFrom, auditLogService } from '../audit-logs/audit.service';
import { certificateService } from './certificate.service';
import { uploadCertificatePhotoToStorage } from './certificate-storage.service';

const uploadPhoto: RequestHandler = async (req, res) => {
  if (!req.auth) throw AppError.unauthorized();
  const result = await uploadCertificatePhotoToStorage(
    req.body,
    req.auth.userId,
  );
  await auditLogService.recordSafely(
    {
      ...auditContextFrom(req),
      action: AUDIT_ACTIONS.CERTIFICATE_ISSUED,
      entityType: AUDIT_ENTITY_TYPES.CERTIFICATE,
      metadata: { photoUploaded: true, storagePath: result.storagePath },
    },
    database,
  );
  sendSuccess(res, result, 201);
};

const attachFile: RequestHandler = async (req, res) => {
  if (!req.auth) throw AppError.unauthorized();
  const staffLike = req.auth.permissions.includes('certificate.issue');
  sendSuccess(
    res,
    await certificateService.attachFile(
      paramId(req),
      req.body,
      auditContextFrom(req),
      staffLike ? undefined : req.auth.userId,
    ),
  );
};

const list: RequestHandler = async (req, res) => {
  if (!req.auth) throw AppError.unauthorized();
  // DONOR can only ever see their own, regardless of what the query asks for.
  const donorOnly = !req.auth.roles.some((r) => r !== 'DONOR');
  const query = donorOnly
    ? { ...req.query, donorUserId: req.auth.userId }
    : req.query;
  const { items, meta } = await certificateService.list(query);
  sendList(res, items, meta.page, meta.limit, meta.total);
};

const revoke: RequestHandler = async (req, res) => {
  sendSuccess(
    res,
    await certificateService.revoke(
      paramId(req),
      req.body,
      auditContextFrom(req),
    ),
  );
};

export const certificateRoutes = Router();
certificateRoutes.get(
  '/',
  requireAuth,
  requirePermission('certificate.read'),
  list,
);
certificateRoutes.post('/upload-photo', requireAuth, uploadPhoto);
certificateRoutes.post('/:id/file', requireAuth, attachFile);
certificateRoutes.post(
  '/:id/revoke',
  requireAuth,
  requirePermission('certificate.revoke'),
  revoke,
);
