import { useEffect, useRef } from "react";

export type Tab = { label: string; link: string; current: boolean };

type Props = { label: string; tabs: Tab[] };

export function Tabs({ label, tabs }: Props) {
  const nav = useRef<HTMLElement>(null);
  const current = tabs.find(({ current }) => current)?.link;

  // On narrow screens the tabs scroll sideways.
  useEffect(() => {
    const show = () =>
      nav.current
        ?.querySelector("[aria-current]")
        ?.scrollIntoView({ block: "nearest", inline: "center" });
    show();
    // They get wider once their font has loaded.
    void document.fonts.ready.then(show);
  }, [current]);

  return (
    <nav className="tabs" ref={nav} aria-label={label}>
      {tabs.map(({ label, link, current }) => (
        <a key={label} href={link} aria-current={current ? "page" : undefined}>
          {label}
        </a>
      ))}
    </nav>
  );
}
