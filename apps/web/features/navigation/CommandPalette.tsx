'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Input, Modal } from '@/components/ui';

export interface CommandItem {
  id: string;
  label: string;
  section?: string;
  onSelect: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  items: CommandItem[];
  onOpenChange: (open: boolean) => void;
}

export function CommandPalette({ open, items, onOpenChange }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    } else {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  useEffect(() => {
    const handleShortcut = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', handleShortcut);
    return () => window.removeEventListener('keydown', handleShortcut);
  }, [onOpenChange, open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        (item.section || '').toLowerCase().includes(q)
    );
  }, [items, query]);

  const handleKeyNav = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (filtered.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = filtered[activeIndex] ?? filtered[0];
      if (chosen) {
        chosen.onSelect();
        onOpenChange(false);
      }
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => onOpenChange(false)}
      title="Palette de commandes rapides"
      description="Recherchez un cours, une action ou un studio WISE (Ctrl+K)."
    >
      <div className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Search className="h-4 w-4 text-muted shrink-0" aria-hidden="true" />
          <Input
            ref={inputRef}
            aria-label="Rechercher une commande ou un cours"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyNav}
            placeholder="Tapez une commande (Tableau Live, Concours, FSRS...)"
            wrapperClassName="flex-1"
          />
        </div>

        <ul className="space-y-1.5 list-none p-0 m-0 max-h-72 overflow-y-auto" aria-label="Résultats de commandes">
          {filtered.length === 0 ? (
            <li className="px-3 py-2 text-xs text-muted">Aucune commande correspondante.</li>
          ) : (
            filtered.map((item, idx) => (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    item.onSelect();
                    onOpenChange(false);
                  }}
                  aria-current={idx === activeIndex ? 'true' : undefined}
                  className={`w-full min-h-[44px] flex items-center justify-between rounded-[var(--wise-r-control)] px-3 py-2 text-left text-sm transition-colors ${
                    idx === activeIndex
                      ? 'bg-[var(--wise-accent)] text-[var(--wise-on-accent)]'
                      : 'bg-[var(--wise-s2)] text-[var(--wise-t1)] hover:bg-[var(--wise-s3)]'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.section ? (
                    <span className="text-xs opacity-80">{item.section}</span>
                  ) : null}
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    </Modal>
  );
}
