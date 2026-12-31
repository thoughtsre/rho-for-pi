import { named } from "./attributes.ts";

/** The paths of each 16 px icon. */
const ICONS = {
  terminal: ["M3 4.5L6.5 8 3 11.5M8.5 11.5H13"],
  plus: ["M8 3v10M3 8h10"],
  search: [
    "M11.5 7a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0z",
    "M10.5 10.5L13.5 13.5",
  ],
  folder: [
    "M2.5 4.5a1 1 0 0 1 1-1h3l1.5 2h4.5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z",
  ],
  library: ["M3 2.5v11M6.5 2.5v11M10 3l3 10.3"],
  profiles: [
    "M2.5 4.5h6M12 4.5h1.5M2.5 11.5H4M7.5 11.5h6",
    "M11.9 4.5a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 0 1 3.4 0z",
    "M7.5 11.5a1.7 1.7 0 1 1-3.4 0 1.7 1.7 0 0 1 3.4 0z",
  ],
  models: [
    "M3.9 3h8.2a1.4 1.4 0 0 1 1.4 1.4v1.4a1.4 1.4 0 0 1-1.4 1.4H3.9a1.4 1.4 0 0 1-1.4-1.4V4.4A1.4 1.4 0 0 1 3.9 3z",
    "M3.9 8.8h8.2a1.4 1.4 0 0 1 1.4 1.4v1.4a1.4 1.4 0 0 1-1.4 1.4H3.9a1.4 1.4 0 0 1-1.4-1.4v-1.4a1.4 1.4 0 0 1 1.4-1.4z",
    "M5 5.1h.01M5 10.9h.01",
  ],
  services: ["M6 2.5V5M10 2.5V5M4.2 5h7.6v2a3.8 3.8 0 0 1-7.6 0zM8 10.8v2.7"],
  import: ["M8 2.5v7M5 6.8L8 9.8l3-3M3 12.8h10"],
  info: ["M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0z", "M8 7.6V11M8 5h.01"],
  warning: ["M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0z", "M8 5v3.4M8 11h.01"],
  more: ["M3.5 8h.01M8 8h.01M12.5 8h.01"],
  // The screens use these, but the design system doesn't list them.
  chat: [
    "M3.2 3.2h9.6a1.2 1.2 0 0 1 1.2 1.2v5.4a1.2 1.2 0 0 1-1.2 1.2H8.2L5 13.6V11H3.2A1.2 1.2 0 0 1 2 9.8V4.4a1.2 1.2 0 0 1 1.2-1.2z",
  ],
  sandbox: ["M8 2l5.2 3v6L8 14l-5.2-3V5z", "M2.8 5L8 8l5.2-3M8 8v6"],
  pulse: ["M1.8 8h3L6.6 3.8l3 8.4L11.2 8h3"],
  key: [
    "M8.3 10.6a2.9 2.9 0 1 1-5.8 0 2.9 2.9 0 0 1 5.8 0z",
    "M7.5 8.5L13 3M10.6 5.4l2 2",
  ],
  layers: [
    "M8 2.5l5.5 2.8L8 8.1 2.5 5.3z",
    "M2.5 8.2L8 11l5.5-2.8M2.5 11L8 13.8l5.5-2.8",
  ],
  lock: [
    "M4.8 7h6.4a1.6 1.6 0 0 1 1.6 1.6v3.3a1.6 1.6 0 0 1-1.6 1.6H4.8a1.6 1.6 0 0 1-1.6-1.6V8.6A1.6 1.6 0 0 1 4.8 7z",
    "M5.4 7V5.2a2.6 2.6 0 0 1 5.2 0V7",
  ],
  check: ["M4 8.4l2.7 2.7L12 5.4"],
  cross: ["M5 5l6 6M11 5l-6 6"],
  dash: ["M4.5 8h7"],
};

export type IconName = keyof typeof ICONS;

export interface IconProps {
  name: IconName;
  size?: number;
  label?: string | undefined;
}

export function Icon({ name, size = 16, label }: IconProps) {
  return (
    // biome-ignore lint/a11y/noSvgWithoutTitle: `named` gives it a label, or hides it
    <svg
      className="rho-icon"
      style={{
        width: size,
        height: size,
        ...(name === "more" && { strokeWidth: 2.2 }),
      }}
      viewBox="0 0 16 16"
      {...named(label)}
    >
      {ICONS[name].map((path) => (
        <path key={path} d={path} />
      ))}
    </svg>
  );
}
