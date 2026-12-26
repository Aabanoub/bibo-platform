'use client';

import {
  Activity,
  Award,
  BookOpen,
  Briefcase,
  Calendar,
  Clock,
  Droplets,
  Dumbbell,
  Flame,
  Gift,
  Heart,
  Leaf,
  Lightbulb,
  Moon,
  Music,
  PenLine,
  Plane,
  Rocket,
  Sparkles,
  Star,
  Target,
  Trophy,
  Utensils,
} from 'lucide-react';

export const HABIT_ICON_OPTIONS = [
  { id: 'dumbbell', label: 'Workout' },
  { id: 'book', label: 'Study' },
  { id: 'sparkles', label: 'Mindfulness' },
  { id: 'activity', label: 'Cardio' },
  { id: 'droplets', label: 'Hydration' },
  { id: 'target', label: 'Goal' },
  { id: 'pen', label: 'Writing' },
  { id: 'moon', label: 'Sleep' },
  { id: 'utensils', label: 'Nutrition' },
  { id: 'flame', label: 'Streak' },
  { id: 'music', label: 'Practice' },
  { id: 'leaf', label: 'Outdoors' },
] as const;

export const COUNTDOWN_ICON_OPTIONS = [
  { id: 'target', label: 'Goal' },
  { id: 'rocket', label: 'Launch' },
  { id: 'book', label: 'Exam' },
  { id: 'trophy', label: 'Milestone' },
  { id: 'plane', label: 'Travel' },
  { id: 'gift', label: 'Celebration' },
  { id: 'briefcase', label: 'Career' },
  { id: 'heart', label: 'Personal' },
  { id: 'calendar', label: 'Event' },
  { id: 'star', label: 'Featured' },
  { id: 'flame', label: 'Sprint' },
  { id: 'lightbulb', label: 'Idea' },
  { id: 'clock', label: 'Deadline' },
  { id: 'leaf', label: 'Break' },
  { id: 'dumbbell', label: 'Fitness' },
] as const;

const LEGACY_EMOJI_TO_ID: Record<string, string> = {
  '💪': 'dumbbell',
  '📚': 'book',
  '🧘': 'sparkles',
  '🏃': 'activity',
  '💧': 'droplets',
  '🎯': 'target',
  '✍️': 'pen',
  '🛌': 'moon',
  '🥗': 'utensils',
  '🧠': 'lightbulb',
  '🎵': 'music',
  '🌿': 'leaf',
  '🎉': 'calendar',
  '🚀': 'rocket',
  '🏆': 'trophy',
  '✈️': 'plane',
  '🎂': 'gift',
  '💼': 'briefcase',
  '💍': 'heart',
  '⭐': 'star',
  '🔥': 'flame',
  '💡': 'lightbulb',
  '⏰': 'clock',
  '🏖️': 'leaf',
};

interface UiIconProps {
  value?: string | null;
  fallback?: string;
  size?: number;
  className?: string;
}

/**
 * Renders a consistent stroke icon for stored habit or countdown icon keys,
 * seamlessly mapping legacy saved emoji values onto uniform lucide-react icons.
 */
export default function UiIcon({
  value,
  fallback = 'target',
  size = 16,
  className = '',
}: UiIconProps) {
  const key = (value && LEGACY_EMOJI_TO_ID[value]) || value || fallback;
  const props = { size, strokeWidth: 1.75, className, 'aria-hidden': true as const };

  switch (key) {
    case 'dumbbell':
      return <Dumbbell {...props} />;
    case 'book':
      return <BookOpen {...props} />;
    case 'sparkles':
      return <Sparkles {...props} />;
    case 'activity':
      return <Activity {...props} />;
    case 'droplets':
      return <Droplets {...props} />;
    case 'pen':
      return <PenLine {...props} />;
    case 'moon':
      return <Moon {...props} />;
    case 'utensils':
      return <Utensils {...props} />;
    case 'flame':
      return <Flame {...props} />;
    case 'music':
      return <Music {...props} />;
    case 'leaf':
      return <Leaf {...props} />;
    case 'calendar':
      return <Calendar {...props} />;
    case 'rocket':
      return <Rocket {...props} />;
    case 'trophy':
      return <Trophy {...props} />;
    case 'plane':
      return <Plane {...props} />;
    case 'gift':
      return <Gift {...props} />;
    case 'briefcase':
      return <Briefcase {...props} />;
    case 'heart':
      return <Heart {...props} />;
    case 'star':
      return <Star {...props} />;
    case 'lightbulb':
      return <Lightbulb {...props} />;
    case 'clock':
      return <Clock {...props} />;
    case 'award':
      return <Award {...props} />;
    case 'target':
    default:
      return <Target {...props} />;
  }
}
