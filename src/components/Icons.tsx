/** 内联 SVG 图标：无外部字体依赖，随 currentColor 变色。 */

type Props = { size?: number };

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.4,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
});

export const PinIcon = ({ size = 13 }: Props) => (
  <svg {...base(size)}>
    <path d="M6 2h4l-.6 3.2 2.1 2.1H4.5l2.1-2.1L6 2Z" />
    <path d="M8 7.3V14" />
  </svg>
);

export const CollapseIcon = ({ size = 13 }: Props) => (
  <svg {...base(size)}>
    <path d="M4 6.5 8 10l4-3.5" />
  </svg>
);

export const ExpandIcon = ({ size = 13 }: Props) => (
  <svg {...base(size)}>
    <path d="M4 9.5 8 6l4 3.5" />
  </svg>
);

export const MinimizeIcon = ({ size = 13 }: Props) => (
  <svg {...base(size)}>
    <path d="M3.5 8.5h9" />
  </svg>
);

export const FullscreenIcon = ({ size = 13 }: Props) => (
  <svg {...base(size)}>
    <path d="M3 6V3h3M13 10v3h-3M13 6V3h-3M3 10v3h3" />
  </svg>
);

export const ExitFullscreenIcon = ({ size = 13 }: Props) => (
  <svg {...base(size)}>
    <path d="M6 3v3H3M10 13v-3h3M10 3v3h3M6 13v-3H3" />
  </svg>
);

export const CloseIcon = ({ size = 13 }: Props) => (
  <svg {...base(size)}>
    <path d="M4 4l8 8M12 4l-8 8" />
  </svg>
);

export const SettingsIcon = ({ size = 13 }: Props) => (
  <svg {...base(size)}>
    <circle cx="8" cy="8" r="2.1" />
    <path d="M8 1.6v1.6M8 12.8v1.6M14.4 8h-1.6M3.2 8H1.6M12.5 3.5l-1.1 1.1M4.6 11.4l-1.1 1.1M12.5 12.5l-1.1-1.1M4.6 4.6 3.5 3.5" />
  </svg>
);

export const CopyIcon = ({ size = 12 }: Props) => (
  <svg {...base(size)}>
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
    <path d="M10.5 3.5A1.5 1.5 0 0 0 9 2H4a1.5 1.5 0 0 0-1.5 1.5v5A1.5 1.5 0 0 0 4 10" />
  </svg>
);

export const CheckIcon = ({ size = 12 }: Props) => (
  <svg {...base(size)}>
    <path d="M3 8.5 6.3 12 13 4.5" />
  </svg>
);

export const ClearIcon = ({ size = 12 }: Props) => (
  <svg {...base(size)}>
    <path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" />
  </svg>
);

export const SwapIcon = ({ size = 12 }: Props) => (
  <svg {...base(size)}>
    <path d="M2.5 5.5h9L9 3M13.5 10.5h-9L7 13" />
  </svg>
);

export const ResetIcon = ({ size = 13 }: Props) => (
  <svg {...base(size)}>
    <path d="M13 8a5 5 0 1 1-1.6-3.7" />
    <path d="M13.2 2.6v2.8h-2.8" />
  </svg>
);

export const BackIcon = ({ size = 13 }: Props) => (
  <svg {...base(size)}>
    <path d="M9.5 3 5 8l4.5 5" />
  </svg>
);
