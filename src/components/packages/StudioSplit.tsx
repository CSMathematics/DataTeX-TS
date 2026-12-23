import { useEffect, useRef, useState, type ReactNode } from "react";
import { ActionIcon, Button, Group, SegmentedControl, Tooltip } from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faRightLeft, faExpand, faCompress } from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";
import "./studioSplit.css";

export function StudioSplit({ children, panel, showCode, canvas = false }: {
  children: ReactNode; panel: ReactNode; showCode: number; canvas?: boolean;
}) {
  const { t } = useTranslation();
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(canvas ? 66 : 60);
  const [reverse, setReverse] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [view, setView] = useState("form");
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!host.current || typeof ResizeObserver === "undefined") return;
    const threshold = canvas ? 1160 : 850;
    setNarrow(host.current.clientWidth < threshold);
    const observer = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < threshold));
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, [Boolean(panel), canvas]);
  useEffect(() => { if (showCode) setView("code"); }, [showCode]);
  const resize = (value: number) => setWidth(Math.min(70, Math.max(32, Math.round(value))));
  const swap = t("packageStudio.live.swap", { defaultValue: "Swap panels" });
  const expand = t("packageStudio.live.expand", { defaultValue: "Toggle full code view" });
  if (!panel && !canvas) return <div style={{ flex: 1, minHeight: 0, padding: 12 }}>{children}</div>;
  return <div ref={host} className="studio-split">
    {panel && narrow && <Group p={6} justify="space-between">
      <SegmentedControl size="xs" value={view} onChange={setView} data={[
        { value: "form", label: canvas ? t("packageStudio.live.canvas", { defaultValue: "Canvas" }) :
          t("packageStudio.live.controls", { defaultValue: "Controls" }) },
        { value: "code", label: "LaTeX" },
      ]} />
      {!canvas && view === "form" && <Button size="compact-xs" variant="subtle" onClick={() => setView("code")}>
        {t("packageStudio.live.review", { defaultValue: "Review changes" })}
      </Button>}
    </Group>}
    <div className="studio-columns" style={{ flexDirection: reverse ? "row-reverse" : "row" }}>
      <div className={canvas ? "studio-canvas" : "studio-form"} style={{ width: !panel || narrow ? "100%" : `${width}%` }}
        hidden={Boolean(panel) && (narrow ? view !== "form" : full)}>{children}</div>
      {panel && !narrow && !full && <div role="separator" aria-orientation="vertical" aria-label="LaTeX"
        aria-valuenow={width} aria-valuemin={32} aria-valuemax={70} tabIndex={0} className="studio-handle"
        onPointerDown={event => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={event => {
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
          const rect = host.current!.getBoundingClientRect();
          const percent = 100 * (event.clientX - rect.left) / rect.width;
          resize(reverse ? 100 - percent : percent);
        }} onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
          event.preventDefault();
          resize(width + ((event.key === "ArrowRight") !== reverse ? 3 : -3));
        }} />}
      {panel && <section className="studio-panel" hidden={narrow && view !== "code"}>
        {!narrow && <Group gap={3} className="studio-panel-actions">
          {!full && <Tooltip label={swap}><ActionIcon aria-label={swap} size="sm" variant="subtle"
            color="var(--app-text-muted)" onClick={() => setReverse(!reverse)}><FontAwesomeIcon icon={faRightLeft} /></ActionIcon></Tooltip>}
          <Tooltip label={expand}><ActionIcon aria-label={expand} size="sm" variant="subtle" color="var(--app-text-muted)"
            onClick={() => setFull(!full)}><FontAwesomeIcon icon={full ? faCompress : faExpand} /></ActionIcon></Tooltip>
        </Group>}
        {panel}
      </section>}
    </div>
  </div>;
}
