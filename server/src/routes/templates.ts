import { and, eq } from 'drizzle-orm';
import { Router, type Request } from 'express';
import { z } from 'zod';

import { getUserId } from '../auth/auth.js';
import type { Db } from '../db/client.js';
import { templateParticipants, templates, users } from '../db/schema.js';
import { splitExpenseShares, validateExpenseShares } from '../../../shared/ledger.js';
import { EXPENSE_CATEGORIES } from '../lib/categories.js';
import { ApiError } from '../lib/errors.js';
import { idempotentRoute } from '../lib/idempotency.js';
import { newId } from '../lib/ids.js';
import { amountPaiseSchema, userIdSchema } from '../lib/validate.js';
import {
  assertActiveMembers,
  assertEditableMembers,
  getLedgerIdParam,
  requireActiveMember,
  requireLedgerMember,
} from '../services/ledger-access.js';

const exactParticipantSchema = z.object({
  userId: userIdSchema,
  sharePaise: amountPaiseSchema,
});

/**
 * One shape covers both modes: fixed sends `amountPaise`, variable omits it.
 * Equal splits send `participantIds` and the server computes shares for
 * fixed templates at write time; exact splits send `participants` with
 * entered shares and are fixed-only (D-022, D-017).
 */
const templateBodySchema = z
  .object({
    mode: z.enum(['fixed', 'variable']),
    dueDay: z.number().int().min(1).max(28),
    amountPaise: amountPaiseSchema.optional(),
    splitMode: z.enum(['equal', 'exact']).default('equal'),
    paidById: userIdSchema,
    category: z.enum(EXPENSE_CATEGORIES),
    note: z.string().trim().max(280).default(''),
    participantIds: z.array(userIdSchema).min(1).max(64).optional(),
    participants: z.array(exactParticipantSchema).min(1).max(64).optional(),
  })
  .refine((value) => (value.participantIds === undefined) !== (value.participants === undefined), {
    message: 'Send exactly one of participantIds or participants',
  })
  .superRefine((value, ctx) => {
    if (value.mode === 'fixed' && value.amountPaise === undefined) {
      ctx.addIssue({ code: 'custom', message: 'Fixed templates need amountPaise' });
    }
    if (value.mode === 'variable' && value.amountPaise !== undefined) {
      ctx.addIssue({ code: 'custom', message: 'Variable templates must not send amountPaise' });
    }
    if (value.mode === 'variable' && value.splitMode === 'exact') {
      ctx.addIssue({
        code: 'custom',
        message: 'Variable templates are equal splits; the payer enters shares at entry time',
      });
    }
    if (value.splitMode === 'equal' && value.participantIds === undefined) {
      ctx.addIssue({ code: 'custom', message: 'Equal splits send participantIds' });
    }
    if (value.splitMode === 'exact' && value.participants === undefined) {
      ctx.addIssue({ code: 'custom', message: 'Exact splits send participants with shares' });
    }
  });

type TemplateBody = z.infer<typeof templateBodySchema>;

/**
 * Resolves the pinned participant rows for a write. Equal splits compute
 * shares from the amount when there is one (fixed) and store null shares
 * when there is not (variable). Exact splits validate the entered shares
 * against the amount, same as expenses.
 */
function resolveTemplateShares(input: TemplateBody): Array<{
  userId: string;
  sharePaise: number | null;
}> {
  if (input.splitMode === 'exact') {
    if (input.mode !== 'fixed' || input.amountPaise === undefined || !input.participants) {
      throw ApiError.badRequest('Exact splits need a fixed amount and entered shares');
    }
    const seen = new Set<string>();
    for (const participant of input.participants) {
      if (seen.has(participant.userId)) {
        throw ApiError.badRequest(`Duplicate participant ${participant.userId}`);
      }
      seen.add(participant.userId);
    }
    const participantIds = input.participants.map((participant) => participant.userId);
    const shareMap = new Map(
      input.participants.map((participant) => [participant.userId, participant.sharePaise]),
    );
    try {
      validateExpenseShares(input.amountPaise, participantIds, shareMap);
    } catch (error) {
      if (error instanceof RangeError) {
        throw ApiError.badRequest(error.message);
      }
      throw error;
    }
    return input.participants.map((participant) => ({
      userId: participant.userId,
      sharePaise: participant.sharePaise,
    }));
  }

  const participantIds = [...new Set(input.participantIds ?? [])];
  if (input.mode === 'fixed') {
    if (input.amountPaise === undefined) {
      throw ApiError.badRequest('Fixed templates need amountPaise');
    }
    const shares = splitExpenseShares(input.amountPaise, participantIds);
    return participantIds.map((userId) => {
      const sharePaise = shares.get(userId);
      if (sharePaise === undefined) {
        throw new Error(`validated shares missing participant ${userId}`);
      }
      return { userId, sharePaise };
    });
  }
  return participantIds.map((userId) => ({ userId, sharePaise: null }));
}

function getTemplateIdParam(req: Request): string {
  const value = req.params.templateId;
  if (typeof value !== 'string' || value.length === 0) {
    throw ApiError.notFound('Template not found');
  }
  return value;
}

type TemplateRow = typeof templates.$inferSelect;

function loadTemplate(db: Db, ledgerId: string, templateId: string): TemplateRow {
  const [template] = db
    .select()
    .from(templates)
    .where(and(eq(templates.id, templateId), eq(templates.ledgerId, ledgerId)))
    .limit(1)
    .all();
  if (!template) {
    throw ApiError.notFound('Template not found');
  }
  return template;
}

function loadTemplateParticipants(
  db: Db,
  templateId: string,
): Array<{ userId: string; sharePaise: number | null }> {
  return db
    .select({
      userId: templateParticipants.userId,
      sharePaise: templateParticipants.sharePaise,
    })
    .from(templateParticipants)
    .where(eq(templateParticipants.templateId, templateId))
    .orderBy(templateParticipants.position)
    .all();
}

export function createTemplateRouter(db: Db): Router {
  const router = Router();

  router.get('/:ledgerId/templates', (req, res) => {
    const userId = getUserId(req);
    const ledgerId = getLedgerIdParam(req);
    requireLedgerMember(db, ledgerId, userId);

    const rows = db
      .select({ template: templates, paidByName: users.name })
      .from(templates)
      .innerJoin(users, eq(templates.paidById, users.id))
      .where(eq(templates.ledgerId, ledgerId))
      .orderBy(templates.dueDay, templates.createdAt)
      .all();

    const participants = db
      .select({
        templateId: templateParticipants.templateId,
        userId: templateParticipants.userId,
        position: templateParticipants.position,
        sharePaise: templateParticipants.sharePaise,
      })
      .from(templateParticipants)
      .innerJoin(templates, eq(templateParticipants.templateId, templates.id))
      .where(eq(templates.ledgerId, ledgerId))
      .orderBy(templateParticipants.position)
      .all();

    const participantsByTemplate = new Map<
      string,
      Array<{ userId: string; sharePaise: number | null }>
    >();
    for (const participant of participants) {
      const list = participantsByTemplate.get(participant.templateId) ?? [];
      list.push({ userId: participant.userId, sharePaise: participant.sharePaise });
      participantsByTemplate.set(participant.templateId, list);
    }

    res.json({
      templates: rows.map(({ template, paidByName }) => {
        const participantList = participantsByTemplate.get(template.id) ?? [];
        return {
          ...template,
          paidByName,
          participantIds: participantList.map((participant) => participant.userId),
          participants: participantList,
        };
      }),
    });
  });

  router.post(
    '/:ledgerId/templates',
    idempotentRoute(db, (req) => {
      const userId = getUserId(req);
      const ledgerId = getLedgerIdParam(req);
      requireActiveMember(db, ledgerId, userId);
      const input = templateBodySchema.parse(req.body);
      const participants = resolveTemplateShares(input);
      assertActiveMembers(db, ledgerId, [input.paidById, ...participants.map((p) => p.userId)]);

      const templateId = newId();
      const now = new Date();
      db.transaction((tx) => {
        tx.insert(templates)
          .values({
            id: templateId,
            ledgerId,
            mode: input.mode,
            dueDay: input.dueDay,
            amountPaise: input.amountPaise ?? null,
            splitMode: input.splitMode,
            paidById: input.paidById,
            category: input.category,
            note: input.note,
            createdById: userId,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        participants.forEach((participant, position) => {
          tx.insert(templateParticipants)
            .values({
              templateId,
              userId: participant.userId,
              position,
              sharePaise: participant.sharePaise,
            })
            .run();
        });
      });

      return { status: 201, body: { id: templateId } };
    }),
  );

  router.put('/:ledgerId/templates/:templateId', (req, res) => {
    const userId = getUserId(req);
    const ledgerId = getLedgerIdParam(req);
    requireActiveMember(db, ledgerId, userId);
    const templateId = getTemplateIdParam(req);
    const before = loadTemplate(db, ledgerId, templateId);
    const input = templateBodySchema.parse(req.body);
    const participants = resolveTemplateShares(input);
    const beforeParticipants = loadTemplateParticipants(db, templateId);
    assertEditableMembers(
      db,
      ledgerId,
      [input.paidById, ...participants.map((p) => p.userId)],
      [before.paidById, ...beforeParticipants.map((participant) => participant.userId)],
    );

    const now = new Date();
    db.transaction((tx) => {
      tx.update(templates)
        .set({
          mode: input.mode,
          dueDay: input.dueDay,
          amountPaise: input.amountPaise ?? null,
          splitMode: input.splitMode,
          paidById: input.paidById,
          category: input.category,
          note: input.note,
          updatedAt: now,
        })
        .where(eq(templates.id, templateId))
        .run();
      tx.delete(templateParticipants).where(eq(templateParticipants.templateId, templateId)).run();
      participants.forEach((participant, position) => {
        tx.insert(templateParticipants)
          .values({
            templateId,
            userId: participant.userId,
            position,
            sharePaise: participant.sharePaise,
          })
          .run();
      });
    });

    res.json({ id: templateId });
  });

  for (const [path, paused] of [
    ['/:ledgerId/templates/:templateId/pause', true],
    ['/:ledgerId/templates/:templateId/resume', false],
  ] as const) {
    router.post(path, (req, res) => {
      const userId = getUserId(req);
      const ledgerId = getLedgerIdParam(req);
      requireActiveMember(db, ledgerId, userId);
      const templateId = getTemplateIdParam(req);
      loadTemplate(db, ledgerId, templateId);

      db.update(templates)
        .set({ paused, updatedAt: new Date() })
        .where(eq(templates.id, templateId))
        .run();
      res.json({ id: templateId, paused });
    });
  }

  return router;
}
