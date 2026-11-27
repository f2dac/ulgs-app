"use client";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * A text field with a dropdown of suggestions. Unlike a <datalist>, opening it shows the whole list even
 * when the field already holds a value, and it looks the same in light and dark themes.
 */
export function Combobox({
  id,
  value,
  onChange,
  options,
  placeholder,
  ariaLabel,
  className,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  options: string[];
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useMemo(() => {
    const q = typed ? value.trim().toLowerCase() : "";
    return (q ? options.filter((o) => o.toLowerCase().includes(q)) : options).slice(0, 300);
  }, [options, value, typed]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  function pick(v: string) {
    onChange(v);
    setOpen(false);
    setTyped(false);
  }

  const listId = id ? `${id}-list` : undefined;
  return (
    <div ref={box} className={cn("relative", className)}>
      <Input
        id={id}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        className="pr-9 font-mono text-[13px]"
        onFocus={() => {
          setTyped(false);
          setOpen(true);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setTyped(true);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, list.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && open && list[active]) {
            e.preventDefault();
            pick(list[active]!);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={`Show models${ariaLabel ? ` for ${ariaLabel}` : ""}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          setTyped(false);
          setOpen(!open);
        }}
        className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted"
      >
        <ChevronDown className="size-4" />
      </button>
      {open && list.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-50 mt-1 max-h-64 w-full overflow-auto rounded-md border bg-card p-1 shadow-lg"
        >
          {list.map((o, i) => (
            <li
              key={o}
              role="option"
              aria-selected={o === value}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(o)}
              onMouseEnter={() => setActive(i)}
              className={cn(
                "flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 font-mono text-[12.5px]",
                i === active ? "bg-accent text-primary" : "text-foreground",
              )}
            >
              <span className="truncate">{o}</span>
              {o === value && <Check className="size-3.5 shrink-0" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
