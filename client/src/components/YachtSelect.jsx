// A drop-in replacement for the yacht <select>: it opens with the FULL list, exactly
// like a dropdown, and you can also type in the same box to filter the list.
//   - click / focus  -> every yacht is listed
//   - type           -> only yachts matching all typed words are listed
//   - arrows + Enter, Esc, Tab all work; clicking outside restores the selected yacht
// onChange receives a select-style event ({ target: { name, value } }), so existing
// handlers keep working unchanged.
import React, { useEffect, useMemo, useRef, useState } from "react";

export default function YachtSelect({
  yachts = [],
  value,
  onChange,
  className = "",
  name = "yachtId",
  placeholder = "— Select —",
  required = false,
}) {
  const items = useMemo(
    () => yachts.map((y) => ({ id: y.id || y._id, name: y.name || "" })),
    [yachts]
  );
  const selected = items.find((y) => String(y.id) === String(value));

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(null); // null = nothing typed: show the selected name
  const [active, setActive] = useState(0);
  const wrapRef = useRef(null);

  const shown = useMemo(() => {
    const words = (query || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return items;
    return items.filter((y) => words.every((w) => y.name.toLowerCase().includes(w)));
  }, [items, query]);

  useEffect(() => {
    if (!open) return undefined;
    const outside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
        setQuery(null);
      }
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("touchstart", outside);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("touchstart", outside);
    };
  }, [open]);

  const choose = (y) => {
    onChange({ target: { name, value: y.id } });
    setOpen(false);
    setQuery(null);
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, Math.max(shown.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      if (shown[active]) choose(shown[active]);
    } else if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false);
      setQuery(null);
    }
  };

  return (
    <div ref={wrapRef} style={{ position: "relative" }}>
      {/* keeps the browser's native "required" check working */}
      <input
        tabIndex={-1}
        aria-hidden="true"
        required={required}
        value={value || ""}
        onChange={() => {}}
        style={{ position: "absolute", opacity: 0, width: 1, height: 1, bottom: 0, left: 0, pointerEvents: "none" }}
      />
      <input
        type="text"
        className={className}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        placeholder={placeholder}
        value={query ?? selected?.name ?? ""}
        onFocus={(e) => {
          setOpen(true);
          setActive(0);
          e.target.select();
        }}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
        style={{ paddingRight: 28, cursor: "pointer" }}
      />
      <span
        aria-hidden="true"
        style={{ position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", pointerEvents: "none", fontSize: 10, color: "#64748b" }}
      >
        ▼
      </span>

      {open && (
        <ul
          role="listbox"
          style={{
            position: "absolute", top: "calc(100% + 2px)", left: 0, right: 0, zIndex: 1050,
            maxHeight: 240, overflowY: "auto", margin: 0, padding: 4, listStyle: "none",
            background: "#fff", border: "1px solid #cbd5e1", borderRadius: 8,
            boxShadow: "0 8px 24px rgba(15,23,42,0.15)",
          }}
        >
          {shown.length === 0 ? (
            <li style={{ padding: "8px 12px", color: "#94a3b8", fontSize: "0.85rem" }}>No yachts match</li>
          ) : (
            shown.map((y, i) => (
              <li
                key={y.id}
                role="option"
                aria-selected={selected?.id === y.id}
                onMouseDown={(e) => {
                  e.preventDefault(); // keep focus, then pick
                  choose(y);
                }}
                onMouseEnter={() => setActive(i)}
                style={{
                  padding: "8px 12px", borderRadius: 6, cursor: "pointer", fontSize: "0.88rem",
                  background: i === active ? "#e0f2fe" : selected?.id === y.id ? "#f1f5f9" : "transparent",
                  fontWeight: selected?.id === y.id ? 700 : 400, color: "#0f172a",
                }}
              >
                {y.name}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
