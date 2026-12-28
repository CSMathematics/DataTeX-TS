import { create } from "zustand";

interface CursorState {
  lineNumber: number;
  column: number;
  setCursor: (line: number, column: number) => void;
  resetCursor: () => void;
}

export const useCursorStore = create<CursorState>((set) => ({
  lineNumber: 1,
  column: 1,
  setCursor: (lineNumber, column) => {
    set((state) => {
      if (state.lineNumber === lineNumber && state.column === column) {
        return state; // No change, no re-render
      }
      return { lineNumber, column };
    });
  },
  resetCursor: () => {
    set((state) =>
      state.lineNumber === 1 && state.column === 1
        ? state
        : { lineNumber: 1, column: 1 },
    );
  },
}));
