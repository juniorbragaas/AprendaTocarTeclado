import { AudioLines, Drum, Guitar, Mic, Piano } from 'lucide-react';
import type { InstrumentModelId } from '../utils/instrumentModelMapping';

interface InstrumentModelIconProps {
  model: InstrumentModelId;
  className?: string;
}

export function InstrumentModelIcon({
  model,
  className = 'w-4 h-4 shrink-0',
}: InstrumentModelIconProps) {
  switch (model) {
    case 'piano':
      return <Piano className={className} aria-hidden="true" />;
    case 'voice':
      return <Mic className={className} aria-hidden="true" />;
    case 'drums':
      return <Drum className={className} aria-hidden="true" />;
    case 'guitar':
      return <Guitar className={className} aria-hidden="true" />;
    case 'bass':
      return <AudioLines className={className} aria-hidden="true" />;
  }
}
