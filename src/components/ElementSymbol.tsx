import React from 'react';
import { ELEMENT_META } from '../game/elements';
import { ElementStatusSnapshot, ElementType } from '../game/types';

interface ElementSymbolProps {
  element: ElementType;
  size?: number;
  className?: string;
}

export const ElementSymbol: React.FC<ElementSymbolProps> = ({
  element,
  size = 14,
  className = '',
}) => {
  const meta = ELEMENT_META[element] ?? ELEMENT_META.physical;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-label={meta.label}
      className={`shrink-0 ${className}`}
      style={{
        color: meta.color,
        filter: `drop-shadow(0 0 4px ${meta.glow})`,
      }}
    >
      {element === 'fire' && (
        <path
          d="M12.6 2.2C13.9 5.3 12 7.5 10.7 8.9C9.3 10.4 9.7 12.1 10.8 12.9C11.1 11.1 12.4 9.8 14 8.7C16.8 10.6 18.8 13.3 18.5 16.5C18.2 19.8 15.5 22 12 22C8.1 22 5.4 19.2 5.5 15.4C5.6 11.7 8.3 8.9 9.5 6.3C10.2 4.8 10.8 3.2 12.6 2.2Z"
          fill="currentColor"
          stroke="rgba(18,12,10,0.65)"
          strokeWidth="1.2"
        />
      )}
      {element === 'electric' && (
        <path
          d="M14.2 1.8L5.2 13.4H11.4L9.6 22.2L18.8 10.4H12.7L14.2 1.8Z"
          fill="currentColor"
          stroke="rgba(8,14,22,0.75)"
          strokeWidth="1.15"
          strokeLinejoin="miter"
        />
      )}
      {element === 'bleed' && (
        <>
          <path
            d="M12 2.2C12 2.2 6.2 9.8 6.2 14.8C6.2 18.6 8.8 21.5 12 21.5C15.2 21.5 17.8 18.6 17.8 14.8C17.8 9.8 12 2.2 12 2.2Z"
            fill="currentColor"
            stroke="rgba(20,6,10,0.7)"
            strokeWidth="1.2"
          />
          <path
            d="M9.6 14.2C9.6 16.3 10.8 17.8 12.4 18.3"
            stroke="#FFF1F2"
            strokeWidth="1.4"
            strokeLinecap="round"
            opacity="0.7"
          />
        </>
      )}
      {element === 'corrosive' && (
        <>
          <path
            d="M9.2 3H14.8V7.2L19.2 16.2C20.2 18.2 18.8 20.6 16.5 20.6H7.5C5.2 20.6 3.8 18.2 4.8 16.2L9.2 7.2V3Z"
            fill="currentColor"
            stroke="rgba(12,18,8,0.75)"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <circle cx="10.2" cy="15.2" r="1.4" fill="#0B1206" />
          <circle cx="14.2" cy="16.8" r="1.1" fill="#0B1206" />
          <circle cx="13.2" cy="12.6" r="0.9" fill="#0B1206" />
        </>
      )}
      {element === 'frost' && (
        <path
          d="M12 2V22M3.3 7L20.7 17M20.7 7L3.3 17M9.6 4.4L12 6.8L14.4 4.4M9.6 19.6L12 17.2L14.4 19.6M4.4 10.2L7.4 9.4L6.6 6.4M19.6 13.8L16.6 14.6L17.4 17.6M17.4 6.4L16.6 9.4L19.6 10.2M6.6 17.6L7.4 14.6L4.4 13.8"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {element === 'physical' && (
        <path
          d="M12 3L16 10V21H8V10L12 3Z"
          fill="currentColor"
          stroke="rgba(14,12,12,0.7)"
          strokeWidth="1.2"
        />
      )}
    </svg>
  );
};

interface ElementInlineProps {
  element: ElementType;
  size?: number;
  showLabel?: boolean;
  className?: string;
}

export const ElementInline: React.FC<ElementInlineProps> = ({
  element,
  size = 13,
  showLabel = true,
  className = '',
}) => {
  const meta = ELEMENT_META[element] ?? ELEMENT_META.physical;
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${className}`}
      style={{ color: meta.color }}
    >
      <ElementSymbol element={element} size={size} />
      {showLabel && (
        <span className="text-[11px] font-semibold tracking-wide">{meta.label}</span>
      )}
    </span>
  );
};

interface ElementStatusRowProps {
  statuses?: ElementStatusSnapshot[];
  compact?: boolean;
}

export const ElementStatusRow: React.FC<ElementStatusRowProps> = ({
  statuses,
  compact = false,
}) => {
  if (!statuses || statuses.length === 0) return null;
  return (
    <div className="flex items-center justify-center gap-2.5">
      {statuses.map((st) => {
        const meta = ELEMENT_META[st.element];
        return (
          <div
            key={st.element}
            className="flex items-center gap-1 bg-[#0C090D]/90 border border-[#C4A880]/25 px-1.5 py-0.5"
          >
            <ElementSymbol element={st.element} size={compact ? 11 : 13} />
            <span
              className="font-mono-num font-bold leading-none"
              style={{
                color: meta.color,
                fontSize: compact ? '10px' : '11px',
              }}
            >
              {st.stacks > 1 ? `×${st.stacks}` : `${Math.ceil(st.remaining)}s`}
            </span>
          </div>
        );
      })}
    </div>
  );
};
