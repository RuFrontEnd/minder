"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Background,
  BackgroundVariant,
  ConnectionMode,
  ConnectionLineType,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ViewportPortal,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type OnNodeDrag,
  type OnBeforeDelete,
  type ReactFlowInstance,
} from "@xyflow/react";
import type { ProjectCursor, ProjectUser } from "@/apis/realtime";
import * as CommonTypes from "@/types/common";
import styles from "./index.module.css";

type FlowNodeData = {
  shape: CommonTypes.Step;
  stepStatuses: Record<string, CommonTypes.StepStatus>;
};

type FlowNode = Node<FlowNodeData>;
export type FlowCanvasInstance = Pick<
  ReactFlowInstance<FlowNode, Edge>,
  "setCenter" | "fitView" | "zoomIn" | "zoomOut"
>;

type Props = {
  shapes: CommonTypes.Shapes;
  remoteStepPositions: Record<string, CommonTypes.Vec>;
  curves: CommonTypes.ConnectionCurves;
  stepStatuses: Record<string, CommonTypes.StepStatus>;
  selectedShapeId: string | null;
  onSelectShape: (shapeId: string) => void;
  onOpenShape: () => void;
  onMovePreview: (shapeId: string, position: CommonTypes.Vec) => void;
  onMoveShape: (shapeId: string, position: CommonTypes.Vec) => void;
  onMoveStart: () => void;
  onMoveEnd: () => void;
  onConnect: (connection: Connection) => void;
  onDelete: (nodeIds: string[], edgeIds: string[]) => void;
  onInit: (instance: FlowCanvasInstance) => void;
  isConnectMode: boolean;
  projectUsers: ProjectUser[];
  cursors: Record<string, ProjectCursor["position"]>;
  onCursorMove: (position: CommonTypes.Vec) => void;
};

const cardWidth = 240;
const cardHeight = 96;
const ownerNames: Record<string, string> = {
  "john-mason": "John Mason",
  "melissa-jones": "Melissa Jones",
  "alex-wang": "Alex Wang",
  "cindy-chen": "Cindy Chen",
};

const formatOwnerName = (name: string) => {
  const nameParts = name.trim().split(/\s+/);
  if (nameParts.length < 2) return name;

  const lastName = nameParts[nameParts.length - 1];
  return `${nameParts.slice(0, -1).join(" ")} ${lastName.charAt(0)}.`;
};

function FlowCard({ data, selected }: NodeProps<FlowNode>) {
  const { shape, stepStatuses } = data;
  const handles = [
    { position: Position.Top, direction: "t" },
    { position: Position.Right, direction: "r" },
    { position: Position.Bottom, direction: "b" },
    { position: Position.Left, direction: "l" },
  ];

  const status = stepStatuses[shape.id] || "Todo";
  const tone =
    status === "Done"
      ? "done"
      : status === "In Progress"
        ? "inProgress"
        : "todo";

  const stepOwner = shape as CommonTypes.Step & {
    asignee?: string;
    owner?: string;
  };
  const ownerId = stepOwner.asignee || stepOwner.owner;
  const assignee = formatOwnerName(ownerNames[ownerId || ""] || "Unassigned");

  return (
    <div
      className={`${styles.card} ${styles[tone]} ${selected ? styles.selected : ""}`}
    >
      {handles.map(({ position, direction }) => (
        <Handle
          key={position}
          type="source"
          position={position}
          id={direction}
          className={styles.handle}
        />
      ))}
      <div className={styles.cardHeader}>
        <div className={styles.headerTitle}>
          <span
            className={`${styles.statusIndicator} ${styles[tone]}`}
            aria-hidden="true"
          >
            <span className={styles.statusIndicatorDot} />
          </span>
          <span className={styles.stepId}>
            ID-{String(shape.epNumber).padStart(3, "0")}
          </span>
        </div>
      </div>

      <div className={styles.titleRow}>
        <span className={styles.title}>
          {shape.title || "Untitled message"}
        </span>
      </div>

      <div className={styles.cardFooter}>
        <div className={styles.assigneeBadge}>
          <span className={styles.avatar}>{assignee.charAt(0)}</span>
          <span className={styles.assigneeName}>{assignee}</span>
        </div>
        <span className={`${styles.statusPill} ${styles[`${tone}Pill`]}`}>
          {status}
        </span>
      </div>
    </div>
  );
}

const nodeTypes = { flowCard: FlowCard };

const toFlowNode = (
  shape: CommonTypes.Step,
  selectedShapeId: string | null,
  stepStatuses: Record<string, CommonTypes.StepStatus>
): FlowNode => ({
  id: shape.id,
  type: "flowCard",
  position: {
    x: shape.p.x - cardWidth / 2,
    y: shape.p.y - cardHeight / 2,
  },
  data: { shape, stepStatuses },
  selected: shape.id === selectedShapeId,
  style: { width: cardWidth, height: cardHeight },
});

export default function FlowCanvas({
  shapes,
  remoteStepPositions,
  curves,
  selectedShapeId,
  onSelectShape,
  onOpenShape,
  onMovePreview,
  onMoveShape,
  onMoveStart,
  onMoveEnd,
  onConnect,
  onDelete,
  onInit,
  isConnectMode,
  stepStatuses,
  projectUsers,
  cursors,
  onCursorMove,
}: Props & { stepStatuses?: Record<string, CommonTypes.StepStatus> }) {
  const initialNodes = useMemo(
    () =>
      shapes.map((shape) =>
        toFlowNode(shape, selectedShapeId, stepStatuses || {})
      ),
    [shapes, selectedShapeId, stepStatuses]
  );
  const [nodes, setNodes, onNodesChange] =
    useNodesState<FlowNode>(initialNodes);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const reactFlowInstanceRef = useRef<ReactFlowInstance<FlowNode, Edge> | null>(
    null
  );
  const isDraggingNodeRef = useRef(false);

  useEffect(() => {
    if (isDraggingNodeRef.current) return;
    setNodes(
      shapes.map((shape) =>
        toFlowNode(shape, selectedShapeId, stepStatuses || {})
      )
    );
  }, [shapes, selectedShapeId, stepStatuses, setNodes]);

  useEffect(() => {
    if (isDraggingNodeRef.current) return;

    setNodes((currentNodes) =>
      currentNodes.map((node) => {
        const position = remoteStepPositions[node.id];
        if (!position) return node;

        return {
          ...node,
          position: {
            x: position.x - cardWidth / 2,
            y: position.y - cardHeight / 2,
          },
        };
      })
    );
  }, [remoteStepPositions, setNodes]);

  const flowEdges = useMemo<Edge[]>(
    () =>
      curves.flatMap((curve) => {
        const source = shapes.find((shape) => shape.id === curve.from.shape.id);
        const target = shapes.find((shape) => shape.id === curve.to.shape.id);
        if (!source || !target) return [];
        return [
          {
            id: curve.shape.id,
            source: source.id,
            sourceHandle: curve.from.d,
            target: target.id,
            targetHandle: curve.to.d,
            type: "smoothstep",
            animated: false,
            selected: curve.shape.id === selectedEdgeId,
            style: {
              stroke: curve.shape.id === selectedEdgeId ? "#facc15" : "#9db4d3",
              strokeWidth: 2,
            },
            markerEnd: {
              type: "arrowclosed",
              color: curve.shape.id === selectedEdgeId ? "#facc15" : "#9db4d3",
              width: 16,
              height: 16,
            },
          },
        ];
      }),
    [curves, selectedEdgeId, shapes]
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(flowEdges);

  useEffect(() => {
    setEdges(flowEdges);
  }, [flowEdges, setEdges]);

  const handleNodeClick = useCallback(
    (_event: React.MouseEvent, node: FlowNode) => {
      setSelectedEdgeId(null);
      onSelectShape(node.id);
    },
    [onSelectShape]
  );

  const handleEdgeClick = useCallback(
    (_event: React.MouseEvent, edge: Edge) => setSelectedEdgeId(edge.id),
    []
  );

  const handleNodeDoubleClick = useCallback(() => onOpenShape(), [onOpenShape]);

  const handleNodeDragStop: OnNodeDrag<FlowNode> = useCallback(
    (_event: MouseEvent | TouchEvent, node: FlowNode) => {
      onMoveShape(node.id, {
        x: node.position.x + cardWidth / 2,
        y: node.position.y + cardHeight / 2,
      });
      onMoveEnd();
      isDraggingNodeRef.current = false;
    },
    [onMoveEnd, onMoveShape]
  );

  const handleNodeDragStart: OnNodeDrag<FlowNode> = useCallback(() => {
    isDraggingNodeRef.current = true;
    onMoveStart();
  }, [onMoveStart]);

  const handleNodeDrag: OnNodeDrag<FlowNode> = useCallback(
    (_event: MouseEvent | TouchEvent, node: FlowNode) => {
      onMovePreview(node.id, {
        x: node.position.x + cardWidth / 2,
        y: node.position.y + cardHeight / 2,
      });
    },
    [onMovePreview]
  );

  const handleConnect = useCallback(
    (connection: Connection) => onConnect(connection),
    [onConnect]
  );

  const handleBeforeDelete: OnBeforeDelete<FlowNode, Edge> = useCallback(
    ({ nodes: deletedNodes, edges: deletedEdges }) => {
      onDelete(
        deletedNodes.map((node) => node.id),
        deletedEdges.map((edge) => edge.id)
      );
      return Promise.resolve(false);
    },
    [onDelete]
  );

  return (
    <div className={styles.canvas}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        connectionMode={ConnectionMode.Loose}
        connectionLineType={ConnectionLineType.SmoothStep}
        connectionLineStyle={{ stroke: "#7b9ac4", strokeWidth: 2 }}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodesDraggable={!isConnectMode}
        nodesConnectable
        elementsSelectable={!isConnectMode}
        onNodeClick={handleNodeClick}
        onNodeDoubleClick={handleNodeDoubleClick}
        onEdgeClick={handleEdgeClick}
        onPaneClick={() => setSelectedEdgeId(null)}
        onNodeDragStart={handleNodeDragStart}
        onNodeDrag={handleNodeDrag}
        onNodeDragStop={handleNodeDragStop}
        onConnect={handleConnect}
        onBeforeDelete={handleBeforeDelete}
        deleteKeyCode={["Backspace", "Delete"]}
        onInit={(instance) => {
          reactFlowInstanceRef.current = instance;
          onInit(instance);
        }}
        onPaneMouseMove={(event) => {
          const instance = reactFlowInstanceRef.current;
          if (!instance) return;
          onCursorMove(
            instance.screenToFlowPosition({
              x: event.clientX,
              y: event.clientY,
            })
          );
        }}
        fitView
        fitViewOptions={{ padding: 0.3 }}
        minZoom={0.2}
        maxZoom={1.5}
        className={`${styles.flow} ${isConnectMode ? styles.connectMode : ""}`}
        proOptions={{ hideAttribution: true }}
        defaultEdgeOptions={{ type: "smoothstep" }}
      >
        <ViewportPortal>
          {projectUsers.map((user) => {
            const position = cursors[user.userId];
            if (!position) return null;
            const initials =
              `${user.firstName[0] || ""}${user.lastName[0] || ""}`.toUpperCase() ||
              "U";
            return (
              <div
                key={user.userId}
                className={styles.remoteCursor}
                style={
                  {
                    left: position.x,
                    top: position.y,
                    "--cursor-color": user.avatarColor || "#4f46e5",
                    "--cursor-background":
                      user.avatarBackgroundColor || "#eef2ff",
                  } as React.CSSProperties
                }
              >
                <img
                  className={styles.cursorArrow}
                  src="/cursor-arrow.svg"
                  alt=""
                  aria-hidden="true"
                />
                <span className={styles.cursorName}>{initials}</span>
              </div>
            );
          })}
        </ViewportPortal>
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          color="#dce5f0"
        />
        <MiniMap
          className={styles.minimap}
          nodeColor="#94a3b8"
          maskColor="rgba(248, 250, 252, 0.7)"
        />
      </ReactFlow>
    </div>
  );
}
