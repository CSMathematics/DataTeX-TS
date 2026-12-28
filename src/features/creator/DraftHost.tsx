import type { RefObject } from "react";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useInsertBasketStore, type InsertBasketItem } from "../../stores/insertBasketStore";
import type { OutputHost } from "./DraftOutput";
import DraftsModal from "./DraftsModal";

export type CreatorRequest = { scope: string; mode: "quick" | "workspace"; selection?: InsertBasketItem[] };
export type OpenCreator = (mode: CreatorRequest["mode"], selection?: InsertBasketItem[]) => void;
export type DraftGuard = "pending" | "busy" | null;

export default function DraftHost({ request, guard, onExpand, onClose, onCreated, ...target }: OutputHost & {
  request: CreatorRequest;
  guard: RefObject<DraftGuard>;
  onExpand: () => void;
  onClose: () => void;
}) {
  const resources = useDatabaseStore(s => s.allLoadedResources);
  const collections = useDatabaseStore(s => s.collections);
  const items = useInsertBasketStore(s => s.items);
  const changed = useInsertBasketStore(s => s.scope !== request.scope);

  // Keep the original scope and the in-memory history even if another window switches databases.
  return <DraftsModal {...target} scope={request.scope} guard={guard} changed={changed}
    workspace={request.mode === "workspace"} selection={request.selection} onExpand={onExpand}
    resources={changed ? [] : resources} items={changed ? [] : items} collections={changed ? [] : collections}
    onClose={onClose} onCreated={path => {
      void useDatabaseStore.getState().fetchResourcesForLoadedCollections();
      onCreated?.(path);
    }}/>;
}
