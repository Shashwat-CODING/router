import type * as React from 'react';
import { cn } from '../../lib/utils';

type IconProps = React.SVGProps<SVGSVGElement>;

function IconBase({ className, children, ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={cn('size-3.5 shrink-0', className)}
      {...props}
    >
      {children}
    </svg>
  );
}

export function ChevronUpFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 6.8a1.25 1.25 0 0 1 .9.38l6.2 6.45c.77.8.2 2.12-.9 2.12H5.8c-1.1 0-1.67-1.32-.9-2.12l6.2-6.45a1.25 1.25 0 0 1 .9-.38Z" />
    </IconBase>
  );
}

export function ChevronDownFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 17.2a1.25 1.25 0 0 1-.9-.38l-6.2-6.45c-.77-.8-.2-2.12.9-2.12h12.4c1.1 0 1.67 1.32.9 2.12l-6.2 6.45a1.25 1.25 0 0 1-.9.38Z" />
    </IconBase>
  );
}

export function SlidersFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h3A1.5 1.5 0 0 1 10 5.5v3A1.5 1.5 0 0 1 8.5 10h-3A1.5 1.5 0 0 1 4 8.5v-3Zm8 1.5a1 1 0 0 1 1-1h6a1 1 0 1 1 0 2h-6a1 1 0 0 1-1-1Zm2 8.5a1.5 1.5 0 0 1 1.5-1.5h3a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3a1.5 1.5 0 0 1-1.5-1.5v-3ZM4 17a1 1 0 0 1 1-1h6a1 1 0 1 1 0 2H5a1 1 0 0 1-1-1Z" />
    </IconBase>
  );
}

export function ServerFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M4.5 3.5A2.5 2.5 0 0 0 2 6v3a2.5 2.5 0 0 0 2.5 2.5h15A2.5 2.5 0 0 0 22 9V6a2.5 2.5 0 0 0-2.5-2.5h-15ZM6 7.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm4-1a1 1 0 1 1-2 0 1 1 0 0 1 2 0Zm-5.5 6A2.5 2.5 0 0 0 2 15v3a2.5 2.5 0 0 0 2.5 2.5h15A2.5 2.5 0 0 0 22 18v-3a2.5 2.5 0 0 0-2.5-2.5h-15ZM6 17.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm4-1a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z"
      />
    </IconBase>
  );
}

export function VolumeOnFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12.7 4.2a1.25 1.25 0 0 0-2.06-.95L6.3 7H3.5A1.5 1.5 0 0 0 2 8.5v7A1.5 1.5 0 0 0 3.5 17h2.8l4.34 3.75a1.25 1.25 0 0 0 2.06-.95V4.2Z" />
      <path d="M16.1 8.15a1 1 0 0 1 1.4.12 5.75 5.75 0 0 1 0 7.46 1 1 0 1 1-1.52-1.3 3.75 3.75 0 0 0 0-4.86 1 1 0 0 1 .12-1.42Z" />
      <path d="M18.95 5.65a1 1 0 0 1 1.41.09 9.25 9.25 0 0 1 0 12.52 1 1 0 1 1-1.5-1.32 7.25 7.25 0 0 0 0-9.88 1 1 0 0 1 .09-1.41Z" />
    </IconBase>
  );
}

export function VolumeOffFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12.7 4.2a1.25 1.25 0 0 0-2.06-.95L6.3 7H3.5A1.5 1.5 0 0 0 2 8.5v7A1.5 1.5 0 0 0 3.5 17h2.8l4.34 3.75a1.25 1.25 0 0 0 2.06-.95V4.2Z" />
      <path d="M15.7 9.29a1 1 0 0 1 1.42 0L18.5 10.67l1.38-1.38a1 1 0 1 1 1.42 1.42L19.91 12.1l1.39 1.38a1 1 0 0 1-1.42 1.42l-1.38-1.39-1.38 1.39a1 1 0 0 1-1.42-1.42l1.39-1.38-1.39-1.39a1 1 0 0 1 0-1.42Z" />
    </IconBase>
  );
}

export function LightbulbOnFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 2a7 7 0 0 0-4.2 12.6c.56.42.95 1.04 1.07 1.73l.08.42A1.5 1.5 0 0 0 10.42 18h3.16a1.5 1.5 0 0 0 1.47-1.25l.08-.42c.12-.69.51-1.31 1.07-1.73A7 7 0 0 0 12 2Z" />
      <path d="M9.5 19.5a1 1 0 0 0 0 2h5a1 1 0 1 0 0-2h-5Z" />
    </IconBase>
  );
}

export function LightbulbOffFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.22 3.22a1 1 0 0 1 1.41 0l15.15 15.15a1 1 0 1 1-1.41 1.41l-2.83-2.83a2.6 2.6 0 0 0-.41.38l-.08.42A1.5 1.5 0 0 1 14.58 19H10.42a1.5 1.5 0 0 1-1.47-1.25l-.08-.42c-.12-.69-.51-1.31-1.07-1.73A7 7 0 0 1 6.08 6.5L4.22 4.63a1 1 0 0 1 0-1.41Zm4.97.89A7 7 0 0 1 18.2 13.7l-9.01-9.59Z" />
      <path d="M9.5 20a1 1 0 1 0 0 2h5a1 1 0 1 0 0-2h-5Z" />
    </IconBase>
  );
}

export function HandFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M11 2.75a1.25 1.25 0 0 1 2.5 0V10h.75V4.25a1.25 1.25 0 0 1 2.5 0V11h.75V6.75a1.25 1.25 0 0 1 2.5 0v7.5A6.75 6.75 0 0 1 13.25 21h-2.1A6.15 6.15 0 0 1 5.7 17.7l-2.25-4.35a1.45 1.45 0 0 1 2.48-1.5l1.57 2.2V5.25a1.25 1.25 0 0 1 2.5 0V10h1V2.75Z" />
    </IconBase>
  );
}

export function RotateCcwFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M5.1 7.6A8.5 8.5 0 1 1 3.7 13.9a1.2 1.2 0 1 1 2.34-.54 6.1 6.1 0 1 0 1.22-5.31l1.78 1.56a.75.75 0 0 1-.5 1.31H3.6a.75.75 0 0 1-.75-.75V5.22a.75.75 0 0 1 1.26-.55l.99.93Z" />
    </IconBase>
  );
}

export function RefreshFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M18.9 7.6A8.5 8.5 0 1 0 20.3 13.9a1.2 1.2 0 1 0-2.34-.54 6.1 6.1 0 1 1-1.22-5.31l-1.78 1.56a.75.75 0 0 0 .5 1.31h4.94a.75.75 0 0 0 .75-.75V5.22a.75.75 0 0 0-1.26-.55l-.99.93Z" />
    </IconBase>
  );
}

export function MaximizeFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.5 3A1.5 1.5 0 0 0 3 4.5v5a1 1 0 0 0 1.7.7l1.8-1.8 2.45 2.45a1 1 0 0 0 1.4-1.4L7.9 7l1.8-1.8A1 1 0 0 0 9 3.5h-4.5Zm15 0H15a1 1 0 0 0-.7 1.7l1.8 1.8-2.45 2.45a1 1 0 1 0 1.4 1.4L17.5 7.9l1.8 1.8A1 1 0 0 0 21 9V4.5A1.5 1.5 0 0 0 19.5 3ZM10.35 13.65a1 1 0 0 0-1.4 0L6.5 16.1l-1.8-1.8A1 1 0 0 0 3 15v4.5A1.5 1.5 0 0 0 4.5 21H9a1 1 0 0 0 .7-1.7l-1.8-1.8 2.45-2.45a1 1 0 0 0 0-1.4Zm3.3 0a1 1 0 0 1 1.4 0l2.45 2.45 1.8-1.8A1 1 0 0 1 21 15v4.5a1.5 1.5 0 0 1-1.5 1.5H15a1 1 0 0 1-.7-1.7l1.8-1.8-2.45-2.45a1 1 0 0 1 0-1.4Z" />
    </IconBase>
  );
}

export function OrbitFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="4.25" />
      <path d="M19.8 6.45a2.1 2.1 0 1 1-2.97-2.97 2.1 2.1 0 0 1 2.97 2.97Z" />
      <path d="M7.17 19.8a2.1 2.1 0 1 1-2.97-2.97 2.1 2.1 0 0 1 2.97 2.97Z" />
      <path d="M12 2.5a9.5 9.5 0 0 0-9.15 12.04 1.1 1.1 0 1 0 2.12-.6A7.3 7.3 0 0 1 12 4.7c.74 0 1.45.11 2.13.32a1.1 1.1 0 0 0 .64-2.1A9.5 9.5 0 0 0 12 2.5Zm9.15 6.96a1.1 1.1 0 1 0-2.12.6A7.3 7.3 0 0 1 12 19.3a7.3 7.3 0 0 1-2.13-.32 1.1 1.1 0 1 0-.64 2.1A9.5 9.5 0 0 0 21.15 9.46Z" />
    </IconBase>
  );
}

export function SwitchboardFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M5 3a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2H5Zm2.5 4.25A1.25 1.25 0 0 1 8.75 6h1.5a1.25 1.25 0 0 1 1.25 1.25v5.5A1.25 1.25 0 0 1 10.25 14h-1.5a1.25 1.25 0 0 1-1.25-1.25v-5.5Zm6 4A1.25 1.25 0 0 1 14.75 10h1.5a1.25 1.25 0 0 1 1.25 1.25v5.5A1.25 1.25 0 0 1 16.25 18h-1.5a1.25 1.25 0 0 1-1.25-1.25v-5.5Z"
      />
    </IconBase>
  );
}

export function ZapFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M13.6 2.2a1 1 0 0 1 .9 1.32L12.65 9h5.6a1 1 0 0 1 .78 1.62l-8.4 10.8a1 1 0 0 1-1.74-.94L10.8 14H5.75a1 1 0 0 1-.79-1.61l7.9-10a1 1 0 0 1 .74-.19Z" />
    </IconBase>
  );
}

export function RadioFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="12" cy="12" r="2.6" />
      <path d="M8.5 8.5a5 5 0 0 0 0 7 1.1 1.1 0 1 1-1.55 1.55 7.2 7.2 0 0 1 0-10.1A1.1 1.1 0 1 1 8.5 8.5Zm7 0a1.1 1.1 0 1 1 1.55-1.55 7.2 7.2 0 0 1 0 10.1 1.1 1.1 0 1 1-1.55-1.55 5 5 0 0 0 0-7Z" />
      <path d="M5.4 5.4a9.4 9.4 0 0 0 0 13.2 1.1 1.1 0 1 1-1.56 1.56 11.6 11.6 0 0 1 0-16.32A1.1 1.1 0 0 1 5.4 5.4Zm13.2 0a1.1 1.1 0 0 1 1.56-1.56 11.6 11.6 0 0 1 0 16.32 1.1 1.1 0 1 1-1.56-1.56 9.4 9.4 0 0 0 0-13.2Z" />
    </IconBase>
  );
}

export function FanFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12.7 2.2c2.8.25 4.9 2.65 4.45 5.35-.28 1.65-1.38 2.86-2.75 3.45 2.02-.72 4.6-.52 6.2.8 1.9 1.6 1.8 4.65-.15 6.1-1.65 1.25-4.1.95-5.65-.45.72 2.02.52 4.6-.8 6.2-1.6 1.9-4.65 1.8-6.1-.15-1.25-1.65-.95-4.1.45-5.65-2.02.72-4.6.52-6.2-.8-1.9-1.6-1.8-4.65.15-6.1 1.65-1.25 4.1-.95 5.65.45-.72-2.02-.52-4.6.8-6.2.98-1.15 2.45-1.85 3.95-1.7Zm-.7 8.3a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Z"
      />
    </IconBase>
  );
}

export function DropletsFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 2.4a1.1 1.1 0 0 1 1.66.08C15.8 5.2 19.5 10.1 19.5 14a7.5 7.5 0 1 1-15 0c0-3.9 3.7-8.8 5.84-11.52A1.1 1.1 0 0 1 12 2.4Z" />
    </IconBase>
  );
}

export function MusicFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M19.5 3.1a1.2 1.2 0 0 1 .5.98v11.17a3.75 3.75 0 1 1-2.2-3.41V7.6l-7.6 1.9v7.75A3.75 3.75 0 1 1 8 13.84V6.2a1.2 1.2 0 0 1 .9-1.16l9.6-2.4a1.2 1.2 0 0 1 1 .46Z" />
    </IconBase>
  );
}

export function CloseFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M6.34 4.93a1 1 0 0 0-1.41 1.41L10.59 12l-5.66 5.66a1 1 0 1 0 1.41 1.41L12 13.41l5.66 5.66a1 1 0 0 0 1.41-1.41L13.41 12l5.66-5.66a1 1 0 0 0-1.41-1.41L12 10.59 6.34 4.93Z" />
    </IconBase>
  );
}

export function ActivityFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M5 3a2.5 2.5 0 0 0-2.5 2.5v13A2.5 2.5 0 0 0 5 21h14a2.5 2.5 0 0 0 2.5-2.5v-13A2.5 2.5 0 0 0 19 3H5Zm5.4 4.1a1 1 0 0 1 .94.67l2.1 6.32 1.15-2.5a1 1 0 0 1 .91-.59H18a1 1 0 1 1 0 2h-1.85l-1.92 4.17a1 1 0 0 1-1.86-.1l-2.08-6.25-1.22 2.94a1 1 0 0 1-.92.62H6a1 1 0 1 1 0-2h1.48l1.99-4.78a1 1 0 0 1 .93-.5Z"
      />
    </IconBase>
  );
}

export function CpuFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M8.5 2a1 1 0 0 1 1 1v2h2V3a1 1 0 1 1 2 0v2h2V3a1 1 0 1 1 2 0v2.12A2.5 2.5 0 0 1 19 7.5v1h2a1 1 0 1 1 0 2h-2v2h2a1 1 0 1 1 0 2h-2v2a2.5 2.5 0 0 1-1.5 2.29V21a1 1 0 1 1-2 0v-2h-2v2a1 1 0 1 1-2 0v-2h-2v2a1 1 0 1 1-2 0v-2.12A2.5 2.5 0 0 1 5 16.5v-1H3a1 1 0 1 1 0-2h2v-2H3a1 1 0 1 1 0-2h2v-2A2.5 2.5 0 0 1 6.5 5.21V3a1 1 0 0 1 2 0v2h0ZM9 9v6h6V9H9Z"
      />
    </IconBase>
  );
}

export function CrosshairFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2a1 1 0 0 1 1 1v1.08A8 8 0 0 1 19.92 11H21a1 1 0 1 1 0 2h-1.08A8 8 0 0 1 13 19.92V21a1 1 0 1 1-2 0v-1.08A8 8 0 0 1 4.08 13H3a1 1 0 1 1 0-2h1.08A8 8 0 0 1 11 4.08V3a1 1 0 0 1 1-1Zm0 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12Zm0 3.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z"
      />
    </IconBase>
  );
}

export function GaugeFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 3a10 10 0 0 0-8.66 15 1.5 1.5 0 0 0 1.3.75h14.72a1.5 1.5 0 0 0 1.3-.75A10 10 0 0 0 12 3Zm4.45 5.55a1 1 0 0 1 0 1.41l-2.66 2.66a2.25 2.25 0 1 1-2.83-1.07l3.38-3.0a1 1 0 0 1 1.41 0h.7Z"
      />
    </IconBase>
  );
}

export function HardDriveFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M5.75 3.5A2.75 2.75 0 0 0 3.1 5.5L2 9.5v8A2.5 2.5 0 0 0 4.5 20h15a2.5 2.5 0 0 0 2.5-2.5v-8l-1.1-4a2.75 2.75 0 0 0-2.65-2H5.75ZM4.5 12h15v5.5h-15V12Zm2.5 2.75a1 1 0 1 0 0 2h5a1 1 0 1 0 0-2H7Zm9.5 1a1 1 0 1 1 2 0 1 1 0 0 1-2 0Z"
      />
    </IconBase>
  );
}

export function LayersFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M11.4 2.7a1.3 1.3 0 0 1 1.2 0l8.2 4.3a1 1 0 0 1 0 1.76l-8.2 4.3a1.3 1.3 0 0 1-1.2 0L3.2 8.76a1 1 0 0 1 0-1.76l8.2-4.3Z" />
      <path d="M3.15 12.1a1 1 0 0 1 1.35-.41L12 15.6l7.5-3.91a1 1 0 1 1 .93 1.77l-7.95 4.15a1.1 1.1 0 0 1-1.02 0l-7.9-4.15a1 1 0 0 1-.41-1.36Z" />
      <path d="M3.15 16.1a1 1 0 0 1 1.35-.41L12 19.6l7.5-3.91a1 1 0 1 1 .93 1.77l-7.95 4.15a1.1 1.1 0 0 1-1.02 0l-7.9-4.15a1 1 0 0 1-.41-1.36Z" />
    </IconBase>
  );
}

export function NetworkFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M9 3.5A1.5 1.5 0 0 1 10.5 2h3A1.5 1.5 0 0 1 15 3.5v3A1.5 1.5 0 0 1 13.5 8H13v3h4.5A1.5 1.5 0 0 1 19 12.5V15h.5a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5h-3a1.5 1.5 0 0 1-1.5-1.5v-3a1.5 1.5 0 0 1 1.5-1.5h.5v-2H7v2h.5A1.5 1.5 0 0 1 9 16.5v3A1.5 1.5 0 0 1 7.5 21h-3A1.5 1.5 0 0 1 3 19.5v-3A1.5 1.5 0 0 1 4.5 15H5v-2.5A1.5 1.5 0 0 1 6.5 11H11V8h-.5A1.5 1.5 0 0 1 9 6.5v-3Z" />
    </IconBase>
  );
}

export function ThermometerFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 2a3.25 3.25 0 0 0-3.25 3.25v7.93a5.25 5.25 0 1 0 6.5 0V5.25A3.25 3.25 0 0 0 12 2Zm0 15.5a2 2 0 1 1 0-4 2 2 0 0 1 0 4Z" />
    </IconBase>
  );
}

export function WifiOnFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12 4.5c4.33 0 8.27 1.66 11.2 4.38a1.15 1.15 0 0 1-1.56 1.68A13.86 13.86 0 0 0 12 6.8c-3.7 0-7.08 1.43-9.64 3.76A1.15 1.15 0 0 1 .8 8.88C3.73 6.16 7.67 4.5 12 4.5Zm0 4.8c2.95 0 5.65 1.12 7.68 2.97a1.15 1.15 0 0 1-1.55 1.7A9.15 9.15 0 0 0 12 11.6a9.15 9.15 0 0 0-6.13 2.37 1.15 1.15 0 0 1-1.55-1.7A11.45 11.45 0 0 1 12 9.3Zm0 4.8c1.6 0 3.05.6 4.16 1.58a1.15 1.15 0 1 1-1.52 1.72 4.35 4.35 0 0 0-5.28 0 1.15 1.15 0 0 1-1.52-1.72A6.65 6.65 0 0 1 12 14.1Zm0 4.1a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 0 1 0-3.8Z" />
    </IconBase>
  );
}

export function WifiOffFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.22 3.22a1 1 0 0 1 1.41 0l15.15 15.15a1 1 0 1 1-1.41 1.41l-3.04-3.04a1.1 1.1 0 0 1-.17-.14 4.35 4.35 0 0 0-5.28 0 1.15 1.15 0 0 1-1.52-1.72 6.6 6.6 0 0 1 4.1-1.56l-2.05-2.05a9.15 9.15 0 0 0-5.54 2.4 1.15 1.15 0 0 1-1.55-1.7 11.4 11.4 0 0 1 5.2-2.7L4.22 4.63a1 1 0 0 1 0-1.41Zm8.95 1.33c3.92.25 7.48 1.84 10.03 4.33a1.15 1.15 0 0 1-1.56 1.68A13.86 13.86 0 0 0 14.3 7l-1.13-2.45ZM12 18.2a1.9 1.9 0 1 1 0 3.8 1.9 1.9 0 0 1 0-3.8Z" />
    </IconBase>
  );
}

export function AlertFill(props: IconProps) {
  return (
    <IconBase {...props}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M10.27 3.74a2 2 0 0 1 3.46 0l8.04 13.9A2 2 0 0 1 20.04 20.6H3.96a2 2 0 0 1-1.73-2.96l8.04-13.9ZM12 8.75a1.1 1.1 0 0 1 1.1 1.1v3.9a1.1 1.1 0 1 1-2.2 0v-3.9a1.1 1.1 0 0 1 1.1-1.1Zm0 9.15a1.25 1.25 0 1 0 0-2.5 1.25 1.25 0 0 0 0 2.5Z"
      />
    </IconBase>
  );
}
