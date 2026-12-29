import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { StrictMode, useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WorkspacePane } from "../workspace/WorkspacePane";
import { EditorDatabaseLayout } from "./EditorDatabaseLayout";

afterEach(cleanup);

function Editor({ external }: { external?: HTMLElement | null }) {
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  return (
    <>
      <div ref={setSlot} />
      <WorkspacePane target={external === undefined ? slot : external} prewarm>
        <textarea aria-label="Source" />
      </WorkspacePane>
    </>
  );
}

describe("editor pane lifetime", () => {
  it("preserves unsaved input and selection as the database opens, moves and closes", () => {
    const resizeWidth = vi.fn();
    const resizeHeight = vi.fn();
    const dispose = vi.fn();
    function EditorSession() {
      useEffect(() => () => { dispose(); }, []);
      return <Editor />;
    }
    const layout = (position: "left" | "bottom", open = true, parked = false) => (
      <StrictMode>
        <MantineProvider env="test">
          <EditorDatabaseLayout
            parked={parked}
            position={position}
            database={open && <div>Database</div>}
            onResizeWidth={resizeWidth}
            onResizeHeight={resizeHeight}
          >
            <EditorSession />
          </EditorDatabaseLayout>
        </MantineProvider>
      </StrictMode>
    );
    const view = render(layout("bottom", false));
    dispose.mockClear();
    const source = view.getByLabelText("Source") as HTMLTextAreaElement;
    fireEvent.change(source, { target: { value: "unsaved text" } });
    source.setSelectionRange(2, 6);
    for (const position of ["bottom", "left", "bottom"] as const) {
      view.rerender(layout(position));
      const handle = view.container.querySelector(".resize-handle")!;
      expect(handle.nextElementSibling).toContainElement(view.getByText("Database"));
      fireEvent.pointerDown(handle);
      expect(view.getByLabelText("Source")).toBe(source);
    }
    view.rerender(layout("left", false, true));
    expect(source.closest("[inert]")).toBeTruthy();
    expect(source).not.toBeVisible();
    view.rerender(layout("left", false));
    expect(source.closest("[inert]")).toBeNull();
    expect(source).toBeVisible();
    expect(view.getByLabelText("Source")).toBe(source);
    expect(source).toHaveValue("unsaved text");
    expect([source.selectionStart, source.selectionEnd]).toEqual([2, 6]);
    expect(dispose).not.toHaveBeenCalled();
    expect(resizeWidth).toHaveBeenCalledTimes(1);
    expect(resizeHeight).toHaveBeenCalledTimes(2);
  });

  it("keeps database content mounted while closed and preserves the left layout", () => {
    const noop = vi.fn();
    const view = render(
      <EditorDatabaseLayout
        position="left"
        open={false}
        database={<div>Database</div>}
        onResizeWidth={noop}
        onResizeHeight={noop}
      >
        <textarea aria-label="Source" />
      </EditorDatabaseLayout>,
    );
    const panel = view.container.querySelector(".database-left-panel")!;
    expect(panel).toHaveAttribute("aria-hidden", "true");
    expect(panel).toHaveAttribute("inert");
    expect(view.getByText("Database")).toBeInTheDocument();
    expect(view.container.querySelector(".resize-handle")).toBeNull();
    expect(view.container.querySelector(".database-left-layout")).toBeTruthy();
  });

  it("moves focus with the pane, blurs when parked and releases the external slot", () => {
    const slot = document.createElement("div");
    document.body.append(slot);
    try {
      const view = render(<Editor />);
      const editor = view.getByLabelText("Source");
      editor.focus();
      view.rerender(<Editor external={slot} />);
      expect(slot).toContainElement(editor);
      expect(editor).toHaveFocus();
      view.rerender(<Editor external={null} />);
      expect(editor).not.toHaveFocus();
      expect(slot).toBeEmptyDOMElement();
      view.rerender(<Editor external={slot} />);
      expect(slot).toContainElement(editor);
      view.unmount();
      expect(slot).toBeEmptyDOMElement();
    } finally {
      slot.remove();
    }
  });
});
