import { useCallback, useEffect, type ComponentType } from "react";
import { Alert, Box, Button, Group, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { createPackageStudioResource } from "./createPackageStudioResource";
import {
  listPackageBuilders,
  type BuilderDescriptor,
} from "../../services/packageStudioService";
import type { PackageStudioSidebarPanelProps } from "./PackageStudioSidebarPanel";
import type { PackageStudioWorkspaceProps } from "./PackageStudioWorkspace";

// A retry from either surface recovers the shared catalog for both.
const useCatalog = createPackageStudioResource(listPackageBuilders);

function packageStudioEntry<Props extends object>(
  loadPanel: () => Promise<
    ComponentType<Props & { builders: BuilderDescriptor[] }>
  >,
  getBackToEditor?: (props: Props) => () => void,
) {
  const usePanel = createPackageStudioResource(loadPanel);

  return function PackageStudioEntry(props: Props) {
    const { t } = useTranslation();
    const { value: Panel, error: panelError, load: loadModule } = usePanel();
    const {
      value: builders,
      error: catalogError,
      load: loadCatalog,
    } = useCatalog();

    // Start both requests in the same commit, without suspending the shell
    // and waiting for React's deferred fallback reveal.
    const load = useCallback(() => {
      loadModule();
      loadCatalog();
    }, [loadModule, loadCatalog]);
    useEffect(load, [load]);

    if (Panel && builders) return <Panel {...props} builders={builders} />;
    const error = panelError ?? catalogError;
    if (error !== undefined) {
      return (
        <Alert color="var(--app-danger)" m="sm" title="Package Studio">
          <Text size="sm">{error}</Text>
          <Group mt="xs" gap="xs">
            <Button size="xs" onClick={load}>
              {t("sidebar.retry", { defaultValue: "Retry" })}
            </Button>
            {getBackToEditor && (
              <Button size="xs" variant="light" onClick={getBackToEditor(props)}>
                {t("packageStudio.backToEditor", { defaultValue: "Editor" })}
              </Button>
            )}
          </Group>
        </Alert>
      );
    }
    return (
      <Box p="md" role="status" aria-live="polite">
        <Text size="sm" c="dimmed">
          {t("common.loading", { defaultValue: "Loading..." })}
        </Text>
      </Box>
    );
  };
}

export const PackageStudioSidebarPanel =
  packageStudioEntry<PackageStudioSidebarPanelProps>(() =>
    import("./PackageStudioSidebarPanel").then((m) => m.PackageStudioSidebarPanel),
  );

export const PackageStudioWorkspace = packageStudioEntry<PackageStudioWorkspaceProps>(
  () => import("./PackageStudioWorkspace").then((m) => m.PackageStudioWorkspace),
  (props) => props.onBackToEditor,
);
