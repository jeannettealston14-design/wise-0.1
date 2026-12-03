'use client';

import React, { useEffect, useState } from 'react';
import { Calendar, CalendarClock, ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { Alert, BlurIconSwap, Button, Card, Input, MorphExpand, Select } from '@/components/ui';
import { apiFetch, type UserSession } from '@/lib/api';

export interface ScheduleSlot {
  id: string;
  dayOfWeek: number; // 0 (Lundi) .. 6 (Dimanche)
  startTime: string;
  endTime: string;
  subject: string;
  activity: string;
}

export const DAYS_OF_WEEK = [
  'Lundi',
  'Mardi',
  'Mercredi',
  'Jeudi',
  'Vendredi',
  'Samedi',
  'Dimanche',
] as const;

const EMPTY_SLOTS: ScheduleSlot[] = [];
const DAILY_MINUTE_OPTIONS = [25, 45, 60, 90, 120, 150, 180, 210, 240] as const;

export interface WeeklyScheduleViewProps {
  session?: UserSession;
  initialSlots?: ScheduleSlot[];
  onAddSlot?: (slot: ScheduleSlot) => void;
  onDeleteSlot?: (slotId: string) => void;
}

interface ScheduleSlotResponse {
  id: string;
  day_of_week?: number;
  dayOfWeek?: number;
  start_time?: string;
  startTime?: string;
  end_time?: string;
  endTime?: string;
  subject: string;
  activity: string;
}

function normalizeSlot(raw: ScheduleSlotResponse): ScheduleSlot {
  return {
    id: String(raw.id),
    dayOfWeek: raw.day_of_week ?? raw.dayOfWeek ?? 0,
    startTime: (raw.start_time ?? raw.startTime ?? '18:00').slice(0, 5),
    endTime: (raw.end_time ?? raw.endTime ?? '19:00').slice(0, 5),
    subject: raw.subject,
    activity: raw.activity,
  };
}

function addMinutesToTime(startHour: number, startMin: number, durationMinutes: number): string {
  const total = startHour * 60 + startMin + durationMinutes;
  const clamped = Math.min(23 * 60 + 55, total);
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function buildLocalExamPlan(subjects: string[], dailyMinutes: number): ScheduleSlot[] {
  const startHour = 18;
  const startMin = 0;
  const endTime = addMinutesToTime(startHour, startMin, dailyMinutes);
  const startTime = '18:00';
  return subjects.map((subj, idx) => ({
    id: `exam-plan-${Date.now()}-${idx}`,
    dayOfWeek: idx % 7,
    startTime,
    endTime,
    subject: subj,
    activity: `Rétro-planning examen (${dailyMinutes} min · Rappel actif)`,
  }));
}

export function WeeklyScheduleView({
  session,
  initialSlots = EMPTY_SLOTS,
  onAddSlot,
  onDeleteSlot,
}: WeeklyScheduleViewProps) {
  const [slots, setSlots] = useState<ScheduleSlot[]>(initialSlots);
  const [dayOfWeek, setDayOfWeek] = useState(0);
  const [startTime, setStartTime] = useState('18:00');
  const [endTime, setEndTime] = useState('19:00');
  const [subject, setSubject] = useState('SVT');
  const [activity, setActivity] = useState('Révision ciblée + Quiz');
  const [busy, setBusy] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [planNotice, setPlanNotice] = useState<string | null>(null);

  const [showExamPlan, setShowExamPlan] = useState(false);
  const [examDate, setExamDate] = useState('');
  const [examSubjects, setExamSubjects] = useState('Maths, Physique-Chimie, SVT');
  const [dailyMinutes, setDailyMinutes] = useState('60');
  const [examBusy, setExamBusy] = useState(false);

  useEffect(() => {
    setSlots(initialSlots);
  }, [initialSlots]);

  useEffect(() => {
    if (!examDate) {
      const target = new Date(Date.now() + 14 * 86_400_000);
      setExamDate(target.toISOString().slice(0, 10));
    }
  }, [examDate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (endTime <= startTime) {
      setValidationError("L'heure de fin doit être strictement postérieure à l'heure de début.");
      return;
    }
    if (!subject.trim() || !activity.trim()) {
      setValidationError('La matière et l’activité sont requises.');
      return;
    }
    setValidationError(null);
    setPlanNotice(null);

    if (!session) {
      const created: ScheduleSlot = {
        id: `slot-${Date.now()}`,
        dayOfWeek,
        startTime,
        endTime,
        subject: subject.trim(),
        activity: activity.trim(),
      };
      setSlots((prev) => [...prev, created]);
      onAddSlot?.(created);
      return;
    }

    setBusy(true);
    try {
      const saved = await apiFetch<ScheduleSlotResponse>('/schedule/slots', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({
          day_of_week: dayOfWeek,
          start_time: startTime,
          end_time: endTime,
          subject: subject.trim(),
          activity: activity.trim(),
        }),
      });
      const created = normalizeSlot(saved);
      setSlots((prev) => [...prev, created]);
      onAddSlot?.(created);
    } catch (err: unknown) {
      setValidationError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde du créneau.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (slotId: string) => {
    if (busy || examBusy) return;
    if (!session) {
      setSlots((prev) => prev.filter((s) => s.id !== slotId));
      onDeleteSlot?.(slotId);
      return;
    }
    setBusy(true);
    setValidationError(null);
    setPlanNotice(null);
    try {
      await apiFetch(`/schedule/slots/${slotId}`, {
        method: 'DELETE',
        token: session.access_token,
        orgId: session.user.active_org_id,
      });
      setSlots((prev) => prev.filter((s) => s.id !== slotId));
      onDeleteSlot?.(slotId);
    } catch (err: unknown) {
      setValidationError(err instanceof Error ? err.message : 'Impossible de supprimer le créneau.');
    } finally {
      setBusy(false);
    }
  };

  const handleExamPlanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (examBusy) return;

    const cleanSubjects = examSubjects
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (!examDate) {
      setValidationError("Veuillez renseigner la date d'examen.");
      return;
    }
    if (cleanSubjects.length === 0) {
      setValidationError('Indiquez au moins une matière (séparée par des virgules).');
      return;
    }

    const minutes = Math.min(240, Math.max(25, Number.parseInt(dailyMinutes, 10) || 60));
    setValidationError(null);
    setPlanNotice(null);

    if (!session) {
      const localSlots = buildLocalExamPlan(cleanSubjects, minutes);
      setSlots((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        const unique = localSlots.filter((s) => !seen.has(s.id));
        return [...prev, ...unique];
      });
      localSlots.forEach((slot) => onAddSlot?.(slot));
      setPlanNotice(`${localSlots.length} créneau(x) de rétro-planning généré(s) localement.`);
      return;
    }

    setExamBusy(true);
    try {
      const res = await apiFetch<
        | ScheduleSlotResponse[]
        | { items?: ScheduleSlotResponse[]; slots?: ScheduleSlotResponse[] }
      >('/schedule/exam-plan', {
        method: 'POST',
        token: session.access_token,
        orgId: session.user.active_org_id,
        body: JSON.stringify({
          exam_date: examDate,
          subjects: cleanSubjects,
          daily_minutes: minutes,
        }),
      });
      const rawList = Array.isArray(res) ? res : res.items || res.slots || [];
      const createdSlots = rawList.map(normalizeSlot);
      setSlots((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        const unique = createdSlots.filter((s) => !seen.has(s.id));
        return [...prev, ...unique];
      });
      createdSlots.forEach((slot) => onAddSlot?.(slot));
      setPlanNotice(`${createdSlots.length} créneau(x) de rétro-planning ajouté(s).`);
    } catch (err: unknown) {
      setValidationError(
        err instanceof Error ? err.message : 'Impossible de générer le rétro-planning.'
      );
    } finally {
      setExamBusy(false);
    }
  };

  return (
    <Card className="space-y-4">
      <MorphExpand
        expanded={showExamPlan}
        variant="glass"
        trigger={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[var(--wise-accent-text)]" aria-hidden="true" />
              <h3 className="text-sm font-bold text-[var(--wise-t1)]">Planning hebdomadaire (Lundi à Dimanche)</h3>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              motionFreq="high"
              aria-expanded={showExamPlan}
              onClick={() => setShowExamPlan((v) => !v)}
              className="min-h-[44px]"
            >
              <CalendarClock className="h-4 w-4" aria-hidden="true" />
              <span>Rétro-planning Date d&apos;Examen</span>
              <BlurIconSwap
                activeKey={showExamPlan ? 'open' : 'closed'}
                items={{
                  open: <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />,
                  closed: <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />,
                }}
              />
            </Button>
          </div>
        }
      >
        <form
          onSubmit={(e) => void handleExamPlanSubmit(e)}
          className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-3.5 space-y-3"
        >
          <p className="text-xs font-semibold text-[var(--wise-t1)]">
            Générer un rétro-planning automatique jusqu&apos;à l&apos;épreuve
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
            <Input
              label="Date d'examen"
              aria-label="Date d'examen"
              type="date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
            />
            <Input
              label="Matières (séparées par des virgules)"
              aria-label="Matières du rétro-planning"
              value={examSubjects}
              onChange={(e) => setExamSubjects(e.target.value)}
              placeholder="Ex. Maths, Physique-Chimie, SVT"
              wrapperClassName="sm:col-span-2"
            />
            <Select
              label="Minutes par jour (25–240)"
              aria-label="Minutes par jour"
              value={dailyMinutes}
              onChange={(e) => setDailyMinutes(e.target.value)}
            >
              {DAILY_MINUTE_OPTIONS.map((mins) => (
                <option key={mins} value={String(mins)}>
                  {mins} min/jour
                </option>
              ))}
            </Select>
          </div>
          <div className="flex justify-end">
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              motionFreq="medium"
              confirmed={Boolean(planNotice)}
              disabled={examBusy}
              isLoading={examBusy}
              className="min-h-[44px]"
            >
              <CalendarClock className="h-4 w-4" aria-hidden="true" />
              Générer le rétro-planning
            </Button>
          </div>
        </form>
      </MorphExpand>

      {validationError ? (
        <Alert variant="danger" className="text-xs">
          {validationError}
        </Alert>
      ) : null}

      {planNotice ? (
        <Alert variant="success" className="text-xs wise-success-pulse">
          {planNotice}
        </Alert>
      ) : null}

      <form onSubmit={(e) => void handleSubmit(e)} className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
        <Select
          aria-label="Jour de la semaine"
          label="Jour"
          value={String(dayOfWeek)}
          onChange={(e) => setDayOfWeek(Number.parseInt(e.target.value, 10))}
        >
          {DAYS_OF_WEEK.map((day, idx) => (
            <option key={day} value={String(idx)}>
              {day}
            </option>
          ))}
        </Select>
        <Input
          label="Début"
          aria-label="Heure de début"
          type="time"
          value={startTime}
          onChange={(e) => setStartTime(e.target.value)}
        />
        <Input
          label="Fin"
          aria-label="Heure de fin"
          type="time"
          value={endTime}
          onChange={(e) => setEndTime(e.target.value)}
        />
        <Input
          label="Matière"
          aria-label="Matière du créneau"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
        />
        <Input
          label="Activité"
          aria-label="Activité prévue"
          value={activity}
          onChange={(e) => setActivity(e.target.value)}
        />
        <Button type="submit" disabled={busy} className="min-h-[44px]">
          <Plus className="h-4 w-4" aria-hidden="true" />
          Ajouter
        </Button>
      </form>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2">
        {DAYS_OF_WEEK.map((day, dayIdx) => {
          const daySlots = slots.filter((s) => s.dayOfWeek === dayIdx);
          return (
            <div
              key={day}
              className="rounded-[var(--wise-r-inner)] border border-[var(--wise-b2)] bg-[var(--wise-s2)] p-2.5 space-y-1.5"
            >
              <p className="text-xs font-bold text-[var(--wise-t1)]">{day}</p>
              {daySlots.length === 0 ? (
                <p className="text-[11px] text-[var(--wise-t3)]">Libre</p>
              ) : (
                daySlots.map((slot) => (
                  <div
                    key={slot.id}
                    className="rounded-[var(--wise-r-control)] bg-[var(--wise-s1)] border border-[var(--wise-b1)] p-1.5 text-[11px] space-y-1"
                  >
                    <div className="flex items-start justify-between gap-1">
                      <p className="font-semibold text-[var(--wise-accent-text)] tabular-nums">
                        {slot.startTime}–{slot.endTime} · {slot.subject}
                      </p>
                      <button
                        type="button"
                        aria-label={`Supprimer le créneau ${slot.subject} ${slot.startTime}`}
                        onClick={() => void handleRemove(slot.id)}
                        disabled={busy}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center shrink-0 text-[var(--wise-t3)] hover:text-[var(--wise-danger)] p-0.5 rounded"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                    <p className="text-[var(--wise-t3)]">{slot.activity}</p>
                  </div>
                ))
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
