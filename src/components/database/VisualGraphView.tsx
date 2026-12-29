import React, { useCallback, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import ForceGraph2D from "react-force-graph-2d";
import { useDatabaseStore } from "../../stores/databaseStore";
import { useTagStore } from "../../stores/tagStore";
import { filterResourcesByTags, hasActiveTagFilter } from "./tagFiltering";
import {
  useMantineTheme,
  Text,
  Paper,
  Group,
  Badge,
  Stack,
  Slider,
  Select,
  Divider,
  ColorSwatch,
  ActionIcon,
  Tooltip,
  Autocomplete,
  Switch,
  Menu,
  UnstyledButton,
  useComputedColorScheme,
} from "@mantine/core";
import {
  IconZoomIn,
  IconZoomOut,
  IconTarget,
  IconSearch,
  IconFileText,
  IconTerminal,
  IconFolder,
  IconEye,
  IconEyeOff,
} from "@tabler/icons-react";
import { invoke } from "@tauri-apps/api/core";
import { solutionStatus, type OpenSolution } from "./solutionLinks";

interface VisualGraphViewProps {
  onOpenFile?: (path: string) => void;
  onOpenSolution?: OpenSolution;
}

const isAnswerLink = (link: { type?: string }) => link.type === "solution" || link.type === "proof";

/**
 * The backend returns `resources.type` as one of: file, bibliography, package,
 * class, dtx, ins, figure, folder, preamble. The graph shows `file` as a
 * document and `figure` as an image.
 */
const normalizeKind = (kind: unknown) => {
  const value = String(kind ?? "file").toLowerCase();
  if (value === "file" || value === "document") return "document";
  if (value === "figure" || value === "image") return "image";
  return value;
};

const NODE_RADIUS_MIN = 4;
const NODE_RADIUS_MAX = 12;

/** Screen-stable radius: a well connected node is bigger, but every dot keeps
 *  the same size on screen at any zoom level. */
const nodeRadius = (degree: number) =>
  NODE_RADIUS_MIN +
  Math.min(Math.sqrt(degree) * 2, NODE_RADIUS_MAX - NODE_RADIUS_MIN);

/** Soft collision so nearby nodes keep a gap instead of stacking on each other. */
const collisionForce = (radiusOf: (node: any) => number) => {
  let nodes: any[] = [];
  const force: any = (alpha: number) => {
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const minDistance = radiusOf(a) + radiusOf(b);
        let dx = (b.x ?? 0) - (a.x ?? 0);
        let dy = (b.y ?? 0) - (a.y ?? 0);
        let distance = Math.hypot(dx, dy);
        if (distance >= minDistance) continue;
        if (distance < 0.01) {
          dx = Math.random() - 0.5;
          dy = Math.random() - 0.5;
          distance = Math.hypot(dx, dy) || 0.01;
        }
        const shift = ((minDistance - distance) / distance) * 0.5 * alpha;
        a.x -= dx * shift;
        a.y -= dy * shift;
        b.x += dx * shift;
        b.y += dy * shift;
      }
    }
  };
  force.initialize = (list: any[]) => {
    nodes = list;
  };
  return force;
};

export const VisualGraphView = ({ onOpenFile, onOpenSolution }: VisualGraphViewProps) => {
  const { t } = useTranslation();
  const theme = useMantineTheme();
  const colorScheme = useComputedColorScheme("dark", {
    getInitialValueInEffect: true,
  });
  const isDark = colorScheme === "dark";
  // Granular selectors - prevents re-renders when unrelated state changes
  const solutionRevision = useDatabaseStore((state) => state.solutionRevision);
  const selectResource = useDatabaseStore((state) => state.selectResource);
  const activeResourceId = useDatabaseStore((state) => state.activeResourceId);
  const compileResource = useDatabaseStore((state) => state.compileResource);
  const resourceTags = useTagStore((state) => state.resourceTags);
  const tagFilter = useTagStore((state) => state.tableTagFilter);
  const containerRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<any>(null);
  const [dimensions, setDimensions] = React.useState({
    width: 800,
    height: 600,
  });

  // Context Menu State
  const [contextMenu, setContextMenu] = React.useState<{
    x: number;
    y: number;
    node: any;
  } | null>(null);

  // Physics State: the draft follows the slider, the applied values follow
  // the draft after a short pause.
  const [physicsDraft, setPhysicsDraft] = React.useState({
    linkDistance: 80,
    chargeStrength: -260,
  });
  const [physics, setPhysics] = React.useState({
    linkDistance: 80,
    chargeStrength: -260,
  });

  const [dagMode, setDagMode] = React.useState<string | null>(null); // null, 'td', 'bu', 'lr', 'rl', 'zout', 'zin', 'radialout', 'radialin'

  // Search & Navigation State
  const [focusMode, setFocusMode] = React.useState(false);
  const [searchValue, setSearchValue] = React.useState("");
  const [showControls, setShowControls] = React.useState(true);
  const [hoveredNodeId, setHoveredNodeId] = React.useState<string | null>(null);
  const [hiddenKinds, setHiddenKinds] = React.useState<Set<string>>(new Set());
  const [groupByCollection, setGroupByCollection] = React.useState(false);
  const lastClickRef = React.useRef<{ id: string; time: number }>({
    id: "",
    time: 0,
  });

  useEffect(() => {
    if (containerRef.current) {
      setDimensions({
        width: containerRef.current.clientWidth,
        height: containerRef.current.clientHeight,
      });

      const observer = new ResizeObserver((entries) => {
        for (let entry of entries) {
          setDimensions({
            width: entry.contentRect.width,
            height: entry.contentRect.height,
          });
        }
      });
      observer.observe(containerRef.current);
      return () => observer.disconnect();
    }
  }, []);

  // Apply Physics
  useEffect(() => {
    if (graphRef.current) {
      // Apply forces dynamically
      graphRef.current.d3Force("link").distance(physics.linkDistance);
      graphRef.current.d3Force("charge").strength(physics.chargeStrength);
      // Re-heat simulation
      graphRef.current.d3ReheatSimulation();
    }
  }, [physics]);

  // Sliders write the draft. Forces apply after the drag pauses, so the
  // simulation is not re-heated on every pixel of movement.
  useEffect(() => {
    const timeout = window.setTimeout(() => setPhysics(physicsDraft), 150);
    return () => window.clearTimeout(timeout);
  }, [physicsDraft]);

  // Graph Data State (fetched from Rust backend)
  const [graphData, setGraphData] = React.useState<{
    nodes: any[];
    links: any[];
  }>({ nodes: [], links: [] });

  // Fetch graph data from Rust backend when filters or loaded collections change
  const loadedCollections = useDatabaseStore(
    (state) => state.loadedCollections,
  );

  useEffect(() => {
    let active = true;

    const fetchGraphData = async () => {
      if (loadedCollections.length === 0) {
        setGraphData({ nodes: [], links: [] });
        return;
      }

      try {
        const data = await invoke<{ nodes: any[]; links: any[] }>(
          "get_graph_data_cmd",
          {
            collections: loadedCollections,
            // Every kind is fetched once. The legend is the only filter and
            // it works on the client, so the layout never restarts.
            filters: {
              showPackages: true,
              showBibliographies: true,
              showImages: true,
              showClasses: true,
              showDtx: true,
              showIns: true,
            },
          },
        );
        if (active) {
          // Keep the positions of known nodes, so the layout does not restart
          // from scratch when a filter or a collection changes.
          setGraphData((previous) => {
            const previousNodes = new Map<string, any>(
              previous.nodes.map((node) => [node.id, node]),
            );
            return {
              nodes: data.nodes.map((node) => {
                const old = previousNodes.get(node.id);
                if (!old || typeof old.x !== "number") return node;
                return {
                  ...node,
                  x: old.x,
                  y: old.y,
                  vx: old.vx,
                  vy: old.vy,
                };
              }),
              links: data.links,
            };
          });
        }
      } catch (err) {
        // Failed to fetch graph data
      }
    };

    fetchGraphData();

    return () => {
      active = false;
    };
  }, [loadedCollections, solutionRevision]);

  // Helper: Get connected nodes for focus mode
  const getNeighbors = useCallback((nodeId: string, links: any[]) => {
    const neighbors = new Set<string>();
    neighbors.add(nodeId);
    links.forEach((link) => {
      const sourceId =
        typeof link.source === "object" ? link.source.id : link.source;
      const targetId =
        typeof link.target === "object" ? link.target.id : link.target;
      if (sourceId === nodeId) neighbors.add(targetId);
      if (targetId === nodeId) neighbors.add(sourceId);
    });
    return neighbors;
  }, []);

  // Sync: Focus on active resource
  useEffect(() => {
    if (graphRef.current) {
      if (activeResourceId) {
        const node = graphData.nodes.find(
          (n) => n.id === activeResourceId,
        ) as any;
        if (node) {
          // Zoom to node with transition
          graphRef.current.centerAt(node.x, node.y, 600);
          graphRef.current.zoom(Math.max(graphRef.current.zoom(), 1.5), 600);
        }
      } else if (graphData.nodes.length > 0) {
        // Initial Zoom to Fit if nothing selected
        // Small delay to allow layout to settle
        setTimeout(() => {
          if (graphRef.current) {
            graphRef.current.zoomToFit(400, 50);
          }
        }, 500);
      }
    }
  }, [activeResourceId, graphData.nodes.length]);

  // We need to re-run the focus effect if graphData changes and activeResourceId is set
  useEffect(() => {
    if (activeResourceId && graphRef.current) {
      const node = graphData.nodes.find((n) => n.id === activeResourceId);
      if (node) {
        // Optional: re-center
      }
    }
  }, [graphData, activeResourceId]);

  // One click selects and keeps the view still. Two quick clicks open the
  // file, so a single click never jumps the camera or leaves the graph.
  const openNode = useCallback((node: any) => {
    if (node.solution && onOpenSolution) onOpenSolution(node.solution.sourcePath, node.solution.id);
    else if (node.path) onOpenFile?.(node.path);
  }, [onOpenFile, onOpenSolution]);

  const handleNodeClick = useCallback(
    (node: any) => {
      const now = Date.now();
      const isDoubleClick =
        lastClickRef.current.id === node.id &&
        now - lastClickRef.current.time < 350;
      lastClickRef.current = { id: node.id, time: now };

      selectResource(node.id);
      if (isDoubleClick) openNode(node);
    },
    [openNode, selectResource],
  );

  const getAccentColor = useCallback(() => {
    // Custom accent color override
    if (theme.other?.accentColor) {
      return theme.other.accentColor;
    }
    // Fallback to primary color
    const primary = theme.primaryColor;
    return theme.colors[primary]?.[6] || theme.colors.blue[6];
  }, [theme]);

  const getNodeColor = (kind: string) => {
    const shade = isDark ? 4 : 7;
    switch (normalizeKind(kind)) {
      case "solution":
        return theme.colors.green[shade];
      case "proof":
        return theme.colors.indigo[isDark ? 4 : 6];
      case "preamble":
        return theme.colors.teal[shade];
      case "package":
        return theme.colors.orange[shade];
      case "class":
        return theme.colors.violet[shade];
      case "bibliography":
        return theme.colors.yellow[shade];
      case "image":
        return theme.colors.pink[shade];
      case "dtx":
        return theme.colors.cyan[shade];
      case "ins":
        return theme.colors.grape[shade];
      default:
        return theme.colors.blue[shade]; // Standard document
    }
  };

  const legendItems = [
    { kind: "solution", label: t("solution.solutions"), color: getNodeColor("solution") },
    { kind: "proof", label: t("solution.proofs"), color: getNodeColor("proof") },
    { kind: "document", label: t("database.graph.legend.document"), color: getNodeColor("document") },
    { kind: "preamble", label: t("database.graph.legend.preamble"), color: getNodeColor("preamble") },
    { kind: "package", label: t("database.graph.legend.package"), color: getNodeColor("package") },
    { kind: "class", label: t("database.graph.legend.class"), color: getNodeColor("class") },
    { kind: "bibliography", label: t("database.graph.legend.bibliography"), color: getNodeColor("bibliography") },
    { kind: "image", label: t("database.graph.legend.image"), color: getNodeColor("image") },
    { kind: "dtx", label: t("database.graph.legend.dtx"), color: getNodeColor("dtx") },
    { kind: "ins", label: t("database.graph.legend.ins"), color: getNodeColor("ins") },
  ];

  const kindOf = (node: any) => normalizeKind(node.kind);

  // Tag filter (AND / OR / NOT) uses the same logic as the Database table.
  const tagFilteredGraphData = React.useMemo(() => {
    if (!hasActiveTagFilter(tagFilter)) return graphData;
    const allowed = new Set(
      filterResourcesByTags(graphData.nodes, resourceTags, tagFilter).map(
        (node) => node.id,
      ),
    );
    const nodes = graphData.nodes.filter((node) => allowed.has(node.id));
    const links = graphData.links.filter((link) => {
      const source =
        typeof link.source === "object" ? link.source.id : link.source;
      const target =
        typeof link.target === "object" ? link.target.id : link.target;
      return allowed.has(source) && allowed.has(target);
    });
    return { nodes, links };
  }, [graphData, resourceTags, tagFilter]);

  const kindCounts = React.useMemo(() => {
    const counts = new Map<string, number>();
    tagFilteredGraphData.nodes.forEach((node) => {
      const kind = kindOf(node);
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    });
    return counts;
  }, [tagFilteredGraphData.nodes]);

  // Legend clicks hide a kind. Hidden nodes and their links leave the graph.
  const visibleGraphData = React.useMemo(() => {
    if (hiddenKinds.size === 0) return tagFilteredGraphData;
    const nodes = tagFilteredGraphData.nodes.filter(
      (node) => !hiddenKinds.has(kindOf(node)),
    );
    const ids = new Set(nodes.map((node) => node.id));
    const links = tagFilteredGraphData.links.filter((link) => {
      const source =
        typeof link.source === "object" ? link.source.id : link.source;
      const target =
        typeof link.target === "object" ? link.target.id : link.target;
      return ids.has(source) && ids.has(target);
    });
    return { nodes, links };
  }, [tagFilteredGraphData, hiddenKinds]);

  const searchOptions = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const { name } of visibleGraphData.nodes) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return visibleGraphData.nodes.map(({ id, name, path }) => ({
      value: id,
      label: counts.get(name) === 1 ? name : `${name} · ${path}`,
      path,
    }));
  }, [visibleGraphData.nodes]);

  const handleSearch = (value: string) => {
    setSearchValue(value);
    const match = searchOptions.find((option) => option.label === value || option.path === value);
    if (match) selectResource(match.value);
  };

  const toggleKind = (kind: string) => {
    setHiddenKinds((previous) => {
      const next = new Set(previous);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  };

  // Degree of every node, computed once per graph version instead of per frame.
  const degreeById = React.useMemo(() => {
    const degrees = new Map<string, number>();
    visibleGraphData.nodes.forEach((node) => degrees.set(node.id, 0));
    visibleGraphData.links.forEach((link) => {
      const source =
        typeof link.source === "object" ? link.source.id : link.source;
      const target =
        typeof link.target === "object" ? link.target.id : link.target;
      degrees.set(source, (degrees.get(source) ?? 0) + 1);
      degrees.set(target, (degrees.get(target) ?? 0) + 1);
    });
    return degrees;
  }, [visibleGraphData]);

  // Keep a minimum gap between nodes so dense clusters stay readable.
  React.useEffect(() => {
    const graph = graphRef.current;
    if (!graph) return;
    graph.d3Force(
      "collide",
      collisionForce(
        (node: any) => nodeRadius(degreeById.get(node.id) ?? 0) + 12,
      ),
    );
    // Physics changes already re-heat the simulation in the effect above.
    graph.d3ReheatSimulation();
  }, [degreeById]);

  const averageDegree = React.useMemo(() => {
    if (visibleGraphData.nodes.length === 0) return 0;
    let total = 0;
    degreeById.forEach((value) => {
      total += value;
    });
    return total / visibleGraphData.nodes.length;
  }, [degreeById, visibleGraphData.nodes.length]);

  const focusNeighbors = React.useMemo(
    () =>
      activeResourceId
        ? getNeighbors(activeResourceId, visibleGraphData.links)
        : new Set<string>(),
    [activeResourceId, visibleGraphData.links, getNeighbors],
  );

  const hoverNeighbors = React.useMemo(
    () =>
      hoveredNodeId
        ? getNeighbors(hoveredNodeId, visibleGraphData.links)
        : new Set<string>(),
    [hoveredNodeId, visibleGraphData.links, getNeighbors],
  );

  // Grouping: one soft attraction point per collection. Nodes stay free to
  // move, but every collection gathers in its own area.
  React.useEffect(() => {
    const graph = graphRef.current;
    if (!graph) return;

    if (!groupByCollection) {
      graph.d3Force("x", null);
      graph.d3Force("y", null);
      graph.d3ReheatSimulation();
      return;
    }

    const names = Array.from(
      new Set(
        visibleGraphData.nodes.map((node: any) => node.collection || ""),
      ),
    );
    const radius = 120 + names.length * 25;
    const centers = new Map<string, { x: number; y: number }>();
    names.forEach((name, index) => {
      const angle = (2 * Math.PI * index) / Math.max(names.length, 1);
      centers.set(name, {
        x: Math.cos(angle) * radius,
        y: Math.sin(angle) * radius,
      });
    });

    const pull = (axis: "x" | "y") => {
      let nodes: any[] = [];
      const force: any = (alpha: number) => {
        nodes.forEach((node) => {
          const center = centers.get(node.collection || "");
          if (!center) return;
          node[axis] += (center[axis] - node[axis]) * 0.08 * alpha;
        });
      };
      force.initialize = (list: any[]) => {
        nodes = list;
      };
      return force;
    };

    graph.d3Force("x", pull("x"));
    graph.d3Force("y", pull("y"));
    graph.d3ReheatSimulation();
  }, [groupByCollection, visibleGraphData.nodes.length]);

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        position: "relative",
      }}
    >
      <Paper
        p="xs"
        style={{
          borderBottom: "1px solid var(--mantine-color-default-border)",
          zIndex: 10,
        }}
      >
        <Group justify="space-between">
          <Text fw={700} size="sm">
            {t("database.graph.title")}
          </Text>
          {/* Search Overlay */}
          <Autocomplete
            placeholder={t("database.searchPlaceholder")}
            data={searchOptions}
            value={searchValue}
            onChange={handleSearch}
            leftSection={<IconSearch size={16} />}
            size="xs"
          />
          {/* Zoom Controls */}

          <Group gap={2}>
            <Tooltip
              label={t("database.graph.controls.zoomIn")}
              position="right"
            >
              <ActionIcon
                variant="subtle"
                color="var(--app-text-muted)"
                onClick={() => {
                  if (graphRef.current) {
                    graphRef.current.zoom(graphRef.current.zoom() * 1.2, 400); // 1.2x zoom
                  }
                }}
              >
                <IconZoomIn size={14} />
              </ActionIcon>
            </Tooltip>
            <Tooltip
              label={t("database.graph.controls.zoomOut")}
              position="right"
            >
              <ActionIcon
                variant="subtle"
                color="var(--app-text-muted)"
                onClick={() => {
                  if (graphRef.current) {
                    graphRef.current.zoom(graphRef.current.zoom() / 1.2, 400); // 1.2x zoom out
                  }
                }}
              >
                <IconZoomOut size={14} />
              </ActionIcon>
            </Tooltip>
            <Tooltip
              label={t("database.graph.controls.fitToView")}
              position="right"
            >
              <ActionIcon
                variant="subtle"
                color="var(--app-text-muted)"
                onClick={() => {
                  if (graphRef.current) {
                    graphRef.current.zoomToFit(400, 50);
                  }
                }}
              >
                <IconTarget size={14} />
              </ActionIcon>
            </Tooltip>
            <div
              style={{
                width: 1,
                height: 16,
                margin: "0 4px",
                backgroundColor: "var(--mantine-color-default-border)",
              }}
            />
            <Tooltip
              label={
                showControls
                  ? t("database.graph.controls.hide")
                  : t("database.graph.controls.show")
              }
              position="right"
            >
              <ActionIcon
                variant="subtle"
                color="var(--app-text-muted)"
                onClick={() => setShowControls(!showControls)}
              >
                {showControls ? (
                  <IconEyeOff size={14} />
                ) : (
                  <IconEye size={20} />
                )}
              </ActionIcon>
            </Tooltip>
          </Group>

          <Badge size="xs" variant="light">
            {t("database.graph.nodesSummary", {
              nodes: graphData.nodes.length,
              links: graphData.links.length,
            })}
          </Badge>
        </Group>
      </Paper>

      {/* Controls Overlay */}
      {showControls && (
        <Paper
          shadow="sm"
          p="xs"
          withBorder
          style={{
            position: "absolute",
            top: 60,
            right: 10,
            zIndex: 100,
            width: 220, // Slightly wider for layout select
            maxHeight: "calc(100% - 80px)", // Prevent overflow
            overflowY: "auto",
            backgroundColor: "var(--mantine-color-body)",
          }}
        >
          <Stack gap="xs">
            <Text size="xs" fw={700} c="dimmed">
              {t("database.graph.layout")}
            </Text>
            <Select
              size="xs"
              data={[
                { value: "null", label: t("database.graph.free") },
                { value: "td", label: t("database.graph.treeTD") },
                { value: "lr", label: t("database.graph.treeLR") },
                { value: "radialout", label: t("database.graph.radial") },
              ]}
              value={dagMode || "null"}
              onChange={(val) => setDagMode(val === "null" ? null : val)}
              allowDeselect={false}
            />

            <Divider my="xs" />

            <Text size="xs" fw={700} c="dimmed">
              {t("database.graph.view")}
            </Text>
            <Group justify="space-between">
              <Text size="xs">{t("database.graph.focusMode")}</Text>
              <Switch
                size="xs"
                checked={focusMode}
                onChange={(event) => setFocusMode(event.currentTarget.checked)}
              />
            </Group>
            <Group justify="space-between">
              <Text size="xs">{t("database.graph.groupByCollection")}</Text>
              <Switch
                size="xs"
                checked={groupByCollection}
                onChange={(event) =>
                  setGroupByCollection(event.currentTarget.checked)
                }
              />
            </Group>
            <Divider my="xs" />

            <Text size="xs" fw={700} c="dimmed">
              {t("database.graph.physics")}
            </Text>

            <Text size="xs">{t("database.graph.linkDistance")}</Text>
            <Slider
              size="xs"
              min={0}
              max={200}
              value={physicsDraft.linkDistance}
              onChange={(val) =>
                setPhysicsDraft({ ...physicsDraft, linkDistance: val })
              }
            />

            <Text size="xs">{t("database.graph.repulsion")}</Text>
            <Slider
              size="xs"
              min={-500}
              max={0}
              value={physicsDraft.chargeStrength}
              onChange={(val) =>
                setPhysicsDraft({ ...physicsDraft, chargeStrength: val })
              }
            />
          </Stack>
        </Paper>
      )}

      {/* Legend Overlay */}
      {showControls && (
        <Paper
          shadow="sm"
          p="xs"
          withBorder
          style={{
            position: "absolute",
            top: 60,
            left: 10,
            zIndex: 100,
            backgroundColor: "var(--mantine-color-body)",
          }}
        >
          <Stack gap={4}>
            <Text size="xs" fw={700} c="dimmed" mb={2}>
              {t("database.graph.legend.title")}
            </Text>
            {legendItems.map((item) => {
              const count = kindCounts.get(item.kind) ?? 0;
              const hidden = hiddenKinds.has(item.kind);
              return (
                <UnstyledButton
                  key={item.kind}
                  onClick={() => toggleKind(item.kind)}
                  aria-pressed={!hidden}
                  title={t("database.graph.legend.toggleHint")}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "2px 4px",
                    borderRadius: 4,
                    opacity: hidden ? 0.35 : count === 0 ? 0.5 : 1,
                  }}
                >
                  <ColorSwatch color={item.color} size={10} />
                  <Text size="xs" td={hidden ? "line-through" : undefined}>
                    {item.label}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {count}
                  </Text>
                </UnstyledButton>
              );
            })}
            <Divider my={4} />
            <Group gap="xs">
              <div
                style={{
                  width: 20,
                  height: 1,
                  backgroundColor: theme.colors.gray[5],
                }}
              ></div>
              <Text size="xs">{t("database.graph.legend.dependency")}</Text>
            </Group>
            <Group gap="xs">
              <div
                style={{
                  width: 20,
                  height: 1,
                  borderTop: `1px dashed ${theme.colors.gray[5]}`,
                }}
              ></div>
              <Text size="xs">{t("database.graph.legend.package")}</Text>
            </Group>
            <Group gap="xs">
              <div
                style={{
                  width: 20,
                  height: 1,
                  borderTop: `1px dotted ${theme.colors.gray[5]}`,
                }}
              ></div>
              <Text size="xs">{t("database.graph.legend.bibliography")}</Text>
            </Group>
          </Stack>
        </Paper>
      )}

      <div ref={containerRef} style={{ flex: 1, overflow: "hidden", position: "relative" }}>
        <ForceGraph2D
          ref={graphRef}
          width={dimensions.width}
          height={dimensions.height}
          graphData={visibleGraphData}
          cooldownTicks={120}
          dagMode={
            dagMode as
              | "td"
              | "bu"
              | "lr"
              | "rl"
              | "zout"
              | "zin"
              | "radialout"
              | "radialin"
              | undefined
          }
          nodeCanvasObject={(
            node: any,
            ctx: CanvasRenderingContext2D,
            globalScale: number,
          ) => {
            const degree = degreeById.get(node.id) ?? 0;
            const isActive = node.id === activeResourceId;
            const isHovered = node.id === hoveredNodeId;
            const color = getNodeColor(node.kind || "document");

            // Screen-stable size: the dot keeps 4-12 px at every zoom level.
            const radius = nodeRadius(degree) / globalScale;

            let opacity = 1;
            if (focusMode && activeResourceId && !focusNeighbors.has(node.id)) {
              opacity = 0.12;
            } else if (
              isHovered &&
              hoverNeighbors.size > 0 &&
              !hoverNeighbors.has(node.id)
            ) {
              opacity = 0.18;
            }

            ctx.beginPath();
            ctx.arc(node.x, node.y, radius, 0, Math.PI * 2);
            ctx.globalAlpha = opacity;
            ctx.fillStyle = color;
            ctx.fill();
            if (node.solution && !node.solution.finalized) {
              ctx.beginPath();
              ctx.arc(node.x, node.y, radius * 0.55, 0, Math.PI * 2);
              ctx.fillStyle = isDark ? theme.colors.dark[7] : theme.white;
              ctx.fill();
            }

            ctx.strokeStyle =
              isActive || isHovered
                ? getAccentColor()
                : isDark
                  ? "rgba(255,255,255,0.35)"
                  : "rgba(0,0,0,0.28)";
            ctx.lineWidth = (isActive || isHovered ? 2 : 1) / globalScale;
            ctx.stroke();

            if (isActive) {
              ctx.beginPath();
              ctx.arc(node.x, node.y, radius + 3 / globalScale, 0, Math.PI * 2);
              ctx.strokeStyle = getAccentColor();
              ctx.lineWidth = 2 / globalScale;
              ctx.stroke();
            }

            // Labels only when they help: hovered, active, focus neighbours,
            // or when the user zoomed in. Dense graphs stay clean when out.
            const showLabel =
              opacity > 0.3 &&
              (isActive ||
                isHovered ||
                (focusMode && activeResourceId && focusNeighbors.has(node.id)) ||
                globalScale >= 3 ||
                (globalScale >= 1.5 &&
                  degree > 0 &&
                  degree >= averageDegree));

            if (showLabel) {
              const label = String(node.name ?? "");
              const fontSize = (isActive || isHovered ? 13 : 11) / globalScale;
              ctx.font = `600 ${fontSize}px Sans-Serif`;
              ctx.textAlign = "center";
              ctx.textBaseline = "middle";

              const textWidth = ctx.measureText(label).width;
              const boxWidth = textWidth + 10 / globalScale;
              const boxHeight = fontSize + 4 / globalScale;
              const boxY = node.y - radius - 4 / globalScale - boxHeight / 2;

              ctx.globalAlpha = Math.min(opacity, 0.92);
              ctx.fillStyle = String(
                isDark
                  ? theme.other?.panelBg ?? "rgba(20,22,27,0.9)"
                  : theme.other?.panelBg ?? "rgba(255,255,255,0.92)",
              );
              ctx.beginPath();
              if (ctx.roundRect) {
                ctx.roundRect(
                  node.x - boxWidth / 2,
                  boxY - boxHeight / 2,
                  boxWidth,
                  boxHeight,
                  3 / globalScale,
                );
              } else {
                ctx.rect(
                  node.x - boxWidth / 2,
                  boxY - boxHeight / 2,
                  boxWidth,
                  boxHeight,
                );
              }
              ctx.fill();

              ctx.fillStyle = String(
                theme.other?.appText ?? (isDark ? "#ffffff" : "#111418"),
              );
              ctx.fillText(label, node.x, boxY);
            }

            ctx.globalAlpha = 1;
          }}
          nodePointerAreaPaint={(
            node: any,
            color: string,
            ctx: CanvasRenderingContext2D,
            globalScale: number,
          ) => {
            // Same circle as nodeCanvasObject, plus a few px for easy hovering
            const degree = degreeById.get(node.id) ?? 0;
            const radius = nodeRadius(degree) / globalScale;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(node.x, node.y, radius + 4 / globalScale, 0, Math.PI * 2);
            ctx.fill();
          }}
          onNodeClick={handleNodeClick}
          onNodeRightClick={(node: any, event: any) => {
            // event is the interaction event.
            setContextMenu({ x: event.clientX, y: event.clientY, node });
          }}
          onNodeHover={(node: any) => {
            setHoveredNodeId(node ? node.id : null);
            if (containerRef.current) {
              containerRef.current.style.cursor = node ? "pointer" : "default";
            }
          }}
          nodeLabel={(node: any) => {
            return t("database.graph.nodeTooltip", {
              name: node.name,
              kind: node.solution ? [
                t(`solution.${node.kind}`), t(`solution.${solutionStatus(node.solution)}`),
                node.solution.preferred && t("solution.preferred"),
              ].filter(Boolean).join(" · ") : node.kind || t("database.graph.legend.document"),
              collection: node.collection || "—",
              path: node.path || "—",
              connections: degreeById.get(node.id) ?? 0,
            });
          }}
          linkDirectionalArrowLength={(link: any) => isAnswerLink(link) ? 5 : 0}
          linkDirectionalArrowRelPos={0.75}
          linkLabel={(link: any) => isAnswerLink(link) ? t(`solution.${link.type}`) : ""}
          linkColor={(link: any) => {
            const source =
              typeof link.source === "object" ? link.source.id : link.source;
            const target =
              typeof link.target === "object" ? link.target.id : link.target;

            const color = isAnswerLink(link) ? getNodeColor(link.type) : theme.colors.gray[isDark ? 5 : 4];
            if (hoveredNodeId) {
              if (source === hoveredNodeId || target === hoveredNodeId)
                return color;
              return "rgba(128,128,128,0.06)";
            }
            if (focusMode && activeResourceId) {
              if (source === activeResourceId || target === activeResourceId)
                return color;
              return isDark ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.03)"; // Fade others
            }
            return color;
          }}
          linkLineDash={(link: any) => {
            if (isAnswerLink(link) && link.target?.solution?.finalized === false) return [4, 3];
            if (link.type === "package") return [5, 5];
            if (link.type === "bibliography") return [2, 2];
            if (link.type === "image") return [4, 2];
            return null; // Solid
          }}
          backgroundColor="var(--mantine-color-body)"
        />
        {visibleGraphData.nodes.length === 0 && (
          <Text
            size="sm"
            c="dimmed"
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
            }}
          >
            {t("database.table.noResults")}
          </Text>
        )}
      </div>

      {/* Context Menu */}
      {contextMenu && (
        <Menu
          opened={true}
          onClose={() => setContextMenu(null)}
          shadow="md"
          width={200}
        >
          <Menu.Dropdown
            style={{
              position: "fixed",
              left: contextMenu.x,
              top: contextMenu.y,
              zIndex: 1000,
            }}
          >
            <Menu.Label>{contextMenu.node.name}</Menu.Label>
            <Menu.Item
              leftSection={<IconFileText size={14} />}
              onClick={() => {
                openNode(contextMenu.node);
                setContextMenu(null);
              }}
            >
              {t("database.graph.openFile")}
            </Menu.Item>
            <Menu.Item
              leftSection={<IconTerminal size={14} />}
              disabled={!contextMenu.node.path.endsWith(".tex")}
              onClick={() => {
                if (compileResource) compileResource(contextMenu.node.id);
                setContextMenu(null);
              }}
            >
              {t("database.graph.compileAction")}
            </Menu.Item>
            <Menu.Item
              leftSection={<IconFolder size={14} />}
              onClick={() => {
                invoke("reveal_path_cmd", { path: contextMenu.node.path });
                setContextMenu(null);
              }}
            >
              {t("database.graph.revealInFolder")}
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      )}
    </div>
  );
};
