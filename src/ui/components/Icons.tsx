import React from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

export const CaliperMark: React.FC<IconProps> = ({ size = 16, className }) => (
  <svg width={size} height={size} viewBox="0 0 18 18" fill="none" className={className} aria-hidden="true">
    <rect x="2" y="2" width="14" height="14" stroke="currentColor" strokeWidth="1.4" />
    <line x1="2" y1="9" x2="16" y2="9" stroke="#B83227" strokeWidth="1.4" strokeDasharray="2.5 1.5" />
    <line x1="10" y1="2" x2="10" y2="9" stroke="currentColor" strokeWidth="1.4" />
    <rect x="2.7" y="2.7" width="6.6" height="5.6" fill="#C9A46B" />
  </svg>
);

export const PlayIcon: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
    <polygon points="4,2.5 13,8 4,13.5" fill="currentColor" />
  </svg>
);

export const PauseIcon: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
    <rect x="3.5" y="3" width="3" height="10" fill="currentColor" />
    <rect x="9.5" y="3" width="3" height="10" fill="currentColor" />
  </svg>
);

export const StepBackIcon: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
    <rect x="3" y="3" width="2" height="10" fill="currentColor" />
    <polygon points="13,3 6,8 13,13" fill="currentColor" />
  </svg>
);

export const StepForwardIcon: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
    <polygon points="3,3 10,8 3,13" fill="currentColor" />
    <rect x="11" y="3" width="2" height="10" fill="currentColor" />
  </svg>
);

export const ResetIcon: React.FC<IconProps> = ({ size = 13, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
    <path d="M3.5 8A4.5 4.5 0 1 0 5 4.6L3 6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
    <polyline points="3,3 3,6.5 6.5,6.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" />
  </svg>
);

export const RotateIcon: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
    <path d="M12.5 7.5A4.5 4.5 0 1 0 8 12" stroke="currentColor" strokeWidth="1.5" />
    <polyline points="10.2,5.5 12.6,7.8 14.5,5.2" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);

export const PlusIcon: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
    <line x1="8" y1="3" x2="8" y2="13" stroke="currentColor" strokeWidth="1.6" />
    <line x1="3" y1="8" x2="13" y2="8" stroke="currentColor" strokeWidth="1.6" />
  </svg>
);

export const TrashIcon: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
    <line x1="3" y1="4.5" x2="13" y2="4.5" stroke="currentColor" strokeWidth="1.4" />
    <path d="M5.5 4.5V3h5v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" stroke="currentColor" strokeWidth="1.3" />
  </svg>
);

export const CheckIcon: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
    <polyline points="3,8.5 6.5,12 13,4.5" stroke="currentColor" strokeWidth="1.8" />
  </svg>
);

export const AlertIcon: React.FC<IconProps> = ({ size = 12, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
    <polygon points="8,2 14.5,13.5 1.5,13.5" stroke="currentColor" strokeWidth="1.5" />
    <line x1="8" y1="6.5" x2="8" y2="9.8" stroke="currentColor" strokeWidth="1.5" />
    <rect x="7.3" y="11" width="1.4" height="1.4" fill="currentColor" />
  </svg>
);

export const PanelToggleIcon: React.FC<IconProps> = ({ size = 14, className }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
    <rect x="2" y="2.5" width="12" height="11" stroke="currentColor" strokeWidth="1.4" />
    <line x1="6" y1="2.5" x2="6" y2="13.5" stroke="currentColor" strokeWidth="1.4" />
  </svg>
);
