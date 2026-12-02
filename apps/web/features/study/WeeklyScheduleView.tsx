'use client';

import React, { useState } from 'react';
import { Calendar, Plus } from 'lucide-react';
import { Alert, Button, Card, Input, Select } from '@/components/ui';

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

export interface WeeklyScheduleViewProps {
  initialSlots?: ScheduleSlot[];
  onAddSlot?: (slot: ScheduleSlot) => void;
}

export function WeeklyScheduleView({ initialSlots = [], onAddSlot }: WeeklyScheduleViewProps) {
  const [slots, setSlots] = useState<ScheduleSlot[]>(initialSlots);
  const [dayOfWeek, setDayOfWeek] = useState(0);
  const [startTime, setStartTime] = useState('18:00');
  const [endTime, setEndTime] = useState('19:00');
  const [subject, setSubject] = useState('SVT');
  const [activity, setActivity] = useState('Révision ciblée + Quiz');
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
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
  };

  return (
    <Card className="space-y-4">
      <div className="flex items-center gap-2">
        <Calendar className="h-4 w-4 text-brand-600 dark:text-sky-300" aria-hidden="true" />
        <h3 className="text-sm font-bold text-ink">Planning hebdomadaire (Lundi à Dimanche)</h3>
      </div>

      {validationError ? (
        <Alert variant="danger" className="text-xs">
          {validationError}
        </Alert>
      ) : null}

      <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-end">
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
        <Button type="submit" className="min-h-[44px]">
          <Plus className="h-4 w-4" aria-hidden="true" />
          Ajouter
        </Button>
      </form>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2">
        {DAYS_OF_WEEK.map((day, dayIdx) => {
          const daySlots = slots.filter((s) => s.dayOfWeek === dayIdx);
          return (
            <div key={day} className="rounded-xl border border-subtle bg-surface p-2.5 space-y-1.5">
              <p className="text-xs font-bold text-ink">{day}</p>
              {daySlots.length === 0 ? (
                <p className="text-[11px] text-muted">Libre</p>
              ) : (
                daySlots.map((slot) => (
                  <div key={slot.id} className="rounded-lg bg-elevated border border-subtle p-1.5 text-[11px]">
                    <p className="font-semibold text-brand-700 dark:text-sky-300">
                      {slot.startTime}–{slot.endTime} · {slot.subject}
                    </p>
                    <p className="text-muted">{slot.activity}</p>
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
