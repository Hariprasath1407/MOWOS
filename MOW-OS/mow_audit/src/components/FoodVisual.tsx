import React, { useState } from 'react';
import { Coffee, CupSoda, UtensilsCrossed } from 'lucide-react';

interface FoodVisualProps {
  src?: string;
  alt: string;
  categoryId: string;
  className?: string;
}

export const FoodVisual: React.FC<FoodVisualProps> = ({ src, alt, categoryId, className = '' }) => {
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`object-cover ${className}`}
        loading="lazy"
      />
    );
  }

  const isDrink = categoryId === 'cat_juices' || categoryId === 'cat_mojitos' || categoryId === 'cat_milkshakes';
  const isHot = categoryId === 'cat_hot_beverages';
  const Icon = isHot ? Coffee : isDrink ? CupSoda : UtensilsCrossed;

  return (
    <div
      className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#242424] to-[#161616] text-[#FACC15]/80 ${className}`}
      aria-label={alt}
    >
      <Icon className="h-7 w-7 opacity-80" />
      <span className="mt-1.5 max-w-[90%] truncate px-2 text-[11px] font-medium text-[#A3A3A3]">{alt}</span>
    </div>
  );
};
