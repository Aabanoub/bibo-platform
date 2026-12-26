'use client';

import {
  Utensils,
  Car,
  ShoppingBag,
  Film,
  FileText,
  HeartPulse,
  BookOpen,
  Briefcase,
  Laptop,
  TrendingUp,
  Wallet,
  Package,
} from 'lucide-react';

interface FinanceCategoryIconProps {
  category?: string | null;
  size?: number;
  className?: string;
}

/**
 * Renders a uniform stroke icon matching a finance transaction category.
 */
export default function FinanceCategoryIcon({
  category,
  size = 16,
  className = '',
}: FinanceCategoryIconProps) {
  const props = { size, strokeWidth: 1.75, className, 'aria-hidden': true as const };

  switch (category) {
    case 'Food':
      return <Utensils {...props} />;
    case 'Transport':
      return <Car {...props} />;
    case 'Shopping':
      return <ShoppingBag {...props} />;
    case 'Entertainment':
      return <Film {...props} />;
    case 'Bills':
      return <FileText {...props} />;
    case 'Health':
      return <HeartPulse {...props} />;
    case 'Education':
      return <BookOpen {...props} />;
    case 'Salary':
      return <Briefcase {...props} />;
    case 'Freelance':
      return <Laptop {...props} />;
    case 'Investment':
      return <TrendingUp {...props} />;
    case 'My Money':
      return <Wallet {...props} />;
    default:
      return <Package {...props} />;
  }
}
