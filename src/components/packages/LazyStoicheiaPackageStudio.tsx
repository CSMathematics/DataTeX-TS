import { useEffect } from "react";
import { Alert, Button, Group, Loader, Text } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { loadStoicheiaFrontend } from "../../features/stoicheia/bridge/loadFrontend";
import type { StoicheiaPackageStudioAdapterProps } from "../../features/stoicheia/bridge/StoicheiaPackageStudioAdapter";
import { createPackageStudioResource } from "./createPackageStudioResource";

const useFrontend = createPackageStudioResource(loadStoicheiaFrontend);

// Mount only for a prepared target. Publish the module directly rather than
// suspending the canvas behind React's deferred fallback reveal.
export function LazyStoicheiaPackageStudio(props: StoicheiaPackageStudioAdapterProps) {
  const { t } = useTranslation();
  const { value: frontend, error, load } = useFrontend();
  useEffect(() => {
    load();
  }, [load]);

  if (frontend) return <frontend.StoicheiaPackageStudioAdapter {...props} />;
  if (error !== undefined) {
    return (
      <Alert color="var(--app-danger)" m="sm" title="Graphics Studio">
        <Text size="sm">{error}</Text>
        <Button size="xs" mt="xs" onClick={load}>
          {t("sidebar.retry", { defaultValue: "Retry" })}
        </Button>
      </Alert>
    );
  }
  return (
    <Group h="100%" justify="center" role="status" aria-busy="true">
      <Loader size="sm" aria-label={t("common.loading", { defaultValue: "Loading..." })} />
    </Group>
  );
}
