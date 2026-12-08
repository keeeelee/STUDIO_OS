import type { ReactNode } from 'react';

export function Field({
  label,
  required,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label className="label">
        {label}
        {required && <span className="text-accent ml-0.5">*</span>}
      </label>
      {children}
      {error && <p className="mt-1 text-xs text-rose-400">{error}</p>}
    </div>
  );
}

export function StatusChip({ status, map }: { status: string; map: Record<string, string> }) {
  return <span className={`chip ${map[status] ?? 'border-line bg-ink-800 text-slate-400'}`}>{status}</span>;
}

export const IP_STATUS_CHIP: Record<string, string> = {
  Planning: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  Active: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  Paused: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  Archived: 'border-slate-500/30 bg-slate-500/10 text-slate-400',
};

export const PRODUCTION_STATUS_CHIP: Record<string, string> = {
  Idea: 'border-slate-500/30 bg-slate-500/10 text-slate-400',
  Planning: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  Scriptwriting: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300',
  'Pre-production': 'border-violet-500/30 bg-violet-500/10 text-violet-300',
  Production: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  Editing: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  Completed: 'border-teal-500/30 bg-teal-500/10 text-teal-300',
  Published: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
};

export const SCRIPT_STATUS_CHIP: Record<string, string> = {
  'Not Started': 'border-slate-500/30 bg-slate-500/10 text-slate-400',
  Drafting: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  Review: 'border-orange-500/30 bg-orange-500/10 text-orange-300',
  Final: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
};

export const ANALYSIS_STATUS_CHIP: Record<string, string> = {
  Pending: 'border-slate-500/30 bg-slate-500/10 text-slate-400',
  'In Progress': 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  Analyzed: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
};
