import { createContext } from "react";
import type { SemanticTokens } from "../../../themes/theme-types";

export const StoicheiaPaletteContext = createContext<SemanticTokens | undefined>(undefined);
