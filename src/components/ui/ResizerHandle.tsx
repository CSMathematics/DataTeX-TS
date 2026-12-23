import { useEffect, useLayoutEffect, useRef } from "react";
import type React from "react";
import { Box } from "@mantine/core";

type ResizeKey =
  | "ArrowLeft"
  | "ArrowRight"
  | "ArrowUp"
  | "ArrowDown"
  | "Home"
  | "End";

interface ResizerHandleProps {
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => void;
  orientation?: "vertical" | "horizontal";
  label?: string;
  controls?: string;
  value?: number;
  min?: number;
  max?: number;
  getKeyboardRange?: (handle: HTMLElement) => {
    value: number;
    min: number;
    max: number;
  } | null;
  onKeyboardResize?: (
    key: ResizeKey,
    shiftKey: boolean,
    handle: HTMLElement,
  ) => number | void;
}

export const ResizerHandle: React.FC<ResizerHandleProps> = ({
  onPointerDown,
  orientation = "vertical",
  label,
  controls,
  value,
  min,
  max,
  getKeyboardRange,
  onKeyboardResize,
}) => {
  const handleRef = useRef<HTMLDivElement>(null);
  const syncFrameRef = useRef<number | null>(null);
  const syncTargetRef = useRef<HTMLElement | null>(null);

  const syncKeyboardRange = (element: HTMLElement) => {
    const range = getKeyboardRange?.(element);
    if (!range) return;
    const setAttributeIfChanged = (name: string, value: string) => {
      if (element.getAttribute(name) !== value) {
        element.setAttribute(name, value);
      }
    };
    setAttributeIfChanged("aria-valuenow", String(Math.round(range.value)));
    setAttributeIfChanged("aria-valuemin", String(Math.round(range.min)));
    setAttributeIfChanged("aria-valuemax", String(Math.round(range.max)));
  };

  useLayoutEffect(() => {
    if (onKeyboardResize && getKeyboardRange && handleRef.current) {
      syncKeyboardRange(handleRef.current);
    }
  }, [getKeyboardRange, onKeyboardResize]);

  useEffect(
    () => () => {
      if (syncFrameRef.current !== null) {
        cancelAnimationFrame(syncFrameRef.current);
      }
      syncFrameRef.current = null;
      syncTargetRef.current = null;
    },
    [],
  );

  const scheduleValueSync = (handle: HTMLElement) => {
    syncTargetRef.current = handle;
    if (syncFrameRef.current !== null) return;
    syncFrameRef.current = requestAnimationFrame(() => {
      syncFrameRef.current = null;
      const target = syncTargetRef.current;
      syncTargetRef.current = null;
      if (target) syncKeyboardRange(target);
    });
  };

  const updateValueFromPointer = (event: React.PointerEvent<HTMLElement>) => {
    // Hover must not read layout or write ARIA attributes on every mouse move.
    if (event.type === "pointermove" && event.buttons === 0) return;
    scheduleValueSync(event.currentTarget);
  };

  return (
    <Box
      ref={handleRef}
      className={`resize-handle resize-handle--${orientation}`}
      onPointerDown={onPointerDown}
      onPointerMove={onKeyboardResize ? updateValueFromPointer : undefined}
      onPointerUp={onKeyboardResize ? updateValueFromPointer : undefined}
      onFocus={
        onKeyboardResize && getKeyboardRange
          ? (event: React.FocusEvent<HTMLElement>) =>
              syncKeyboardRange(event.currentTarget)
          : undefined
      }
      onKeyDown={
        onKeyboardResize
          ? (event: React.KeyboardEvent<HTMLElement>) => {
              const supportedKeys: readonly ResizeKey[] =
                orientation === "vertical"
                  ? ["ArrowLeft", "ArrowRight", "Home", "End"]
                  : ["ArrowUp", "ArrowDown", "Home", "End"];
              if (!(supportedKeys as readonly string[]).includes(event.key)) {
                return;
              }
              event.preventDefault();
              const nextValue = onKeyboardResize(
                event.key as ResizeKey,
                event.shiftKey,
                event.currentTarget,
              );
              if (typeof nextValue === "number") {
                event.currentTarget.setAttribute(
                  "aria-valuenow",
                  String(Math.round(nextValue)),
                );
                syncKeyboardRange(event.currentTarget);
              }
            }
          : undefined
      }
      role="separator"
      aria-label={label}
      aria-controls={controls}
      aria-orientation={orientation}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={onKeyboardResize ? 0 : undefined}
    />
  );
};
