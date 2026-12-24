import type { ComponentType } from 'react';
import { Folder, BookOpen, GraduationCap, FileText, Award } from 'lucide-react';

/** Color theme presets shared across task folder cards, planners, and modals. */
export const FOLDER_COLORS: Record<
  string,
  { label: string; bg: string; text: string; border: string; ring: string; gradient: string }
> = {
  blue: {
    label: 'Electric Blue',
    bg: 'bg-blue-500/20',
    text: 'text-blue-300',
    border: 'border-blue-500/40',
    ring: 'ring-blue-500/30',
    gradient: 'from-blue-600 to-cyan-500',
  },
  purple: {
    label: 'Royal Purple',
    bg: 'bg-purple-500/20',
    text: 'text-purple-300',
    border: 'border-purple-500/40',
    ring: 'ring-purple-500/30',
    gradient: 'from-purple-600 to-pink-500',
  },
  emerald: {
    label: 'Emerald Green',
    bg: 'bg-emerald-500/20',
    text: 'text-emerald-300',
    border: 'border-emerald-500/40',
    ring: 'ring-emerald-500/30',
    gradient: 'from-emerald-600 to-lime-500',
  },
  amber: {
    label: 'Warm Amber',
    bg: 'bg-amber-500/20',
    text: 'text-amber-300',
    border: 'border-amber-500/40',
    ring: 'ring-amber-500/30',
    gradient: 'from-amber-600 to-orange-500',
  },
  rose: {
    label: 'Rose Red',
    bg: 'bg-rose-500/20',
    text: 'text-rose-300',
    border: 'border-rose-500/40',
    ring: 'ring-rose-500/30',
    gradient: 'from-rose-600 to-pink-500',
  },
  cyan: {
    label: 'Neon Cyan',
    bg: 'bg-cyan-500/20',
    text: 'text-cyan-300',
    border: 'border-cyan-500/40',
    ring: 'ring-cyan-500/30',
    gradient: 'from-cyan-600 to-blue-500',
  },
};

/** Icon choices shared across task folder cards and the folder editor modal. */
export const FOLDER_ICONS: Record<
  string,
  { label: string; icon: ComponentType<{ className?: string }> }
> = {
  book: { label: 'Subject / Book', icon: BookOpen },
  'graduation-cap': { label: 'Exam / Academic', icon: GraduationCap },
  folder: { label: 'General Folder', icon: Folder },
  'file-text': { label: 'Lessons / Notes', icon: FileText },
  award: { label: 'Milestone / Goal', icon: Award },
};
