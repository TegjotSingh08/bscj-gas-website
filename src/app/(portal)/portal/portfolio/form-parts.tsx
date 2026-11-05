"use client";

/** Shared form furniture for the portfolio screens. Presentation only. */

export const fieldClass =
  "mt-1.5 min-h-12 w-full rounded-xl border border-edge bg-white px-4 py-3 text-base text-navy-900 placeholder:text-navy-700/60 focus:border-navy-900 focus:outline-none";

export const primaryClass =
  "min-h-12 rounded-xl bg-flame-500 px-6 py-3 text-base font-bold text-navy-900 hover:bg-flame-400 disabled:opacity-60";

export const secondaryClass =
  "min-h-12 rounded-xl border border-edge px-5 py-2.5 text-sm font-bold text-navy-900 hover:border-navy-600";

export function Field({
  name,
  label,
  type = "text",
  required = false,
  defaultValue,
  placeholder,
  hint,
  error,
  readOnly = false,
  value,
  onValueChange,
}: {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  defaultValue?: string;
  placeholder?: string;
  hint?: string;
  error?: string;
  readOnly?: boolean;
  /** Controlled use: the form keeps the value, so a refused submit cannot reset it. */
  value?: string;
  onValueChange?: (value: string) => void;
}) {
  return (
    <div>
      <label htmlFor={name} className="block text-sm font-bold text-navy-900">
        {label}
        {required && <span className="text-flame-700"> (required)</span>}
      </label>
      <input
        id={name}
        name={name}
        type={type}
        required={required}
        {...(value !== undefined ? { value, onChange: (e: React.ChangeEvent<HTMLInputElement>) => onValueChange?.(e.target.value) } : { defaultValue })}
        placeholder={placeholder}
        readOnly={readOnly}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${name}-error` : hint ? `${name}-hint` : undefined}
        className={readOnly ? `${fieldClass} bg-navy-50` : fieldClass}
      />
      {hint && !error && (
        <p id={`${name}-hint`} className="mt-1 text-sm text-navy-700">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${name}-error`} className="mt-1.5 text-sm font-semibold text-flame-700">
          {error}
        </p>
      )}
    </div>
  );
}

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "error";
  children: React.ReactNode;
}) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={
        tone === "error"
          ? "mb-4 rounded-xl border border-flame-500 bg-flame-400/10 px-4 py-3 text-sm font-semibold text-navy-900"
          : "mb-4 rounded-xl border border-navy-200 bg-navy-50 px-4 py-3 text-sm font-semibold text-navy-900"
      }
    >
      {children}
    </p>
  );
}
