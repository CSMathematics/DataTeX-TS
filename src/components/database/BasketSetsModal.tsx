import { useEffect, useState } from "react";
import {
  ActionIcon,
  Button,
  Group,
  Modal,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faFolderOpen, faSave, faTrash } from "@fortawesome/free-solid-svg-icons";
import { useTranslation } from "react-i18next";
import { useInsertBasketStore } from "../../stores/insertBasketStore";
import {
  deleteBasketSet,
  loadBasketSets,
  saveBasketSet,
  type BasketSet,
} from "../../services/basketSets";

interface BasketSetsModalProps {
  opened: boolean;
  onClose: () => void;
}

export const BasketSetsModal = ({ opened, onClose }: BasketSetsModalProps) => {
  const { t } = useTranslation();
  const items = useInsertBasketStore((state) => state.items);
  const scope = useInsertBasketStore((state) => state.scope);
  const addMany = useInsertBasketStore((state) => state.addMany);
  const replace = useInsertBasketStore((state) => state.replace);
  const [error, setError] = useState(false);

  const [name, setName] = useState("");
  const [sets, setSets] = useState<BasketSet[]>([]);

  const refresh = (change?: () => void) => {
    try {
      change?.();
      setSets(loadBasketSets());
      setError(false);
      setName("");
    } catch {
      setError(true);
    }
  };
  useEffect(() => {
    if (opened) {
      setSets([]);
      refresh();
    }
  }, [opened, scope]);

  const handleSave = () => {
    if (!name.trim() || items.length === 0) return;
    refresh(() => saveBasketSet(name, items));
  };

  const handleLoad = (set: BasketSet, append = false) => {
    if (append) addMany(set.items);
    else replace(set.items);
    onClose();
  };

  const handleDelete = (setName: string) => {
    refresh(() => deleteBasketSet(setName));
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={t("database.basket.sets.title")}
      centered
      size="md"
    >
      <Stack gap="sm">
        {error && <Text c="var(--app-danger)" role="alert">{t("database.basket.storageError")}</Text>}
        <Group gap="xs" align="flex-end">
          <TextInput
            style={{ flex: 1 }}
            label={t("database.basket.sets.saveLabel")}
            placeholder={t("database.basket.sets.namePlaceholder")}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") handleSave();
            }}
          />
          <Button
            leftSection={<FontAwesomeIcon icon={faSave} />}
            onClick={handleSave}
            disabled={!name.trim() || items.length === 0}
          >
            {t("database.basket.sets.save")}
          </Button>
        </Group>
        <Text size="xs" c="dimmed">
          {t("database.basket.sets.current", { count: items.length })}
        </Text>

        <ScrollArea.Autosize mah={280}>
          <Stack gap={4}>
            {sets.length === 0 ? (
              <Text size="xs" c="dimmed">
                {t("database.basket.sets.empty")}
              </Text>
            ) : (
              sets.map((set) => (
                <Group
                  key={set.name}
                  justify="space-between"
                  gap="xs"
                  wrap="wrap"
                  p={4}
                  style={{
                    border: "1px solid var(--mantine-color-default-border)",
                    borderRadius: 4,
                  }}
                >
                  <Text size="xs" truncate title={set.name}>
                    {set.name}
                  </Text>
                  <Group gap={4} wrap="wrap">
                    <Text size="xs" c="dimmed">
                      {t("database.basket.sets.count", {
                        count: set.items.length,
                      })}
                    </Text>
                    <Button size="compact-xs" variant="light" onClick={() => handleLoad(set, true)}>
                      {t("database.basket.append")}
                    </Button>
                    <Tooltip label={t("database.basket.replace")}>
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        aria-label={t("database.basket.replace")}
                        onClick={() => handleLoad(set)}
                      >
                        <FontAwesomeIcon icon={faFolderOpen} />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label={t("database.basket.sets.delete")}>
                      <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="var(--app-danger)"
                        aria-label={t("database.basket.sets.delete")}
                        onClick={() => handleDelete(set.name)}
                      >
                        <FontAwesomeIcon icon={faTrash} />
                      </ActionIcon>
                    </Tooltip>
                  </Group>
                </Group>
              ))
            )}
          </Stack>
        </ScrollArea.Autosize>
      </Stack>
    </Modal>
  );
};
