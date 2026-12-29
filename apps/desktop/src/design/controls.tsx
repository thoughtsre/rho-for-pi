import {
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  useId,
} from "react";
import { classes } from "./attributes.ts";
import { Icon, type IconName } from "./icons.tsx";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Use `launch` only to start Pi. */
  kind?: "standard" | "launch" | "main" | "quiet" | "delete";
  size?: "md" | "sm";
  icon?: IconName;
  /** What a screen reader says. Needed when there is an icon and no words. */
  label?: string | undefined;
}

export function Button({
  kind = "standard",
  size,
  icon,
  label,
  children,
  className,
  ...rest
}: ButtonProps) {
  const only = icon && !children;
  return (
    <button
      type="button"
      {...rest}
      className={classes(
        "rho-btn",
        kind !== "standard" && `is-${kind}`,
        size === "sm" && "is-sm",
        only && "is-icon",
        className,
      )}
      aria-label={label}
      title={only ? label : rest.title}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement>;

export interface TextFieldProps extends InputProps {
  label: string;
  hint?: ReactNode;
  /** Replaces the hint. */
  error?: ReactNode;
  mono?: boolean;
  /** A button beside the field. */
  action?: ReactNode;
}

export function TextField({
  label,
  hint,
  error,
  mono,
  action,
  className,
  ...rest
}: TextFieldProps) {
  const id = useId();
  const note = error || hint;
  const input = (
    <input
      type="text"
      autoComplete="off"
      autoCorrect="off"
      autoCapitalize="off"
      spellCheck={false}
      {...rest}
      id={id}
      className={classes("rho-input", mono && "is-mono")}
      aria-invalid={error ? true : undefined}
      aria-describedby={note ? `${id}-note` : undefined}
    />
  );
  return (
    <div className={classes("rho-field", className)}>
      <label className="t-label" htmlFor={id}>
        {label}
      </label>
      {action ? (
        <div className="field-action">
          {input}
          {action}
        </div>
      ) : (
        input
      )}
      {note && (
        <p
          id={`${id}-note`}
          className={classes("t-cap", Boolean(error) && "rho-error")}
        >
          {note}
        </p>
      )}
    </div>
  );
}

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  /** Show the label above it, and not only to a screen reader. */
  labelled?: boolean;
  options: { value: string; label: string }[];
}

export function Select({
  label,
  labelled = true,
  options,
  className,
  ...rest
}: SelectProps) {
  const id = useId();
  const select = (
    <select
      {...rest}
      id={id}
      className="rho-input rho-select"
      aria-label={labelled ? undefined : label}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
  return (
    <div className={classes("rho-field", className)}>
      {labelled && (
        <label className="t-label" htmlFor={id}>
          {label}
        </label>
      )}
      {select}
    </div>
  );
}

export function SearchField({
  label = "Search",
  ...rest
}: InputProps & { label?: string }) {
  return (
    <div className="rho-search">
      <Icon name="search" />
      <input
        type="search"
        placeholder={label}
        {...rest}
        className="rho-input"
        aria-label={label}
      />
    </div>
  );
}

export interface ChoiceProps extends Omit<InputProps, "type" | "role"> {
  children: ReactNode;
  note?: ReactNode;
}

/** A control with its words beside it. The whole line can be clicked. */
function Choice({
  children,
  note,
  className,
  ...input
}: ChoiceProps & { type: string; role?: string; look: string }) {
  const { look, ...rest } = input;
  return (
    <label className={classes("rho-pick", className)}>
      <input {...rest} className={look} />
      <span className="rho-grow">
        {children}
        {note && <span className="t-cap choice-note">{note}</span>}
      </span>
    </label>
  );
}

export const Checkbox = (props: ChoiceProps) => (
  <Choice {...props} type="checkbox" look="rho-check" />
);
export const Radio = (props: ChoiceProps) => (
  <Choice {...props} type="radio" look="rho-radio" />
);
export const Switch = (props: ChoiceProps) => (
  <Choice {...props} type="checkbox" role="switch" look="rho-switch" />
);

/** A checkbox in a table, named by its column and row. */
export function TableCheck({
  label,
  ...rest
}: Omit<InputProps, "type"> & { label: string }) {
  return (
    <input {...rest} type="checkbox" className="rho-check" aria-label={label} />
  );
}

export interface SegmentedProps<Value extends string> {
  label: string;
  options: { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
  size?: "md" | "sm";
}

export function Segmented<Value extends string>({
  label,
  options,
  value,
  onChange,
  size,
}: SegmentedProps<Value>) {
  return (
    // A fieldset brings its own border and layout.
    // biome-ignore lint/a11y/useSemanticElements: see above
    <div
      className={classes("rho-seg", size === "sm" && "is-sm")}
      role="group"
      aria-label={label}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
