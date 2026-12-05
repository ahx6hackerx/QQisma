import { useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router-dom";

export interface TabItem {
  to: string;
  label: string;
  end?: boolean;
}

export function Tabs({ items, label = "أقسام العقار" }: { items: TabItem[]; label?: string }) {
  const rail = useRef<HTMLDivElement>(null);
  const { pathname } = useLocation();

  // Opening a section straight from the sidebar (or a deep link) would leave
  // the rail scrolled to its first tab on a phone, hiding the active one.
  useEffect(() => {
    rail.current?.querySelector<HTMLElement>("[data-active='true']")?.scrollIntoView({
      block: "nearest",
      inline: "center",
    });
  }, [pathname]);

  return (
    <div className="border-b border-ink-100">
      {/*
        Phones: the rail scrolls sideways, every tab the same width (equal
        ratio) with its label on up to two lines, so a long name like
        «المستأجرون والصيانة» never squeezes its neighbours.
        Tablets and up: natural widths in one row, still scrollable if needed.
      */}
      <nav
        ref={rail}
        aria-label={label}
        className="scrollbar-none flex snap-x snap-mandatory gap-1 overflow-x-auto"
      >
        {items.map((item) => {
          const active = item.end
            ? pathname === item.to
            : pathname === item.to || pathname.startsWith(`${item.to}/`);
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              data-active={active}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-[3.5rem] min-w-[6.5rem] flex-1 basis-0 snap-start items-center justify-center border-b-2 px-2 py-2 text-center text-[13px] font-medium leading-tight transition-colors sm:min-h-0 sm:min-w-0 sm:flex-none sm:basis-auto sm:whitespace-nowrap sm:px-3 sm:py-3 sm:text-sm ${
                active
                  ? "border-brass-500 text-ink-800"
                  : "border-transparent text-ink-400 hover:text-ink-600"
              }`}
            >
              {item.label}
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
