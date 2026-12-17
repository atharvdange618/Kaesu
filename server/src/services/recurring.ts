import { and, eq } from 'drizzle-orm';

import type { Db } from '../db/client.js';
import {
  activityLog,
  expenseParticipants,
  expenses,
  pushTokens,
  templateParticipants,
  templateReminders,
  templateRuns,
  templates,
} from '../db/schema.js';
import { labelOfCategory } from '../lib/categories.js';
import { newId } from '../lib/ids.js';
import {
  activityRowValues,
  buildExpenseSnapshot,
  getUserName,
  type ExpenseSnapshot,
} from './activity.js';
import { dispatchNotification, getLedgerName, notifyExpenseCreated } from './notifications.js';
import { sendPush } from './push.js';

const HOUR_MS = 60 * 60 * 1000;

/** Calendar date in IST. The app is India-only (D-015), so the due-day
 * check must not follow the server's UTC clock. */
export function todayInKolkata(now: Date = new Date()): string {
  return now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

/**
 * Logs this month's occurrence for every fixed template whose due day is
 * today. The insert into `template_runs` (primary key template plus due
 * date) is what makes repeated runs idempotent, per D-017. Returns the
 * number of expenses logged.
 */
export function runDueTemplates(db: Db, today: string = todayInKolkata()): number {
  const dayOfMonth = Number(today.slice(8, 10));
  const due = db
    .select()
    .from(templates)
    .where(
      and(
        eq(templates.mode, 'fixed'),
        eq(templates.paused, false),
        eq(templates.dueDay, dayOfMonth),
      ),
    )
    .all();

  let logged = 0;
  for (const template of due) {
    try {
      const snapshot = logTemplateOccurrence(db, template, today);
      if (snapshot) {
        logged += 1;
        dispatchNotification(
          notifyExpenseCreated(db, {
            actorId: template.createdById,
            snapshot,
            autoLogged: true,
          }),
        );
      }
    } catch (error) {
      // One broken template must not stop the rest of the run.
      console.error(`[recurring] auto-log failed for template ${template.id}`, error);
    }
  }
  return logged;
}

/** Returns the logged expense snapshot, or null when the occurrence already
 * exists (idempotent against a repeated run). */
function logTemplateOccurrence(
  db: Db,
  template: typeof templates.$inferSelect,
  today: string,
): ExpenseSnapshot | null {
  const existing = db
    .select({ expenseId: templateRuns.expenseId })
    .from(templateRuns)
    .where(and(eq(templateRuns.templateId, template.id), eq(templateRuns.dueDate, today)))
    .limit(1)
    .all();
  if (existing.length > 0) {
    return null;
  }
  const amountPaise = template.amountPaise;
  if (amountPaise === null) {
    throw new Error(`fixed template ${template.id} has no amount`);
  }

  const rows = db
    .select({
      userId: templateParticipants.userId,
      sharePaise: templateParticipants.sharePaise,
    })
    .from(templateParticipants)
    .where(eq(templateParticipants.templateId, template.id))
    .orderBy(templateParticipants.position)
    .all();
  if (rows.length === 0) {
    throw new Error(`fixed template ${template.id} has no participants`);
  }
  const participants = rows.map((row) => {
    if (row.sharePaise === null) {
      throw new Error(`fixed template ${template.id} participant ${row.userId} has no share`);
    }
    return { userId: row.userId, sharePaise: row.sharePaise };
  });

  const expenseId = newId();
  const now = new Date();
  const snapshot = buildExpenseSnapshot({
    id: expenseId,
    ledgerId: template.ledgerId,
    paidById: template.paidById,
    paidByName: getUserName(db, template.paidById),
    amountPaise,
    category: template.category,
    note: template.note,
    happenedOn: today,
    participants,
  });

  db.transaction((tx) => {
    tx.insert(expenses)
      .values({
        id: expenseId,
        ledgerId: template.ledgerId,
        paidById: template.paidById,
        amountPaise,
        category: template.category,
        note: template.note,
        happenedOn: today,
        createdById: template.createdById,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    participants.forEach((participant, position) => {
      tx.insert(expenseParticipants)
        .values({
          expenseId,
          userId: participant.userId,
          position,
          sharePaise: participant.sharePaise,
        })
        .run();
    });
    tx.insert(activityLog)
      .values(
        activityRowValues({
          ledgerId: template.ledgerId,
          actorId: template.createdById,
          entityType: 'expense',
          entityId: expenseId,
          action: 'created',
          snapshot,
          changes: null,
        }),
      )
      .run();
    tx.insert(templateRuns)
      .values({ templateId: template.id, dueDate: today, expenseId, loggedAt: now })
      .run();
  });
  return snapshot;
}

/**
 * Pushes this month's due-day reminder to the payer of every variable
 * template due today (D-017 timing, D-020 transport). A delivered
 * reminder leaves a row in `template_reminders`, which is what stops the
 * hourly tick from sending it twice. A payer with no registered device
 * gets no row, so the first tick after they grant permission still
 * catches up the same day. Returns the number of reminders delivered.
 */
export async function remindDueTemplates(
  db: Db,
  today: string = todayInKolkata(),
): Promise<number> {
  const dayOfMonth = Number(today.slice(8, 10));
  const due = db
    .select()
    .from(templates)
    .where(
      and(
        eq(templates.mode, 'variable'),
        eq(templates.paused, false),
        eq(templates.dueDay, dayOfMonth),
      ),
    )
    .all();

  let reminded = 0;
  for (const template of due) {
    try {
      if (await remindTemplate(db, template, today)) {
        reminded += 1;
      }
    } catch (error) {
      // One failed send must not stop the rest of the run, and the row is
      // only written after an accepted ticket, so the next tick retries.
      console.error(`[recurring] reminder failed for template ${template.id}`, error);
    }
  }
  return reminded;
}

/** Returns true when a reminder was delivered and recorded for `today`. */
async function remindTemplate(
  db: Db,
  template: typeof templates.$inferSelect,
  today: string,
): Promise<boolean> {
  const delivered = db
    .select({ dueDate: templateReminders.dueDate })
    .from(templateReminders)
    .where(and(eq(templateReminders.templateId, template.id), eq(templateReminders.dueDate, today)))
    .limit(1)
    .all();
  if (delivered.length > 0) {
    return false;
  }

  const tokens = db
    .select({ token: pushTokens.token })
    .from(pushTokens)
    .where(eq(pushTokens.userId, template.paidById))
    .all();
  if (tokens.length === 0) {
    return false;
  }

  const billName = template.note.trim() || labelOfCategory(template.category);
  const accepted = await sendPush(
    db,
    tokens.map(({ token }) => ({
      to: token,
      title: `${labelOfCategory(template.category)} bill due today`,
      body: `${billName} in ${getLedgerName(db, template.ledgerId)}. Enter the amount.`,
      sound: 'default' as const,
      channelId: 'default',
      data: {
        kind: 'template_due',
        ledgerId: template.ledgerId,
        templateId: template.id,
      },
    })),
  );
  if (accepted === 0) {
    return false;
  }

  db.insert(templateReminders)
    .values({ templateId: template.id, dueDate: today, sentAt: new Date() })
    .run();
  return true;
}

/**
 * Hourly in-process check (D-012 puts everything on one process, so there
 * is no separate worker to own this). Runs once at boot so a restart or
 * a container that slept past a due hour still catches up.
 */
export function startTemplateScheduler(db: Db): NodeJS.Timeout {
  const tick = async (): Promise<void> => {
    try {
      const logged = runDueTemplates(db);
      if (logged > 0) {
        console.log(`[recurring] auto-logged ${logged} fixed template(s)`);
      }
      const reminded = await remindDueTemplates(db);
      if (reminded > 0) {
        console.log(`[recurring] sent ${reminded} due-day reminder(s)`);
      }
    } catch (error) {
      console.error('[recurring] template run failed', error);
    }
  };
  void tick();
  return setInterval(() => {
    void tick();
  }, HOUR_MS);
}
