// indivsual data hover color / change shape type when editing shape / edit data name in overall datas / edit data name in indivisual / copy data / downloaded data with project name / icon component default should be empty
"use client";
import React, { useState, useRef, useEffect, useMemo } from "react";
import { HubConnectionState, type HubConnection } from "@microsoft/signalr";
import { AxiosResponse } from "axios";
import Terminal from "@/shapes/terminal";
import Process from "@/shapes/process";
import Data from "@/shapes/data";
import Desicion from "@/shapes/decision";
import Curve from "@/shapes/curve";
import SelectionFrame from "@/shapes/selectionFrame";
import Selection from "@/shapes/selection";
import Stack from "@/dataStructure/stack";
import Button from "@/components/button";
import OverallSidePanel from "@/sections/overallSidePanel";
import IndivisaulSidePanel from "@/sections/indivisualSidePanel";
import Console from "@/sections/console";
import ProjectModal from "@/sections/projectModal";
import { cloneDeep } from "lodash";
import { validate as validateUuid, v4 as uuidv4 } from "uuid";
import { tailwindColors } from "@/variables/colors";
import * as authAPIs from "@/apis/auth";
import {
  createProjectConnection,
  type ProjectCursor,
  type ProjectUser,
  type ProjectUpdatedEvent,
  type StepPositionPreview,
} from "@/apis/realtime";
import * as shapeAPIs from "@/apis/shape";
import {
  createStep,
  createStepDependency,
  deleteStep,
  deleteStepDependency,
  getStepDependencies,
  getSteps,
  updateStepDetails,
  updateStepPosition,
} from "@/apis/step";
import * as handleUtils from "@/utils/handle";
import * as fileUtils from "@/utils/file";
import { ensureStepIdentifiers } from "@/utils/stepIdentifier";
import { recordStepCreator } from "@/utils/stepCreator";
import Navbar from "@/sections/navbar";
import AuthModal from "@/sections/authModal";
import UserInfoModal from "@/sections/userInfoModal";
import { createProject, getProject, updateProjectName } from "@/apis/project";
import * as ProjectTypes from "@/types/project";
import * as CurveTypes from "@/types/shapes/curve";
import * as CommonTypes from "@/types/common";
import * as AuthTypes from "@/types/apis/auth";
import * as StepApiTypes from "@/types/apis/step";
import * as SelectionTypes from "@/types/shapes/selection";
import * as IndivisaulSidePanelTypes from "@/types/sections/id/indivisualSidePanel";
import * as InputTypes from "@/types/components/input";
import * as PageIdTypes from "@/types/app/pageId";
import * as ConsoleTypes from "@/types/sections/id/console";
import FlowCanvas, {
  type FlowCanvasInstance,
} from "@/components/flowCanvas";
import Alert from "@/components/alert";
import Modal from "@/components/modal";
import * as AlertTypes from "@/types/components/alert";
import type { Connection } from "@xyflow/react";
import styles from "./page.module.css";

const statusIds: Record<CommonTypes.StepStatus, string> = {
  Todo: "a4f6c6d2-8d0d-4c8f-9f7b-8cf9b9f1f001",
  "In Progress": "a4f6c6d2-8d0d-4c8f-9f7b-8cf9b9f1f002",
  Done: "a4f6c6d2-8d0d-4c8f-9f7b-8cf9b9f1f003",
};

const parseStepStatus = (value: unknown): CommonTypes.StepStatus | null => {
  if (typeof value !== "string") return null;
  switch (value.toLowerCase().replace(/\s+/g, "")) {
    case "todo":
      return "Todo";
    case "inprogress":
      return "In Progress";
    case "done":
      return "Done";
    default:
      return null;
  }
};

const isBrowser = typeof window !== "undefined";
const isShapeApiEnabled = false;

const init: PageIdTypes.Init = {
  shape: {
    size: {
      t: { w: 120, h: 60 },
      p: { w: 120, h: 60 },
      d: { w: 120, h: 60 },
      dec: { w: 120, h: 60 },
    },
  },
  authInfo: {
    account: {
      value: undefined,
      status: InputTypes.Status.normal,
      comment: undefined,
    },
    password: {
      value: undefined,
      status: InputTypes.Status.normal,
      comment: undefined,
    },
    email: {
      value: undefined,
      status: InputTypes.Status.normal,
      comment: undefined,
    },
  },
  offset: { x: 0, y: 0 },
};

let ctx: CanvasRenderingContext2D | null | undefined = null,
  ctx_screenshot: CanvasRenderingContext2D | null | undefined = null,
  shapes: (Terminal | Process | Data | Desicion)[] = [],
  candidates: null | (Terminal | Process | Data | Desicion)[] = null,
  curves: CommonTypes.ConnectionCurves = [],
  pressingSelection: null | PageIdTypes.PressingSelection = null,
  pressingCurve: null | PageIdTypes.PressingCurve = null,
  offset: CommonTypes.Vec = cloneDeep(init.offset),
  lastP: CommonTypes.Vec = { x: 0, y: 0 },
  selectionFrame: null | SelectionFrame = null,
  selection: null | Selection = null,
  alginLines: { from: CommonTypes.Vec; to: CommonTypes.Vec }[] = [],
  actions: PageIdTypes.Actions = new Stack(40),
  worker: null | Worker = null;

const curveThresholdStrategy = {
  [CommonTypes.ShapeType.terminator]: {
    l: 0,
    t: 0,
    r: 0,
    b: 0,
  },
  [CommonTypes.ShapeType.process]: {
    l: 0,
    t: 0,
    r: 0,
    b: 0,
  },
  [CommonTypes.ShapeType.data]: {
    l: 8,
    t: 0,
    r: -8,
    b: 0,
  },
  [CommonTypes.ShapeType.decision]: {
    l: 0,
    t: 0,
    r: 0,
    b: 0,
  },
};

const getActionRecords = () => {
  const records: Map<
    string,
    {
      shapes: (Terminal | Process | Data | Desicion)[] | null;
      curves: CommonTypes.ConnectionCurves | null;
    }
  > = new Map();

  return {
    register: (type: CommonTypes.Action) => {
      if (records.get(type)) return;
      records.set(type, {
        shapes: cloneDeep(shapes),
        curves: cloneDeep(curves),
      });
    },
    interrupt: (type: CommonTypes.Action) => {
      if (!records.get(type)) return;
      records.delete(type);
    },
    finish: (type: CommonTypes.Action) => {
      const _shapes = records.get(type)?.shapes;
      const _curves = records.get(type)?.curves;
      if (!_shapes || !_curves) return;
      actions.push({
        type: type,
        shapes: _shapes,
        curves: _curves,
      });
      records.delete(type);
    },
    peekKey: () => {
      const lastKey = Array.from(records.keys()).pop();
      return lastKey;
    },
  };
};

const actionRecords = getActionRecords();

const getNormalP = (
  p: CommonTypes.Vec,
  offset: null | CommonTypes.Vec,
  scale: number
) => {
  offset = offset ? offset : { x: 0, y: 0 };
  return {
    x: p.x / scale - offset.x,
    y: p.y / scale - offset.y,
  };
};

const getScreenP = (
  p: CommonTypes.Vec,
  offset: null | CommonTypes.Vec = { x: 0, y: 0 },
  scale: number = 1
) => {
  offset = offset ? offset : { x: 0, y: 0 };
  return {
    x: (p.x + offset.x) * scale,
    y: (p.y + offset.y) * scale,
  };
};

const getScreenshotShapes = (
  shapes: (Terminal | Process | Data | Desicion)[]
) => {
  const suffix = "screenshot";
  const screenshotShapes: (Terminal | Process | Data | Desicion)[] = [];

  shapes.forEach((shape) => {
    let screenshotShape;

    if (shape instanceof Terminal) {
      screenshotShape = new Terminal(
        shape.id + suffix,
        shape.w,
        shape.h,
        shape.p,
        shape.title
      );
    } else if (shape instanceof Process) {
      screenshotShape = new Process(
        shape.id + suffix,
        shape.w,
        shape.h,
        shape.p,
        shape.title
      );
    } else if (shape instanceof Data) {
      screenshotShape = new Data(
        shape.id + suffix,
        shape.w,
        shape.h,
        shape.p,
        shape.title
      );
    } else if (shape instanceof Desicion) {
      screenshotShape = new Desicion(
        shape.id + suffix,
        shape.w,
        shape.h,
        shape.p,
        shape.title
      );
    }

    if (!screenshotShape) return;

    screenshotShapes.push(screenshotShape);
  });

  if (shapes.length !== screenshotShapes.length) return [];

  // TODO: wait for mathcing backend feature
  // screenshotShapes.forEach((screenshotShape, screenshotShapeI) => {
  //   ds.forEach((d) => {
  //     shapes[screenshotShapeI].curves[d].forEach((curve) => {
  //       screenshotShape.createCurve(
  //         curve.shape.id + suffix,
  //         d,
  //         curve.shape.p1,
  //         curve.shape.p2,
  //         curve.shape.cp1,
  //         curve.shape.cp2,
  //         curve.sendTo
  //       );
  //     });
  //   });
  // });

  return screenshotShapes;
};

// TODO: wait for align feature
// const getAlignVertixP = (
//   shapes: (Terminal | Process | Data | Desicion)[],
//   baseVertex?: CommonTypes.Vec
// ) => {
//   let output: { x: null | number; y: null | number } = { x: null, y: null };
//   if (!baseVertex || shapes.length === 0) return output;

//   for (let i = 0; i < shapes.length; i++) {
//     const targetShape = shapes[i];
//     const targetCenter = targetShape.getCenter().m;
//     const targetEdge = targetShape.getEdge();
//     const threshold = 10;

//     // align center
//     // x
//     if (
//       baseVertex.x >= targetCenter.x - threshold &&
//       baseVertex.x <= targetCenter.x + threshold
//     ) {
//       output.x = targetCenter.x;
//     }

//     // y
//     if (
//       baseVertex.y >= targetCenter.y - threshold &&
//       baseVertex.y <= targetCenter.y + threshold
//     ) {
//       output.y = targetCenter.y;
//     }

//     // align left
//     if (
//       baseVertex.x >= targetEdge.l - threshold &&
//       baseVertex.x <= targetEdge.l + threshold
//     ) {
//       output.x = targetEdge.l;
//     }

//     // align right
//     if (
//       baseVertex.x >= targetEdge.r - threshold &&
//       baseVertex.x <= targetEdge.r + threshold
//     ) {
//       output.x = targetEdge.r;
//     }

//     // align top
//     if (
//       baseVertex.y >= targetEdge.t - threshold &&
//       baseVertex.y <= targetEdge.t + threshold
//     ) {
//       output.y = targetEdge.t;
//     }

//     // align bottom
//     if (
//       baseVertex.y >= targetEdge.b - threshold &&
//       baseVertex.y <= targetEdge.b + threshold
//     ) {
//       output.y = targetEdge.b;
//     }
//   }

//   return output;
// };

// TODO: wait for align feature
// const getVertexAlignLines = (
//   shapes: (Terminal | Process | Data | Desicion)[],
//   baseVertex?: CommonTypes.Vec
// ) => {
//   if (!baseVertex || shapes.length === 0) return [];
//   const lines: {
//     from: CommonTypes.Vec;
//     to: CommonTypes.Vec;
//   }[] = [];

//   // align center
//   const vertexes_m = shapes
//     .map((targetShape) => targetShape.getCenter().m)
//     .concat(baseVertex);

//   // y
//   const align_center_y_vertexes = vertexes_m
//     .filter(
//       (vertex) =>
//         Number(baseVertex.y.toFixed(1)) === Number(vertex.y.toFixed(1))
//     )
//     .sort((a, b) => a.x - b.x);

//   if (
//     align_center_y_vertexes.length >= 2 &&
//     align_center_y_vertexes[0] &&
//     align_center_y_vertexes[align_center_y_vertexes.length - 1]
//   ) {
//     lines.push({
//       from: {
//         x: align_center_y_vertexes[0].x || baseVertex.x,
//         y: baseVertex.y,
//       },
//       to: {
//         x:
//           align_center_y_vertexes[align_center_y_vertexes.length - 1].x ||
//           baseVertex.x,
//         y: baseVertex.y,
//       },
//     });
//   }

//   // x
//   const align_center_x_vertexes = vertexes_m
//     .filter(
//       (vertex) =>
//         Number(baseVertex.x.toFixed(1)) === Number(vertex.x.toFixed(1))
//     )
//     .sort((a, b) => a.y - b.y);

//   if (
//     align_center_x_vertexes.length >= 2 &&
//     align_center_x_vertexes[0] &&
//     align_center_x_vertexes[align_center_x_vertexes.length - 1]
//   ) {
//     lines.push({
//       from: {
//         x: baseVertex.x,
//         y: align_center_x_vertexes[0].y || baseVertex.y,
//       },
//       to: {
//         x: baseVertex.x,
//         y:
//           align_center_x_vertexes[align_center_x_vertexes.length - 1].y ||
//           baseVertex.y,
//       },
//     });
//   }

//   // align left
//   const vertexes_l = shapes
//     .map((targetShape) => targetShape.getCenter().l)
//     .concat(baseVertex);

//   const align_l_vertexes = vertexes_l
//     .filter(
//       (vertex) =>
//         Number(baseVertex.x.toFixed(1)) === Number(vertex.x.toFixed(1))
//     )
//     .sort((a, b) => a.y - b.y);

//   if (
//     align_l_vertexes.length >= 2 &&
//     align_l_vertexes[0] &&
//     align_l_vertexes[align_l_vertexes.length - 1]
//   ) {
//     lines.push({
//       from: {
//         x: baseVertex.x,
//         y: align_l_vertexes[0].y || baseVertex.y,
//       },
//       to: {
//         x: baseVertex.x,
//         y: align_l_vertexes[align_l_vertexes.length - 1].y || baseVertex.y,
//       },
//     });
//   }

//   // align right
//   const vertexes_r = shapes
//     .map((targetShape) => targetShape.getCenter().r)
//     .concat(baseVertex);

//   const align_r_vertexes = vertexes_r
//     .filter(
//       (vertex) =>
//         Number(baseVertex.x.toFixed(1)) === Number(vertex.x.toFixed(1))
//     )
//     .sort((a, b) => a.y - b.y);

//   if (
//     align_r_vertexes.length >= 2 &&
//     align_r_vertexes[0] &&
//     align_r_vertexes[align_r_vertexes.length - 1]
//   ) {
//     lines.push({
//       from: {
//         x: baseVertex.x,
//         y: align_r_vertexes[0].y || baseVertex.y,
//       },
//       to: {
//         x: baseVertex.x,
//         y: align_r_vertexes[align_r_vertexes.length - 1].y || baseVertex.y,
//       },
//     });
//   }

//   // align top
//   const vertexes_t = shapes
//     .map((targetShape) => targetShape.getCenter().t)
//     .concat(baseVertex);

//   const align_t_vertexes = vertexes_t
//     .filter(
//       (vertex) =>
//         Number(baseVertex.y.toFixed(1)) === Number(vertex.y.toFixed(1))
//     )
//     .sort((a, b) => a.x - b.x);

//   if (
//     align_t_vertexes.length >= 2 &&
//     align_t_vertexes[0] &&
//     align_t_vertexes[align_t_vertexes.length - 1]
//   ) {
//     lines.push({
//       from: {
//         x: align_t_vertexes[0].x || baseVertex.x,
//         y: baseVertex.y,
//       },
//       to: {
//         x: align_t_vertexes[align_t_vertexes.length - 1].x || baseVertex.x,
//         y: baseVertex.y,
//       },
//     });
//   }

//   // align bottom
//   const vertexes_b = shapes
//     .map((targetShape) => targetShape.getCenter().b)
//     .concat(baseVertex);

//   const align_b_vertexes = vertexes_b
//     .filter(
//       (vertex) =>
//         Number(baseVertex.y.toFixed(1)) === Number(vertex.y.toFixed(1))
//     )
//     .sort((a, b) => a.x - b.x);

//   if (
//     align_b_vertexes.length >= 2 &&
//     align_b_vertexes[0] &&
//     align_b_vertexes[align_b_vertexes.length - 1]
//   ) {
//     lines.push({
//       from: {
//         x: align_b_vertexes[0].x || baseVertex.x,
//         y: baseVertex.y,
//       },
//       to: {
//         x: align_b_vertexes[align_b_vertexes.length - 1].x || baseVertex.x,
//         y: baseVertex.y,
//       },
//     });
//   }

//   return lines;
// };

// TODO: wait for align feature
// const getAlignP = (
//   shapes: (Terminal | Process | Data | Desicion)[],
//   baseShape?: null | Terminal | Process | Data | Desicion
// ) => {
//   let output: { x: null | number; y: null | number } = { x: null, y: null };
//   if (!baseShape || shapes.length === 0) return output;

//   for (let i = 0; i < shapes.length; i++) {
//     const targetShape = shapes[i];
//     if (targetShape.id === baseShape.id) continue;

//     const targetEdge = targetShape.getEdge();
//     const targetCenter = targetShape.getCenter().m;
//     const baseEdge = baseShape.getEdge();
//     const baseCenter = baseShape.getCenter().m;
//     const threshold = 10;

//     // center x & center x
//     if (
//       baseCenter.x >= targetCenter.x - threshold &&
//       baseCenter.x <= targetCenter.x + threshold
//     ) {
//       output.x = targetCenter.x;
//     }

//     // center y & center y
//     if (
//       baseCenter.y >= targetCenter.y - threshold &&
//       baseCenter.y <= targetCenter.y + threshold
//     ) {
//       output.y = targetCenter.y;
//     }

//     // left & left
//     if (
//       baseEdge.l >= targetEdge.l - threshold &&
//       baseEdge.l <= targetEdge.l + threshold
//     ) {
//       output.x = targetEdge.l + baseShape.w / 2;
//     }

//     // left & right
//     if (
//       baseEdge.l >= targetEdge.r - threshold &&
//       baseEdge.l <= targetEdge.r + threshold
//     ) {
//       output.x = targetEdge.r + baseShape.w / 2;
//     }

//     // top & top
//     if (
//       baseEdge.t >= targetEdge.t - threshold &&
//       baseEdge.t <= targetEdge.t + threshold
//     ) {
//       output.y = targetEdge.t + baseShape.h / 2;
//     }

//     // top & bottom
//     if (
//       baseEdge.t >= targetEdge.b - threshold &&
//       baseEdge.t <= targetEdge.b + threshold
//     ) {
//       output.y = targetEdge.b + baseShape.h / 2;
//     }

//     // right & right
//     if (
//       baseEdge.r >= targetEdge.l - threshold &&
//       baseEdge.r <= targetEdge.l + threshold
//     ) {
//       output.x = targetEdge.l - baseShape.w / 2;
//     }

//     // right & left
//     if (
//       baseEdge.r >= targetEdge.r - threshold &&
//       baseEdge.r <= targetEdge.r + threshold
//     ) {
//       output.x = targetEdge.r - baseShape.w / 2;
//     }

//     // bottom & bottom
//     if (
//       baseEdge.b >= targetEdge.b - threshold &&
//       baseEdge.b <= targetEdge.b + threshold
//     ) {
//       output.y = targetEdge.b - baseShape.h / 2;
//     }

//     // bottom & top
//     if (
//       baseEdge.b >= targetEdge.t - threshold &&
//       baseEdge.b <= targetEdge.t + threshold
//     ) {
//       output.y = targetEdge.t - baseShape.h / 2;
//     }
//   }

//   return output;
// };

// TODO: wait for align feature
// const getAlignLines = (
//   targetShapes: (Terminal | Process | Data | Desicion)[],
//   base: {
//     m: CommonTypes.Vec;
//     l: number;
//     t: number;
//     r: number;
//     b: number;
//   }
// ) => {
//   if (targetShapes.length === 0) return [];
//   const lines: {
//     from: CommonTypes.Vec;
//     to: CommonTypes.Vec;
//   }[] = [];
//   const targets = targetShapes.map((targetShape) => ({
//     m: targetShape.getCenter().m,
//     l: targetShape.getEdge().l,
//     t: targetShape.getEdge().t,
//     r: targetShape.getEdge().r,
//     b: targetShape.getEdge().b,
//   }));

//   console.log("targets", targets);

//   // center x & center x
//   const align_center_x_shapes = targets
//     .filter(
//       (target) => Number(base.m.x.toFixed(1)) === Number(target.m.x.toFixed(1))
//     )
//     .concat([base])
//     .sort((a, b) => a.m.x - b.m.x);

//   if (
//     align_center_x_shapes[0] &&
//     align_center_x_shapes[align_center_x_shapes.length - 1]
//   ) {
//     lines.push({
//       from: {
//         x: base.m.x,
//         y: align_center_x_shapes[0].m.y,
//       },
//       to: {
//         x: base.m.x,
//         y: align_center_x_shapes[align_center_x_shapes.length - 1].m.y,
//       },
//     });
//   }

//   // center y & center y
//   const align_center_y_shapes = targets
//     .filter(
//       (target) => Number(base.m.y.toFixed(1)) === Number(target.m.y.toFixed(1))
//     )
//     .concat([base])
//     .sort((a, b) => a.m.y - b.m.y);

//   if (
//     align_center_y_shapes[0] &&
//     align_center_y_shapes[align_center_y_shapes.length - 1]
//   ) {
//     lines.push({
//       from: {
//         x: align_center_y_shapes[0].m.x,
//         y: base.m.y,
//       },
//       to: {
//         x: align_center_y_shapes[align_center_y_shapes.length - 1].m.x,
//         y: base.m.y,
//       },
//     });
//   }

//   // left & left
//   const align_left_shapes = targets
//     .filter(
//       (target) => Number(base.l.toFixed(1)) === Number(target.l.toFixed(1))
//     )
//     .concat([base])
//     .sort((a, b) => a.m.y - b.m.y);

//   if (align_left_shapes[0] && align_left_shapes[align_left_shapes.length - 1]) {
//     lines.push({
//       from: {
//         x: base.l - 1,
//         y: align_left_shapes[0].m.y,
//       },
//       to: {
//         x: base.l - 1,
//         y: align_left_shapes[align_left_shapes.length - 1].m.y,
//       },
//     });
//   }

//   // left & right
//   const align_left_to_right_shapes = targets
//     .filter((target) => {
//       return Number(base.l.toFixed(1)) === Number(target.r.toFixed(1));
//     })
//     .concat([base])
//     .sort((a, b) => a.m.y - b.m.y);

//   if (
//     align_left_to_right_shapes[0] &&
//     align_left_to_right_shapes[align_left_to_right_shapes.length - 1]
//   ) {
//     lines.push({
//       from: {
//         x: base.l - 1,
//         y: align_left_to_right_shapes[0].m.y,
//       },
//       to: {
//         x: base.l - 1,
//         y: align_left_to_right_shapes[align_left_to_right_shapes.length - 1].m
//           .y,
//       },
//     });
//   }

//   // top & top
//   const align_top_shapes = targets
//     .filter(
//       (target) => Number(base.t.toFixed(1)) === Number(target.t.toFixed(1))
//     )
//     .concat([base])
//     .sort((a, b) => a.m.x - b.m.x);

//   if (align_top_shapes[0] && align_top_shapes[align_top_shapes.length - 1]) {
//     lines.push({
//       from: {
//         x: align_top_shapes[0].m.x,
//         y: base.t - 1,
//       },
//       to: {
//         x: align_top_shapes[align_top_shapes.length - 1].m.x,
//         y: base.t - 1,
//       },
//     });
//   }

//   // top & bottom
//   const align_top_to_bottom_shapes = targets
//     .filter(
//       (target) => Number(base.t.toFixed(1)) === Number(target.b.toFixed(1))
//     )
//     .concat([base])
//     .sort((a, b) => a.m.x - b.m.x);

//   if (
//     align_top_to_bottom_shapes[0] &&
//     align_top_to_bottom_shapes[align_top_to_bottom_shapes.length - 1]
//   ) {
//     lines.push({
//       from: {
//         x: align_top_to_bottom_shapes[0].m.x,
//         y: base.t - 1,
//       },
//       to: {
//         x: align_top_to_bottom_shapes[align_top_to_bottom_shapes.length - 1].m
//           .x,
//         y: base.t - 1,
//       },
//     });
//   }

//   // right & right
//   const align_right_shapes = targets
//     .filter(
//       (target) => Number(base.r.toFixed(1)) === Number(target.r.toFixed(1))
//     )
//     .concat([base])
//     .sort((a, b) => a.m.y - b.m.y);

//   if (
//     align_right_shapes[0] &&
//     align_right_shapes[align_right_shapes.length - 1]
//   ) {
//     lines.push({
//       from: {
//         x: base.r + 1,
//         y: align_right_shapes[0].m.y,
//       },
//       to: {
//         x: base.r + 1,
//         y: align_right_shapes[align_right_shapes.length - 1].m.y,
//       },
//     });
//   }

//   // right & left
//   const align_right_to_left_shapes = targets
//     .filter(
//       (target) => Number(base.r.toFixed(1)) === Number(target.l.toFixed(1))
//     )
//     .concat([base])
//     .sort((a, b) => a.m.y - b.m.y);

//   if (
//     align_right_to_left_shapes[0] &&
//     align_right_to_left_shapes[align_right_to_left_shapes.length - 1]
//   ) {
//     lines.push({
//       from: {
//         x: base.r + 1,
//         y: align_right_to_left_shapes[0].m.y,
//       },
//       to: {
//         x: base.r + 1,
//         y: align_right_to_left_shapes[align_right_to_left_shapes.length - 1].m
//           .y,
//       },
//     });
//   }

//   // bottom & bottom
//   const align_bottom_shapes = targets
//     .filter(
//       (target) => Number(base.b.toFixed(1)) === Number(target.b.toFixed(1))
//     )
//     .concat([base])
//     .sort((a, b) => a.m.x - b.m.x);

//   if (
//     align_bottom_shapes[0] &&
//     align_bottom_shapes[align_bottom_shapes.length - 1]
//   ) {
//     lines.push({
//       from: {
//         x: align_bottom_shapes[0].m.x,
//         y: base.b + 1,
//       },
//       to: {
//         x: align_bottom_shapes[align_bottom_shapes.length - 1].m.x,
//         y: base.b + 1,
//       },
//     });
//   }

//   // bottom & top
//   const align_bottom_to_top_shapes = targets
//     .filter(
//       (target) => Number(base.b.toFixed(1)) === Number(target.t.toFixed(1))
//     )
//     .concat([base])
//     .sort((a, b) => a.m.x - b.m.x);

//   if (
//     align_bottom_to_top_shapes[0] &&
//     align_bottom_to_top_shapes[align_bottom_to_top_shapes.length - 1]
//   ) {
//     lines.push({
//       from: {
//         x: align_bottom_to_top_shapes[0].m.x,
//         y: base.b + 1,
//       },
//       to: {
//         x: align_bottom_to_top_shapes[align_bottom_to_top_shapes.length - 1].m
//           .x,
//         y: base.b + 1,
//       },
//     });
//   }

//   return lines;
// };

// TODO: wait for align feature
// const getShapesInView = (shapes: (Terminal | Process | Data | Desicion)[]) => {
//   const shapesInView: (Terminal | Process | Data | Desicion)[] = [];
//   const viewport = {
//     l: 0,
//     t: 0,
//     r: window.innerWidth,
//     b: window.innerHeight,
//   };

//   shapes.forEach((shape) => {
//     const edge = shape.getEdge();

//     if (
//       ((edge.l >= viewport.l && edge.l <= viewport.r) ||
//         (edge.r >= viewport.l && edge.r <= viewport.r)) &&
//       ((edge.t >= viewport.t && edge.t <= viewport.b) ||
//         (edge.b >= viewport.t && edge.b <= viewport.b))
//     ) {
//       shapesInView.push(shape);
//     }
//   });

//   return shapesInView;
// };

const frameSelect = (
  selectionFrame: null | undefined | SelectionFrame,
  offset: CommonTypes.Vec = { x: 0, y: 0 },
  scale: number = 1
) => {
  if (!selectionFrame) return [];
  // define which shape in select area
  const shapesInSelectingArea = (() => {
    const shapesInArea: CommonTypes.Shapes = [];

    const normalSelectAreaP = {
      start: getNormalP(selectionFrame.p.start, offset, scale),
      end: getNormalP(selectionFrame.p.end, offset, scale),
    };

    shapes.forEach((shape) => {
      if (!normalSelectAreaP) return;
      const theEdge = shape.getEdge();

      const l =
          normalSelectAreaP.start.x < normalSelectAreaP.end.x
            ? normalSelectAreaP.start.x
            : normalSelectAreaP.end.x,
        t =
          normalSelectAreaP.start.y < normalSelectAreaP.end.y
            ? normalSelectAreaP.start.y
            : normalSelectAreaP.end.y,
        r =
          normalSelectAreaP.start.x > normalSelectAreaP.end.x
            ? normalSelectAreaP.start.x
            : normalSelectAreaP.end.x,
        b =
          normalSelectAreaP.start.y > normalSelectAreaP.end.y
            ? normalSelectAreaP.start.y
            : normalSelectAreaP.end.y;

      const x1 = Math.max(theEdge.l, l),
        y1 = Math.max(theEdge.t, t),
        x2 = Math.min(theEdge.r, r),
        y2 = Math.min(theEdge.b, b);

      if (x2 > x1 && y2 > y1) {
        shapesInArea.push(shape);
      }
    });

    return shapesInArea;
  })();

  selection = new Selection(`selectionArea_${uuidv4()}`, shapesInSelectingArea);
};

const getCurve = (
  id: string,
  d: CommonTypes.Direction,
  w: number,
  h: number,
  p: CommonTypes.Vec,
  threshold: {
    l: number;
    t: number;
    r: number;
    b: number;
  } = {
    l: 0,
    t: 0,
    r: 0,
    b: 0,
  },
  text = ""
) => {
  let p1: CommonTypes.Vec = { x: 0, y: 0 };
  let p2: CommonTypes.Vec = { x: 0, y: 0 };
  let cp1: CommonTypes.Vec = { x: 0, y: 0 };
  let cp2: CommonTypes.Vec = { x: 0, y: 0 };

  const arrow_h = 12;
  const distance = Selection.__sendingPoint__.distance;

  switch (d) {
    case CommonTypes.Direction.l:
      p1 = {
        x: p.x - w / 2 + threshold.l,
        y: p.y,
      };
      p2 = {
        x: p.x - w / 2 - distance + arrow_h,
        y: p.y,
      };
      cp1 = p1;
      cp2 = {
        x: (p1.x + p2.x) / 2,
        y: p.y,
      };
      break;

    case CommonTypes.Direction.t:
      p1 = {
        x: p.x,
        y: p.y - h / 2 + threshold.t,
      };
      p2 = {
        x: p1.x,
        y: p1.y - distance + arrow_h,
      };
      cp1 = p1;
      cp2 = {
        x: p.x,
        y: (p1.y + p2.y) / 2,
      };
      break;

    case CommonTypes.Direction.r:
      p1 = {
        x: p.x + w / 2 + threshold.r,
        y: p.y,
      };
      p2 = {
        x: p1.x + distance - arrow_h,
        y: p1.y,
      };
      cp1 = p1;
      cp2 = {
        x: (p1.x + p2.x) / 2,
        y: p.y,
      };
      break;

    case CommonTypes.Direction.b:
      p1 = {
        x: p.x,
        y: p.y + h / 2 + threshold.b,
      };
      p2 = {
        x: p1.x,
        y: p1.y + distance - arrow_h,
      };
      cp1 = p1;
      cp2 = {
        x: p.x,
        y: (p1.y + p2.y) / 2,
      };
      break;
  }

  return new Curve(id, p1, cp1, cp2, p2, text);
};

const getCurveStickingCp1Cp2 = (
  fromD: CommonTypes.Direction,
  toD: CommonTypes.Direction,
  curve: Curve,
  p1: CommonTypes.Vec,
  p2: CommonTypes.Vec
) => {
  if (!fromD || !toD || !p1 || !p2) return [null, null];

  const distance = {
    x: Math.abs(p1.x - p2.x),
    y: Math.abs(p1.y - p2.y),
  };
  const margin = {
    x: distance.x / 2,
    y: distance.y / 2,
  };
  const min = curve.arrowAttr.h;

  if (fromD === CommonTypes.Direction.l && toD === CommonTypes.Direction.l) {
    return [
      {
        x: p1.x - min * 2 - margin.y,
        y: p1.y,
      },
      {
        x: p2.x - min * 2 - margin.y,
        y: p2.y,
      },
    ];
  }
  if (fromD === CommonTypes.Direction.l && toD === CommonTypes.Direction.t) {
    return [
      {
        x: p1.x - min * 2 - margin.x,
        y: p1.y,
      },
      {
        x: p2.x,
        y: p2.y - min * 2 - margin.y,
      },
    ];
  }
  if (fromD === CommonTypes.Direction.l && toD === CommonTypes.Direction.r) {
    return [
      {
        x: p1.x - min * 2 - margin.x,
        y: p1.y,
      },
      {
        x: p2.x + min * 2 + margin.x,
        y: p2.y,
      },
    ];
  }
  if (fromD === CommonTypes.Direction.l && toD === CommonTypes.Direction.b) {
    return [
      {
        x: p1.x - min * 2 - margin.x,
        y: p1.y,
      },
      {
        x: p2.x,
        y: p2.y + min * 2 + margin.y,
      },
    ];
  }

  if (fromD === CommonTypes.Direction.t && toD === CommonTypes.Direction.l) {
    return [
      {
        x: p1.x,
        y: p1.y - min - margin.y,
      },
      {
        x: p2.x - min - margin.x,
        y: p2.y,
      },
    ];
  }
  if (fromD === CommonTypes.Direction.t && toD === CommonTypes.Direction.t) {
    return [
      {
        x: p1.x,
        y: p1.y - min * 2 - margin.x,
      },
      {
        x: p2.x,
        y: p2.y - min * 2 - margin.x,
      },
    ];
  }
  if (fromD === CommonTypes.Direction.t && toD === CommonTypes.Direction.r) {
    return [
      {
        x: p1.x,
        y: p1.y - min - margin.y,
      },
      {
        x: p2.x + min + margin.x,
        y: p2.y,
      },
    ];
  }
  if (fromD === CommonTypes.Direction.t && toD === CommonTypes.Direction.b) {
    return [
      {
        x: p1.x,
        y: p1.y - min * 2 - margin.y,
      },
      {
        x: p2.x,
        y: p2.y + min * 2 + margin.y,
      },
    ];
  }

  if (fromD === CommonTypes.Direction.r && toD === CommonTypes.Direction.l) {
    return [
      {
        x: p1.x + min * 2 + margin.x,
        y: p1.y,
      },
      {
        x: p2.x - min * 2 - margin.x,
        y: p2.y,
      },
    ];
  }
  if (fromD === CommonTypes.Direction.r && toD === CommonTypes.Direction.t) {
    return [
      {
        x: p1.x + min * 2 + margin.x,
        y: p1.y,
      },
      {
        x: p2.x,
        y: p2.y - min * 2 - margin.y,
      },
    ];
  }
  if (fromD === CommonTypes.Direction.r && toD === CommonTypes.Direction.r) {
    return [
      {
        x: p1.x + min * 2 + margin.y,
        y: p1.y,
      },
      {
        x: p2.x + min * 2 + margin.y,
        y: p2.y,
      },
    ];
  }
  if (fromD === CommonTypes.Direction.r && toD === CommonTypes.Direction.b) {
    return [
      {
        x: p1.x + min * 2 + margin.x,
        y: p1.y,
      },
      {
        x: p2.x,
        y: p2.y + min * 2 + margin.y,
      },
    ];
  }

  if (fromD === CommonTypes.Direction.b && toD === CommonTypes.Direction.l) {
    return [
      {
        x: p1.x,
        y: p1.y + min + margin.y,
      },
      {
        x: p2.x - min - margin.x,
        y: p2.y,
      },
    ];
  }
  if (fromD === CommonTypes.Direction.b && toD === CommonTypes.Direction.t) {
    return [
      {
        x: p1.x,
        y: p1.y + min * 2 + margin.y,
      },
      {
        x: p2.x,
        y: p2.y - min * 2 - margin.y,
      },
    ];
  }
  if (fromD === CommonTypes.Direction.b && toD === CommonTypes.Direction.r) {
    return [
      {
        x: p1.x,
        y: p1.y + min + margin.y,
      },
      {
        x: p2.x + min + margin.x,
        y: p2.y,
      },
    ];
  }
  if (fromD === CommonTypes.Direction.b && toD === CommonTypes.Direction.b) {
    return [
      {
        x: p1.x,
        y: p1.y + min * 2 + margin.x,
      },
      {
        x: p2.x,
        y: p2.y + min * 2 + margin.x,
      },
    ];
  }

  return [null, null];
};

const movePressingCurve = (
  p: CommonTypes.Vec,
  pressingCurve: null | undefined | PageIdTypes.PressingCurve
) => {
  if (!pressingCurve) return true;
  actionRecords.register(CommonTypes.Action.disconnect);

  const [toD, p2] = (() => {
    for (let i = 0; i < shapes.length; i++) {
      const shape = shapes[i];

      if (shape.id === pressingCurve.from.shape.id) continue;

      const quarterD = shape.checkQuarterArea(p);
      if (quarterD) {
        const edgeM = shape.getCenter()[quarterD];
        const curveThreshold = curveThresholdStrategy[shape.type][quarterD];
        const threshold = {
          x:
            quarterD === CommonTypes.Direction.l ||
            quarterD === CommonTypes.Direction.r
              ? curveThreshold
              : 0,
          y:
            quarterD === CommonTypes.Direction.t ||
            quarterD === CommonTypes.Direction.b
              ? curveThreshold
              : 0,
        };

        return [
          quarterD,
          { x: edgeM.x + threshold.x, y: edgeM.y + threshold.y },
        ];
      }
    }

    return [null, null];
  })();

  if (toD && p2) {
    //stick
    const p1 = pressingCurve?.shape.p1;
    const [cp1, cp2] = getCurveStickingCp1Cp2(
      pressingCurve?.from.d,
      toD,
      pressingCurve.shape,
      p1,
      p2
    );
    if (!p1 || !cp1 || !cp2 || !p2) return true;

    pressingCurve?.shape.locateHandler(CurveTypes.PressingTarget.cp1, cp1);
    pressingCurve?.shape.locateHandler(CurveTypes.PressingTarget.cp2, cp2);
    pressingCurve?.shape.locateHandler(CurveTypes.PressingTarget.p2, p2);
  } else {
    // move
    const p2 = p;
    const cp1 = pressingCurve?.shape.p1;
    const cp2 = (() => {
      switch (pressingCurve.from.d) {
        case CommonTypes.Direction.l:
          return {
            x: (pressingCurve.shape.p2.x + pressingCurve.shape.p1.x) / 2,
            y: pressingCurve.from.shape.p.y,
          };

        case CommonTypes.Direction.t:
          return {
            x: pressingCurve.from.shape.p.x,
            y: (pressingCurve.shape.p2.y + pressingCurve.shape.p1.y) / 2,
          };

        case CommonTypes.Direction.r:
          return {
            x: (pressingCurve.shape.p2.x + pressingCurve.shape.p1.x) / 2,
            y: pressingCurve.from.shape.p.y,
          };

        case CommonTypes.Direction.b:
          return {
            x: pressingCurve.from.shape.p.x,
            y: (pressingCurve.shape.p2.y + pressingCurve.shape.p1.y) / 2,
          };
      }
    })();

    pressingCurve?.shape.locateHandler(CurveTypes.PressingTarget.cp1, cp1);
    pressingCurve?.shape.locateHandler(CurveTypes.PressingTarget.cp2, cp2);
    pressingCurve.shape.locateHandler(CurveTypes.PressingTarget.p2, p2);
  }

  return false;
};

const defineSelectionFrameRange = (
  p: CommonTypes.Vec,
  isMovingViewport: boolean = false
) => {
  if (isMovingViewport || !selectionFrame) return true;
  selectionFrame?.drag(p);
  return false;
};

const getShapeIdMap = (shapes: CommonTypes.Shapes) => {
  const map: { [id: string]: boolean } = {};

  shapes.forEach((shape) => {
    map[shape.id] = true;
  });

  return map;
};

const syncCurvePosition = (shapes: CommonTypes.Shapes) => {
  const shapeIdMap = getShapeIdMap(shapes);

  curves.forEach((curve) => {
    const isSender = shapeIdMap[curve.from.shape.id];
    const isReciever = shapeIdMap[curve.to.shape.id];

    if (isSender) {
      moveSenderCurve(
        curve.from.d,
        curve.to.d,
        curve.shape,
        curve.from.shape.id
      );
    }
    if (isReciever) {
      moveRecieverCurve(
        curve.from.d,
        curve.to.d,
        curve.shape,
        curve.to.shape.id
      );
    }
  });
};

const recordLastP = (p: CommonTypes.Vec) => {
  lastP = p;
};

const moveSenderCurve = (
  fromD: CommonTypes.Direction,
  toD: CommonTypes.Direction,
  curve: null | undefined | Curve,
  senderId: null | undefined | string
) => {
  const sender = shapes.find((shape) => shape.id === senderId);

  if (!sender || !curve) return;

  const edgeM = sender.getCenter()[fromD];
  const curveThreshold = curveThresholdStrategy[sender.type][fromD];
  const threshold = {
    x:
      fromD === CommonTypes.Direction.l || fromD === CommonTypes.Direction.r
        ? curveThreshold
        : 0,
    y:
      fromD === CommonTypes.Direction.t || fromD === CommonTypes.Direction.b
        ? curveThreshold
        : 0,
  };
  const p1 = {
    x: edgeM.x + threshold.x,
    y: edgeM.y + threshold.y,
  };
  const p2 = curve.p2;
  const [cp1, cp2] = getCurveStickingCp1Cp2(fromD, toD, curve, p1, p2);

  if (!p1 || !p2 || !cp1 || !cp2) return;

  curve.locateHandler(CurveTypes.PressingTarget.p1, p1);
  curve.locateHandler(CurveTypes.PressingTarget.cp1, cp1);
  curve.locateHandler(CurveTypes.PressingTarget.cp2, cp2);
};

const moveRecieverCurve = (
  fromD: CommonTypes.Direction,
  toD: CommonTypes.Direction,
  curve: null | undefined | Curve,
  recieverId: null | undefined | string
) => {
  const reciever = shapes.find((shape) => shape.id === recieverId);

  if (!reciever || !curve) return;

  const p1 = curve.p1;
  const edgeM = reciever.getCenter()[toD];
  const curveThreshold = curveThresholdStrategy[reciever.type][toD];
  const threshold = {
    x:
      toD === CommonTypes.Direction.l || toD === CommonTypes.Direction.r
        ? curveThreshold
        : 0,
    y:
      toD === CommonTypes.Direction.t || toD === CommonTypes.Direction.b
        ? curveThreshold
        : 0,
  };
  const p2 = {
    x: edgeM.x + threshold.x,
    y: edgeM.y + threshold.y,
  };
  const [cp1, cp2] = getCurveStickingCp1Cp2(fromD, toD, curve, p1, p2);

  if (!p1 || !p2 || !cp1 || !cp2) return;

  curve.locateHandler(CurveTypes.PressingTarget.cp1, cp1);
  curve.locateHandler(CurveTypes.PressingTarget.cp2, cp2);
  curve.locateHandler(CurveTypes.PressingTarget.p2, p2);
};

const startMovingViewport = (isPressingSpace: boolean, p: CommonTypes.Vec) => {
  if (!isPressingSpace) return true;

  lastP = p;
  return false;
};

const triggerCurve = (
  p: CommonTypes.Vec,
  selection: null | undefined | Selection,
  scale: number
) => {
  if (!selection) return true;
  const triggerPoint = selection.checkBoundry(p, 0, scale);

  if (
    triggerPoint !== SelectionTypes.PressingTarget.sl &&
    triggerPoint !== SelectionTypes.PressingTarget.st &&
    triggerPoint !== SelectionTypes.PressingTarget.sr &&
    triggerPoint !== SelectionTypes.PressingTarget.sb
  )
    return true;

  const targetShape = selection.shapes[0];
  const triggerDStrategy = {
    [SelectionTypes.PressingTarget.sl]: CommonTypes.Direction.l,
    [SelectionTypes.PressingTarget.st]: CommonTypes.Direction.t,
    [SelectionTypes.PressingTarget.sr]: CommonTypes.Direction.r,
    [SelectionTypes.PressingTarget.sb]: CommonTypes.Direction.b,
  };
  const triggerD = triggerDStrategy[triggerPoint];

  curves.find((curve) => curve.from.shape.id === targetShape.id)?.shape.text;

  pressingCurve = {
    from: {
      shape: targetShape,
      origin: cloneDeep(targetShape),
      d: triggerD,
    },
    to: null,
    shape: getCurve(
      `curve_${uuidv4()}`,
      triggerD,
      targetShape.w,
      targetShape.h,
      targetShape.p,
      curveThresholdStrategy[targetShape.type],
      targetShape instanceof Desicion
        ? curves.find((curve) => curve.from.shape.id === targetShape.id)?.shape
            ?.text === "Y"
          ? "N"
          : "Y"
        : ""
    ),
  };

  pressingCurve.shape.selecting = true;
  pressingCurve.shape.draggingVertex = true;

  return false;
};

const pressSelection = (
  p: CommonTypes.Vec,
  selection: null | undefined | Selection,
  scale: number
) => {
  if (!selection) return true;

  const _target = selection.checkBoundry(p, 0, scale);

  if (
    _target !== SelectionTypes.PressingTarget.lt &&
    _target !== SelectionTypes.PressingTarget.rt &&
    _target !== SelectionTypes.PressingTarget.rb &&
    _target !== SelectionTypes.PressingTarget.lb &&
    _target !== SelectionTypes.PressingTarget.m
  )
    return true;

  pressingSelection = {
    selection: selection,
    ghost: cloneDeep(selection),
    target: _target,
  };

  return false;
};

const selectShape = (p: CommonTypes.Vec) => {
  const shape = shapes.findLast((shape) => shape.checkBoundry(p));
  if (!shape) return true;

  deSelectCurve();

  selection = new Selection(
    `selectionArea_${uuidv4()}`,
    [shape],
    getIsSelectionDisableSendingPoint(shape)
  );

  pressingSelection = {
    selection: selection,
    ghost: cloneDeep(selection),
    target: SelectionTypes.PressingTarget.m,
  };

  return false;
};

const startFrameSelecting = (p: CommonTypes.Vec) => {
  deSelect();
  selectionFrame = new SelectionFrame(`selectionFrame_${uuidv4()}`, {
    start: p,
    end: p,
  });

  return false;
};

const selectCurve = (p: CommonTypes.Vec) => {
  for (let i = curves.length - 1; i > -1; i--) {
    const curve = curves[i];

    if (curve.shape.selecting && curve.shape.checkControlPointsBoundry(p)) {
      deSelectShape();
      pressingCurve = {
        from: {
          shape: curve.from.shape,
          origin: cloneDeep(curve.from.shape),
          d: curve.from.d,
        },
        to: {
          shape: curve.to.shape,
          origin: cloneDeep(curve.to.shape),
          d: curve.to.d,
        },
        shape: curve.shape,
      };

      pressingCurve.shape.draggingVertex = true;

      return false;
    }

    if (curve.shape.checkBoundry(p)) {
      deSelectShape();
      curve.shape.selecting = true;
      return false;
    }
  }

  return true;
};

const deSelectShape = () => {
  selection = null;
};

const deSelectCurve = () => {
  curves.forEach((curve) => {
    curve.shape.selecting = false;
  });
};

const deSelect = () => {
  deSelectShape();
  deSelectCurve();
};

const moveViewport = (p: CommonTypes.Vec, isPressingSpace: boolean) => {
  if (!isPressingSpace) return true;
  lastP = p;
  return false;
};

const moveShapes = (
  offsetP: CommonTypes.Vec,
  pressingSelection: null | undefined | PageIdTypes.PressingSelection
) => {
  if (
    !pressingSelection?.selection ||
    pressingSelection?.target !== SelectionTypes.PressingTarget.m
  )
    return true;
  actionRecords.register(CommonTypes.Action.move);

  pressingSelection.selection.move(offsetP);
  syncCurvePosition(shapes);

  return false;
};

const resizeShapes = (
  offsetP: CommonTypes.Vec,
  pressingSelection: null | undefined | PageIdTypes.PressingSelection
) => {
  if (
    !pressingSelection?.selection ||
    (pressingSelection?.target !== SelectionTypes.PressingTarget.lt &&
      pressingSelection?.target !== SelectionTypes.PressingTarget.rt &&
      pressingSelection?.target !== SelectionTypes.PressingTarget.lb &&
      pressingSelection?.target !== SelectionTypes.PressingTarget.rb)
  )
    return true;

  actionRecords.register(CommonTypes.Action.resize);

  pressingSelection.selection.resize(pressingSelection.target, offsetP);
  syncCurvePosition(shapes);

  return false;
};

const connect = (
  curve: Curve,
  from: {
    shape: Terminal | Process | Data | Desicion;
    d: CommonTypes.Direction;
  },
  to: {
    shape: Terminal | Process | Data | Desicion;
    d: CommonTypes.Direction;
  }
) => {
  const curveI = curves.findIndex(
    (currentCurve) => currentCurve.shape.id === curve.id
  );

  if (curveI > -1) {
    curves[curveI] = {
      shape: curve,
      from: {
        shape: from.shape,
        d: from.d,
      },
      to: {
        shape: to.shape,
        d: to.d,
      },
    };
  } else {
    curves.push({
      shape: curve,
      from: {
        shape: from.shape,
        d: from.d,
      },
      to: {
        shape: to.shape,
        d: to.d,
      },
    });
  }
};

const checkConnect = (p: CommonTypes.Vec) => {
  if (!pressingCurve) return;
  let to: {
    d: null | CommonTypes.Direction;
    shape: null | Terminal | Process | Data | Desicion;
  } = {
    d: null,
    shape: null,
  };

  shapes.forEach((shape) => {
    const connectedD =
      shape.checkReceivingPointsBoundry(p) || shape.checkQuarterArea(p);

    if (!connectedD) return;
    to.d = connectedD;
    to.shape = shape;
  });

  if (!to.d && !to.shape) {
    disconnect(
      curves.findIndex((curve) => curve.shape.id === pressingCurve?.shape.id)
    );
    actionRecords.finish(CommonTypes.Action.disconnect);
    return;
  }

  if (
    to.d &&
    to.shape &&
    !(to.d === pressingCurve.to?.d && to.shape === pressingCurve.to?.shape)
  ) {
    actionRecords.register(CommonTypes.Action.connect);
    pressingCurve.shape.selecting = false;

    connect(
      pressingCurve.shape,
      {
        shape: pressingCurve.from.shape,
        d: pressingCurve.from.d,
      },
      {
        shape: to.shape,
        d: to.d,
      }
    );

    actionRecords.finish(CommonTypes.Action.connect);
  }

  actionRecords.interrupt(CommonTypes.Action.disconnect);
};

const disconnect = (curveI: number) => {
  if (curveI < 0) return;
  curves.splice(curveI, 1);
};

const getIsSelectionDisableSendingPoint = (
  shape: undefined | CommonTypes.Step
) => {
  if (!shape) return false;

  if (shape instanceof Desicion) {
    return (
      curves.filter((curve) => curve.from.shape.id === shape.id).length === 2
    );
  }

  return false;
};

const drawShapes = (
  ctx: null | CanvasRenderingContext2D,
  shapes: (Terminal | Process | Data | Desicion | Curve)[],
  offset?: CommonTypes.Vec,
  scale?: number
) => {
  if (!ctx) return;

  shapes.forEach((shape) => {
    if (!ctx) return;
    shape.draw(ctx, offset, scale);
  });

  // pressing?.ghost?.draw(ctx); // TODO: for testing align
};

const drawCurves = (
  ctx: null | CanvasRenderingContext2D,
  curves: Curve[],
  offset?: CommonTypes.Vec,
  scale?: number
) => {
  if (!ctx) return;

  curves.forEach((curve) => {
    if (!ctx) return;
    curve.draw(ctx, offset, scale);
  });
};

const drawAlignLines = (
  ctx: null | CanvasRenderingContext2D,
  alginLines: { from: CommonTypes.Vec; to: CommonTypes.Vec }[],
  offset: CommonTypes.Vec = { x: 0, y: 0 },
  scale: number = 1
) => {
  if (!ctx || alginLines.length === 0) return;

  alginLines.forEach((alginLine) => {
    const fromP = getScreenP(alginLine.from, offset, scale);
    const toP = getScreenP(alginLine.to, offset, scale);
    ctx.save();
    ctx.strokeStyle = tailwindColors.auxiliary;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(fromP.x, fromP.y);
    ctx.lineTo(toP.x, toP.y);
    ctx.stroke();
    ctx.closePath();
    ctx.restore();
  });
};

const draw = (
  $canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  shapes: (Terminal | Process | Data | Desicion)[],
  offset?: CommonTypes.Vec,
  scale?: number,
  isScreenshot?: boolean
) => {
  if (!isBrowser) return;
  $canvas.width = window.innerWidth;
  $canvas.height = window.innerHeight;
  ctx?.clearRect(0, 0, window.innerWidth, window.innerHeight);

  // draw background
  ctx?.beginPath();
  ctx.fillStyle = "#F6F7FA";
  ctx?.fillRect(0, 0, window.innerWidth, window.innerHeight);
  ctx?.closePath();

  drawShapes(ctx, shapes, offset, scale);
  drawCurves(
    ctx,
    curves.map((curve) => curve.shape),
    offset,
    scale
  );
  drawAlignLines(ctx, alginLines, offset, scale);

  // TODO: wait for matching backend features
  // if (!isScreenshot) {
  //   // draw sending point
  //   shapes.forEach((shape) => {
  //     if (!ctx || !shape.selecting) return;
  //     if (
  //       shape instanceof Terminal ||
  //       shape instanceof Process ||
  //       shape instanceof Data ||
  //       (shape instanceof Desicion && !(shape.getText().y && shape.getText().n))
  //     ) {
  //       shape.drawSendingPoint(ctx, offset, scale);
  //     }
  //   });
  // }

  if (!pressingCurve?.to) {
    pressingCurve?.shape.draw(ctx, offset, scale);
  }

  // console.log("selection", selection);

  if (!isScreenshot) {
    // draw selectArea
    if (!!selectionFrame) {
      selectionFrame.draw(ctx);
    }
    if (!!selection) {
      selection.draw(ctx, offset, scale);
      // pressingSelection?.ghost?.draw(ctx, offset, scale);
    }
  }
};

const drawCanvas = (offset?: CommonTypes.Vec, scale?: number) => {
  const $canvas = document.querySelector("canvas");
  if (!$canvas || !ctx) return;
  draw($canvas, ctx, shapes, offset, scale, false);
};

const drawScreenshot = (offset?: CommonTypes.Vec, scale?: number) => {
  const $screenshot: HTMLCanvasElement | null = document.querySelector(
    "canvas[role='screenshot']"
  );
  if (!$screenshot || !ctx_screenshot) return;
  draw(
    $screenshot,
    ctx_screenshot,
    getScreenshotShapes(shapes),
    offset,
    scale,
    true
  );
};

const undo = (
  ctx: undefined | null | CanvasRenderingContext2D,
  offset?: CommonTypes.Vec,
  scale?: number
) => {
  if (!ctx || !shapes) return;

  const action = actions.peek();
  if (!action) return;
  shapes = action?.shapes;
  curves = action?.curves;
  if (selection) {
    const selectingMap = selection.getSelectingMap();
    selection = new Selection(
      selection.id,
      shapes.filter((shape) => selectingMap[shape.id])
    );
  }

  actions.pop();

  drawCanvas(offset, scale);
  drawScreenshot(offset, scale);
};

const syncCandidates = (shapes: CommonTypes.Shapes) => {
  if (!candidates) return;
  // sync with candidates when checking
  shapes.forEach((shape) => {
    const candidate = candidates?.find(
      (candidate) => candidate.id === shape.id
    );
    if (!candidate) return;
    candidate.p = shape.p;
    candidate.w = shape.w;
    candidate.h = shape.h;
  });
};

export default function IdPage() {
  let { current: $canvas } = useRef<HTMLCanvasElement | null>(null);
  let { current: $screenshot } = useRef<HTMLCanvasElement | null>(null);

  const saveTimeoutRef = useRef<number | null>(null);
  const flowInstanceRef = useRef<FlowCanvasInstance | null>(null);
  const [isAuthModalOpen, setIsAccountModalOpen] = useState(false);
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [isDeleteStepConfirmOpen, setIsDeleteStepConfirmOpen] = useState(false);
  const [stepDeleteError, setStepDeleteError] = useState("");
  const [pendingStepDelete, setPendingStepDelete] = useState<{
    nodeIds: string[];
    edgeIds: string[];
  } | null>(null);
  const [space, setSpace] = useState(false);
  const [scale, setScale] = useState(1);
  const [leftMouseBtn, setLeftMouseBtn] = useState(false);
  const [isOverAllSidePanelOpen, setIsOverAllSidePanelOpen] = useState(false);
  const [isIndivisualSidePanelOpen, setIsIndivisualSidePanelOpen] =
    useState(true);
  const [isConsoleOpen, setIsConsoleOpen] = useState(false);
  const [isConnectMode, setIsConnectMode] = useState(false);
  const [steps, setSteps] = useState<CommonTypes.Steps>([]);
  const [stepStatuses, setStepStatuses] = useState<
    Record<string, CommonTypes.StepStatus>
  >({});
  const [datas, setDatas] = useState<PageIdTypes.Datas>([]);
  const [currentProjectId, setCurrentProjectId] = useState<string | null>(
    null
  );
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [currentProjectRole, setCurrentProjectRole] = useState<string | null>(
    null
  );
  const [projectName, setProjectName] = useState({
    inputVal: "Untitled",
    val: "Untitled",
  });
  const [indivisual, setIndivisual] = useState<PageIdTypes.Indivisual>(null);
  const [createImportDatas, setCreateImportDatas] =
    useState<IndivisaulSidePanelTypes.CreateDatas>([]);
  const [addImportDatas, setAddImportDatas] =
    useState<IndivisaulSidePanelTypes.AddDatas>([]);
  const [createUsingDatas, setCreateUsingDatas] =
    useState<IndivisaulSidePanelTypes.CreateDatas>([]);
  const [addUsingDatas, setAddUsingDatas] =
    useState<IndivisaulSidePanelTypes.AddDatas>([]);
  const [createDeleteDatas, setCreateDeleteDatas] =
    useState<IndivisaulSidePanelTypes.CreateDatas>([]);
  const [addDeleteDatas, setAddDeleteDatas] =
    useState<IndivisaulSidePanelTypes.AddDatas>([]);
  const [consoles, setConsoles] = useState<ConsoleTypes.Consoles>([]);
  const [isCheckingData, setIsCheckingData] = useState(false);
  const [isUpsertingShape, setIsUpsertingShape] = useState(false);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [userAvatarUrl, setUserAvatarUrl] = useState("");
  const [userInitials, setUserInitials] = useState("U");
  const [userAvatarColor, setUserAvatarColor] = useState<{
    color: string;
    backgroundColor: string;
  } | null>(null);
  const [isLogIn, setIsLogin] = useState(false);
  const [authModalOpenSignal, setAuthModalOpenSignal] = useState(0);
  const [loginSuccessMessage, setLoginSuccessMessage] = useState("");
  const [isLoginSuccessExiting, setIsLoginSuccessExiting] = useState(false);
  const loginSuccessTimeoutRef = useRef<number | null>(null);
  const [isSaveProjectPromptOpen, setIsSaveProjectPromptOpen] = useState(false);
  const [isSavingProject, setIsSavingProject] = useState(false);
  const [saveProjectError, setSaveProjectError] = useState("");
  const [isProjectSelectionRequired, setIsProjectSelectionRequired] =
    useState(false);
  const [projectUsers, setProjectUsers] = useState<ProjectUser[]>([]);
  const [projectMembers, setProjectMembers] = useState<ProjectUser[]>([]);
  const [remoteCursors, setRemoteCursors] = useState<
    Record<string, ProjectCursor["position"]>
  >({});
  const [remoteStepPositions, setRemoteStepPositions] = useState<
    Record<string, CommonTypes.Vec>
  >({});
  const [latestProjectEvent, setLatestProjectEvent] =
    useState<ProjectUpdatedEvent | null>(null);
  const projectConnectionRef = useRef<HubConnection | null>(null);
  const currentProjectIdRef = useRef(currentProjectId);
  currentProjectIdRef.current = currentProjectId;
  const stepStatusEventVersionsRef = useRef(new Map<string, number>());
  const localCursorRef = useRef<CommonTypes.Vec | null>(null);
  const cursorSendTimeoutRef = useRef<number | null>(null);
  const pendingCursorRef = useRef<CommonTypes.Vec | null>(null);
  const pendingStepPositionsRef = useRef<Map<string, CommonTypes.Vec>>(
    new Map()
  );
  const pendingStepSavePositionsRef = useRef<Map<string, CommonTypes.Vec>>(
    new Map()
  );
  const stepPositionSendTimeoutRef = useRef<number | null>(null);
  const isSendingStepPositionsRef = useRef(false);
  const draggingStepIdsRef = useRef(new Set<string>());
  const pendingRemoteStepPositionsRef = useRef<
    Map<string, StepPositionPreview>
  >(new Map());
  const remoteStepPositionApplyTimeoutRef = useRef<number | null>(null);

  const sendCursor = (position: CommonTypes.Vec) => {
    localCursorRef.current = position;
    pendingCursorRef.current = position;
    if (
      cursorSendTimeoutRef.current !== null ||
      projectConnectionRef.current?.state !== HubConnectionState.Connected ||
      !currentProjectId
    ) {
      return;
    }

    cursorSendTimeoutRef.current = window.setTimeout(() => {
      cursorSendTimeoutRef.current = null;
      const pendingPosition = pendingCursorRef.current;
      const connection = projectConnectionRef.current;
      if (!pendingPosition || !connection || !currentProjectId) return;
      pendingCursorRef.current = null;
      void connection
        .invoke("UpdateCursor", currentProjectId, pendingPosition)
        .catch((error) => console.error("Failed to send cursor position:", error));
    }, 33);
  };

  const sendStepPositionPreview = (
    stepId: string,
    position: CommonTypes.Vec
  ) => {
    pendingStepPositionsRef.current.set(stepId, position);
    pendingStepSavePositionsRef.current.set(stepId, position);
    if (
      stepPositionSendTimeoutRef.current !== null ||
      isSendingStepPositionsRef.current ||
      projectConnectionRef.current?.state !== HubConnectionState.Connected ||
      !currentProjectId
    ) {
      return;
    }

    stepPositionSendTimeoutRef.current = window.setTimeout(() => {
      stepPositionSendTimeoutRef.current = null;
      const connection = projectConnectionRef.current;
      if (!connection || !currentProjectId) return;

      const pendingPositions = Array.from(
        pendingStepPositionsRef.current.entries()
      );
      pendingStepPositionsRef.current.clear();
      if (pendingPositions.length === 0) return;

      isSendingStepPositionsRef.current = true;
      void Promise.all(
        pendingPositions.map(([pendingStepId, pendingPosition]) =>
          connection.invoke(
            "UpdateStepPositionPreview",
            currentProjectId,
            pendingStepId,
            pendingPosition
          )
        )
      )
        .catch((error) =>
          console.error("Failed to send step position preview:", error)
        )
        .finally(() => {
          isSendingStepPositionsRef.current = false;
          if (pendingStepPositionsRef.current.size > 0) {
            stepPositionSendTimeoutRef.current = window.setTimeout(() => {
              stepPositionSendTimeoutRef.current = null;
              const nextEntry = pendingStepPositionsRef.current.entries().next()
                .value as [string, CommonTypes.Vec] | undefined;
              if (nextEntry) {
                sendStepPositionPreview(nextEntry[0], nextEntry[1]);
              }
            }, 33);
          }
        });
    }, 33);
  };

  const onChangeStepStatus = async (
    shapeId: string,
    status: CommonTypes.StepStatus
  ) => {
    if (!currentProjectId || !statusIds[status]) return;

    const eventVersion = stepStatusEventVersionsRef.current.get(shapeId) || 0;
    try {
      const response = await updateStepDetails(currentProjectId, shapeId, {
        statusId: statusIds[status],
      });
      const savedStatus = parseStepStatus(response.data.status);
      if (!savedStatus) {
        console.error(
          "Invalid step status in update response:",
          response.data.status
        );
      } else if (
        currentProjectIdRef.current === currentProjectId &&
        (stepStatusEventVersionsRef.current.get(shapeId) || 0) === eventVersion
      ) {
        stepStatusEventVersionsRef.current.set(shapeId, eventVersion + 1);
        setStepStatuses((currentStatuses) => ({
          ...currentStatuses,
          [shapeId]: savedStatus,
        }));
      }
    } catch (error) {
      console.error("Failed to save step status:", error);
    }
  };

  const movingViewport = useMemo(
    () => space && leftMouseBtn,
    [space, leftMouseBtn]
  );

  const canvasCursor = useMemo(() => {
    if (!space) return "default";
    return leftMouseBtn ? "grabbing" : "grab";
  }, [space, leftMouseBtn]);

  const validateToken = async (requireProjectSelection = false) => {
    try {
      const res: AxiosResponse<any> = await authAPIs.validateToken();
      // If response status is 200 and has id, then user is authenticated
      const isUserAuthorized = res.status === 200 && !!res.data?.id;
      setIsAuthorized(isUserAuthorized);
      if (isUserAuthorized) {
        setCurrentUserId(String(res.data.id));
        if (requireProjectSelection) {
          setIsProjectSelectionRequired(true);
          setIsUserInfoOpen(true);
        }
        const avatarUrl =
          res.data?.avatarUrl ||
          res.data?.profileImageUrl ||
          res.data?.picture ||
          "";
        setUserAvatarUrl(avatarUrl);
        const firstName = res.data?.firstName || "";
        const lastName = res.data?.lastName || "";
        setUserInitials(
          `${firstName[0] || ""}${lastName[0] || ""}`.toUpperCase() || "U"
        );
        setUserAvatarColor(res.data?.avatarColor || null);
      } else {
        setCurrentUserId(null);
        setUserAvatarUrl("");
        setUserInitials("U");
        setUserAvatarColor(null);
      }
    } catch (error) {
      // If error (401 Unauthorized), user is not authenticated
      setIsAuthorized(false);
      setCurrentUserId(null);
      setUserAvatarUrl("");
      setUserInitials("U");
      setUserAvatarColor(null);
    }
  };

  const loadShapes = async () => {
    if (!isShapeApiEnabled) return;

    try {
      const res: AxiosResponse<any> = await shapeAPIs.getShapes();
      const responseData = res.data?.data;

      // Handle both old and new format
      const shapesData = responseData?.shapes || responseData || [];
      const curvesData = responseData?.curves || [];

      // Convert backend shapes to frontend Shape objects
      const loadedShapes: (Terminal | Process | Data | Desicion)[] = [];

      shapesData.forEach((shapeData: any) => {
        const {
          id,
          epNumber,
          title,
          w,
          h,
          p,
          type,
          importDatas,
          usingDatas,
          deleteDatas,
        } = shapeData;
        const position = typeof p === "string" ? JSON.parse(p) : p;

        let shapeObj: Terminal | Process | Data | Desicion | null = null;

        if (type === CommonTypes.ShapeType.terminator) {
          shapeObj = new Terminal(id, w, h, position, title);
        } else if (type === CommonTypes.ShapeType.process) {
          shapeObj = new Process(id, w, h, position, title);
        } else if (type === CommonTypes.ShapeType.data) {
          shapeObj = new Data(id, w, h, position, title);
        } else if (type === CommonTypes.ShapeType.decision) {
          shapeObj = new Desicion(id, w, h, position, title);
        }

        if (shapeObj) {
          if (Number.isSafeInteger(epNumber) && epNumber > 0) {
            shapeObj.epNumber = epNumber;
          }
          // Set data arrays
          if (importDatas && Array.isArray(importDatas)) {
            shapeObj.importDatas = importDatas;
          }
          if (usingDatas && Array.isArray(usingDatas)) {
            shapeObj.usingDatas = usingDatas;
          }
          if (deleteDatas && Array.isArray(deleteDatas)) {
            shapeObj.deleteDatas = deleteDatas;
          }
          loadedShapes.push(shapeObj);
        }
      });

      // Convert backend curves to frontend Curve objects
      const loadedCurves: CommonTypes.ConnectionCurves = [];

      // Create a map for quick shape lookup by id
      const shapeMap = new Map<string, Terminal | Process | Data | Desicion>();
      loadedShapes.forEach((shape) => {
        shapeMap.set(shape.id, shape);
      });

      if (curvesData && Array.isArray(curvesData)) {
        curvesData.forEach((curveData: any) => {
          try {
            const { from, shape: shapeData, to } = curveData;

            // Find the actual shape objects by id
            const fromShape = shapeMap.get(from?.shapeId);
            const toShape = shapeMap.get(to?.shapeId);

            if (from && shapeData && to && fromShape && toShape) {
              // Create Curve instance
              const curveInstance = new Curve(
                shapeData.id,
                shapeData.p1,
                shapeData.cp1,
                shapeData.cp2,
                shapeData.p2,
                shapeData.text || ""
              );

              // Create connection curve object
              const connectionCurve = {
                shape: curveInstance,
                from: {
                  shape: fromShape,
                  d: from.d,
                },
                to: {
                  shape: toShape,
                  d: to.d,
                },
              };

              loadedCurves.push(connectionCurve);
            }
          } catch (e) {
            console.warn("Failed to reconstruct curve:", curveData, e);
          }
        });
      }

      // Collect all unique data names from shapes and populate overall datas
      const dataNameSet = new Set<string>();
      loadedShapes.forEach((shape) => {
        [
          ...shape.importDatas,
          ...shape.usingDatas,
          ...shape.deleteDatas,
        ].forEach((data) => {
          if (data.text) dataNameSet.add(data.text);
        });
      });
      const overallDatas: PageIdTypes.Datas = Array.from(dataNameSet).map(
        (name) => ({ id: `overallData_${uuidv4()}`, name })
      );
      setDatas(overallDatas);

      // Update shapes and curves
      shapes = loadedShapes;
      curves = loadedCurves;
      checkSteps();
      drawCanvas(offset, scale);
      drawScreenshot(offset, scale);
    } catch (error) {
      console.error("Failed to load shapes:", error);
    }
  };

  const checkSteps = () => {
    ensureStepIdentifiers(shapes);
    setSteps(cloneDeep(shapes));
  };

  const onCreateStep = async (step: CommonTypes.Step) => {
    if (!isAuthorized || !currentProjectId) {
      throw new Error("A signed-in user and selected project are required.");
    }

    const response = await createStep(currentProjectId, {
      title: step.title,
      description: "",
      ac: step.ac,
      width: step.w,
      height: step.h,
      x: step.p.x,
      y: step.p.y,
      ownerId: currentUserId || undefined,
    });
    step.id = response.data.id;
    (step as CommonTypes.Step & { owner?: string; asignee?: string }).owner =
      currentUserId || undefined;
    (step as CommonTypes.Step & { owner?: string; asignee?: string }).asignee =
      currentUserId || undefined;
    (step as CommonTypes.Step & { creatorId?: string }).creatorId =
      response.data.creatorId;
    recordStepCreator(step.id);
    checkSteps();

    if (isAuthorized && currentProjectId) {
      curves.forEach((curve) => {
        if (
          (curve.from.shape !== step && curve.to.shape !== step) ||
          !validateUuid(curve.from.shape.id) ||
          !validateUuid(curve.to.shape.id)
        ) {
          return;
        }
        void createStepDependency(
          currentProjectId,
          curve.to.shape.id,
          curve.from.shape.id,
          {
            sourceDirection: curve.from.d,
            targetDirection: curve.to.d,
          }
        ).catch((error) =>
          console.error("Failed to save step dependency:", error)
        );
      });
    }
  };

  const onSaveStepDetails = async (
    stepId: string,
    details: StepApiTypes.UpdateStepDetailsRequest
  ) => {
    const step = shapes.find((shape) => shape.id === stepId);
    if (!step) throw new Error("Step not found.");

    if (isAuthorized && currentProjectId) {
      await updateStepDetails(currentProjectId, stepId, details);
    }

    if (details.title !== undefined) step.title = details.title;
    if (details.description !== undefined)
      step.description = details.description;
    if (details.ac !== undefined) step.ac = details.ac;
    if (details.ownerId !== undefined) {
      (step as CommonTypes.Step & { owner?: string }).owner =
        details.ownerId;
    }
    updateShapes([...shapes]);
  };

  const updateShapes = (newShapes: CommonTypes.Shapes) => {
    shapes = newShapes;
    syncCurvePosition(shapes);

    if (selection) {
      const selectingMap = selection.getSelectingMap();
      selection = new Selection(
        selection.id,
        shapes.filter((shape) => selectingMap[shape.id]),
        selection.isSendingPointDisabled
      );
    }

    checkSteps();
    setIndivisual((currentIndivisual) => {
      if (!currentIndivisual) return null;
      return shapes.find((shape) => shape.id === currentIndivisual.id) || null;
    });
    drawCanvas(offset, scale);
    drawScreenshot(offset, scale);
  };

  const updateCurves = (newCurves: CommonTypes.ConnectionCurves) => {
    curves = newCurves;
  };

  const onFlowMoveStart = () => {
    actionRecords.register(CommonTypes.Action.move);
  };

  const onFlowMoveShape = (shapeId: string, position: CommonTypes.Vec) => {
    const updatedShapes = shapes.map((shape) => {
      if (shape.id === shapeId) {
        shape.p = position;
      }
      return shape;
    });
    updateShapes(updatedShapes);
    draggingStepIdsRef.current.add(shapeId);
    pendingStepSavePositionsRef.current.set(shapeId, position);
  };

  const onFlowMovePreview = (
    shapeId: string,
    position: CommonTypes.Vec
  ) => {
    draggingStepIdsRef.current.add(shapeId);
    sendStepPositionPreview(shapeId, position);
  };

  const onFlowMoveEnd = () => {
    actionRecords.finish(CommonTypes.Action.move);
    const pendingPositions = Array.from(
      pendingStepSavePositionsRef.current.entries()
    );
    if (isAuthorized && currentProjectId) {
      void Promise.all(
        pendingPositions.map(([stepId, position]) =>
          updateStepPosition(currentProjectId, stepId, position)
        )
      )
        .catch((error) =>
          console.error("Failed to save step position:", error)
        )
        .finally(() => {
          pendingPositions.forEach(([stepId]) =>
            draggingStepIdsRef.current.delete(stepId)
          );
        });
    } else {
      pendingPositions.forEach(([stepId]) =>
        draggingStepIdsRef.current.delete(stepId)
      );
    }
    pendingPositions.forEach(([stepId]) =>
      pendingStepSavePositionsRef.current.delete(stepId)
    );
    scheduleAutoSave();
  };

  const createConnectionCurve = (
    source: CommonTypes.Step,
    target: CommonTypes.Step,
    sourceDirection: CommonTypes.Direction,
    targetDirection: CommonTypes.Direction,
    curveId: string = `curve_${uuidv4()}`
  ): CommonTypes.ConnectionCurves[number] => {
    const sourcePoint = source.getCenter().receivingPoints[sourceDirection];
    const targetPoint = target.getCenter().receivingPoints[targetDirection];
    const getDirectionVector = (direction: CommonTypes.Direction) => {
      switch (direction) {
        case CommonTypes.Direction.l:
          return { x: -1, y: 0 };
        case CommonTypes.Direction.t:
          return { x: 0, y: -1 };
        case CommonTypes.Direction.r:
          return { x: 1, y: 0 };
        case CommonTypes.Direction.b:
          return { x: 0, y: 1 };
      }
    };
    const distance = Math.max(
      40,
      Math.min(
        120,
        Math.hypot(targetPoint.x - sourcePoint.x, targetPoint.y - sourcePoint.y) / 2
      )
    );
    const sourceVector = getDirectionVector(sourceDirection);
    const targetVector = getDirectionVector(targetDirection);
    const curve = new Curve(
      curveId,
      sourcePoint,
      {
        x: sourcePoint.x + sourceVector.x * distance,
        y: sourcePoint.y + sourceVector.y * distance,
      },
      {
        x: targetPoint.x + targetVector.x * distance,
        y: targetPoint.y + targetVector.y * distance,
      },
      targetPoint
    );

    return {
      shape: curve,
      from: { shape: source, d: sourceDirection },
      to: { shape: target, d: targetDirection },
    };
  };

  const onFlowConnect = (connection: Connection) => {
    if (!connection.source || !connection.target) return;
    const source = shapes.find((shape) => shape.id === connection.source);
    const target = shapes.find((shape) => shape.id === connection.target);
    const directions = [
      CommonTypes.Direction.l,
      CommonTypes.Direction.t,
      CommonTypes.Direction.r,
      CommonTypes.Direction.b,
    ];
    const sourceDirection = directions.find(
      (direction) => direction === connection.sourceHandle
    );
    const targetDirection = directions.find(
      (direction) => direction === connection.targetHandle
    );
    if (!source || !target || !sourceDirection || !targetDirection) return;
    if (
      curves.some(
        (curve) =>
          curve.from.shape.id === source.id && curve.to.shape.id === target.id
      )
    ) {
      return;
    }

    const newCurve = createConnectionCurve(
      source,
      target,
      sourceDirection,
      targetDirection
    );
    updateCurves([...curves, newCurve]);
    checkSteps();
    scheduleAutoSave();

    if (
      isAuthorized &&
      currentProjectId &&
      validateUuid(source.id) &&
      validateUuid(target.id)
    ) {
      void createStepDependency(
        currentProjectId,
        target.id,
        source.id,
        {
          sourceDirection,
          targetDirection,
        }
      ).catch((error) => {
        console.error("Failed to save step dependency:", error);
        updateCurves(
          curves.filter((curve) => curve.shape.id !== newCurve.shape.id)
        );
        checkSteps();
        drawCanvas(offset, scale);
      });
    }
  };

  const deleteFlowItems = (nodeIds: string[], edgeIds: string[]) => {
    if (nodeIds.length === 0 && edgeIds.length === 0) return;
    actionRecords.register(CommonTypes.Action.delete);
    const deletedNodeIds = new Set(nodeIds);
    const deletedEdgeIds = new Set(edgeIds);
    const deletedCurves = curves.filter(
      (curve) =>
        deletedEdgeIds.has(curve.shape.id) ||
        deletedNodeIds.has(curve.from.shape.id) ||
        deletedNodeIds.has(curve.to.shape.id)
    );
    if (isAuthorized && currentProjectId) {
      deletedNodeIds.forEach((stepId) => {
        if (!validateUuid(stepId)) return;

        void deleteStep(currentProjectId, stepId).catch((error) => {
          console.error("Failed to delete step:", error);
          setStepDeleteError("Could not confirm deletion on the server. Reload the project to see its current state.");
        });
      });

      deletedCurves.forEach((curve) => {
        if (
          !validateUuid(curve.from.shape.id) ||
          !validateUuid(curve.to.shape.id)
        ) {
          return;
        }
        void deleteStepDependency(
          currentProjectId,
          curve.to.shape.id,
          curve.from.shape.id
        ).catch((error) =>
          console.error("Failed to delete step dependency:", error)
        );
      });
    }
    updateCurves(
      curves.filter(
        (curve) =>
          !deletedEdgeIds.has(curve.shape.id) &&
          !deletedNodeIds.has(curve.from.shape.id) &&
          !deletedNodeIds.has(curve.to.shape.id)
      )
    );
    selection = null;
    setIndivisual(null);
    updateShapes(shapes.filter((shape) => !deletedNodeIds.has(shape.id)));
    actionRecords.finish(CommonTypes.Action.delete);
    scheduleAutoSave();
  };

  const onFlowDelete = (nodeIds: string[], edgeIds: string[]) => {
    if (nodeIds.length === 0) {
      deleteFlowItems(nodeIds, edgeIds);
      return;
    }

    setPendingStepDelete({ nodeIds, edgeIds });
    setIsDeleteStepConfirmOpen(true);
  };

  const onConfirmDeleteSteps = () => {
    if (!pendingStepDelete) return;

    deleteFlowItems(pendingStepDelete.nodeIds, pendingStepDelete.edgeIds);
    setPendingStepDelete(null);
    setIsDeleteStepConfirmOpen(false);
  };

  const onCancelDeleteSteps = () => {
    setPendingStepDelete(null);
    setIsDeleteStepConfirmOpen(false);
    updateShapes([...shapes]);
    updateCurves([...curves]);
  };

  const applyProjectUpdatedEvent = (event: ProjectUpdatedEvent) => {
    const data = event.data as Record<string, unknown>;

    if (
      event.eventType === "step.created" ||
      event.eventType === "step.position-updated" ||
      event.eventType === "step.updated"
    ) {
      const stepId = String(data.id || "");
      if (!validateUuid(stepId)) return;
      const x = Number(data.x);
      const y = Number(data.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;

      const existingStep = shapes.find((shape) => shape.id === stepId);
      if (draggingStepIdsRef.current.has(stepId)) return;
      if (!existingStep) {
        const remoteStep = new Process(
          stepId,
          Number(data.width),
          Number(data.height),
          {
            x,
            y,
          },
          String(data.title || "")
        );
        remoteStep.description = String(data.description || "");
        remoteStep.ac = String(data.ac || "");
        (remoteStep as CommonTypes.Step & { owner?: string; asignee?: string }).owner =
          String(data.ownerId || "");
        (remoteStep as CommonTypes.Step & { owner?: string; asignee?: string }).asignee =
          String(data.ownerId || "");
        (remoteStep as CommonTypes.Step & { creatorId?: string }).creatorId =
          String(data.creatorId || "");
        updateShapes([...shapes, remoteStep]);
        return;
      }

      const updatedStep = cloneDeep(existingStep);
      updatedStep.p = {
        x,
        y,
      };
      updatedStep.title = String(data.title || "");
      updatedStep.description = String(data.description || "");
      updatedStep.ac = String(data.ac || "");
      (updatedStep as CommonTypes.Step & { owner?: string; asignee?: string }).owner =
        String(data.ownerId || "");
      (updatedStep as CommonTypes.Step & { owner?: string; asignee?: string }).asignee =
        String(data.ownerId || "");
      (updatedStep as CommonTypes.Step & { creatorId?: string }).creatorId =
        String(data.creatorId || "");
      updatedStep.w = Number(data.width);
      updatedStep.h = Number(data.height);
      updateShapes(
        shapes.map((shape) => (shape.id === stepId ? updatedStep : shape))
      );
      return;
    }

    if (event.eventType === "step.deleted") {
      const stepId = String(data.stepId || "");
      if (!validateUuid(stepId)) return;

      updateShapes(shapes.filter((shape) => shape.id !== stepId));
      updateCurves(
        curves.filter(
          (curve) =>
            curve.from.shape.id !== stepId && curve.to.shape.id !== stepId
        )
      );
      return;
    }

    if (event.eventType === "step-dependency.created") {
      const stepId = String(data.stepId || "");
      const dependsOnStepId = String(data.dependsOnStepId || "");
      const source = shapes.find((shape) => shape.id === dependsOnStepId);
      const target = shapes.find((shape) => shape.id === stepId);
      if (
        !source ||
        !target ||
        curves.some(
          (curve) =>
            curve.from.shape.id === dependsOnStepId &&
            curve.to.shape.id === stepId
        )
      ) {
        return;
      }

      const validDirections = [
        CommonTypes.Direction.l,
        CommonTypes.Direction.t,
        CommonTypes.Direction.r,
        CommonTypes.Direction.b,
      ];
      const eventSourceDirection = validDirections.find(
        (direction) => direction === data.sourceDirection
      );
      const eventTargetDirection = validDirections.find(
        (direction) => direction === data.targetDirection
      );
      const deltaX = target.getCenter().m.x - source.getCenter().m.x;
      const deltaY = target.getCenter().m.y - source.getCenter().m.y;
      const [sourceDirection, targetDirection] =
        eventSourceDirection && eventTargetDirection
          ? [eventSourceDirection, eventTargetDirection]
          : Math.abs(deltaX) >= Math.abs(deltaY)
            ? deltaX >= 0
              ? [CommonTypes.Direction.r, CommonTypes.Direction.l]
              : [CommonTypes.Direction.l, CommonTypes.Direction.r]
            : deltaY >= 0
              ? [CommonTypes.Direction.b, CommonTypes.Direction.t]
              : [CommonTypes.Direction.t, CommonTypes.Direction.b];

      updateCurves([
        ...curves,
        createConnectionCurve(
          source,
          target,
          sourceDirection,
          targetDirection,
          `dependency_${stepId}_${dependsOnStepId}`
        ),
      ]);
      checkSteps();
      drawCanvas(offset, scale);
      return;
    }

    if (event.eventType === "step-dependency.deleted") {
      const stepId = String(data.stepId || "");
      const dependsOnStepId = String(data.dependsOnStepId || "");
      updateCurves(
        curves.filter(
          (curve) =>
            !(
              curve.from.shape.id === dependsOnStepId &&
              curve.to.shape.id === stepId
            )
        )
      );
      checkSteps();
      drawCanvas(offset, scale);
    }
  };

  const isValidStepPositionPreview = (
    preview: StepPositionPreview
  ): boolean =>
    validateUuid(preview.stepId) &&
    Number.isFinite(preview.position?.x) &&
    Number.isFinite(preview.position?.y);

  const applyStepPositionPreview = (preview: StepPositionPreview) => {
    if (!preview || !isValidStepPositionPreview(preview)) return;

    if (
      preview.userId === currentUserId ||
      draggingStepIdsRef.current.has(preview.stepId)
    ) {
      return;
    }

    pendingRemoteStepPositionsRef.current.set(preview.stepId, preview);
    if (remoteStepPositionApplyTimeoutRef.current !== null) return;

    remoteStepPositionApplyTimeoutRef.current = window.setTimeout(() => {
      remoteStepPositionApplyTimeoutRef.current = null;
      const previews = Array.from(
        pendingRemoteStepPositionsRef.current.values()
      );
      pendingRemoteStepPositionsRef.current.clear();

      const positions = new Map(
        previews
          .filter(
            (currentPreview) =>
              isValidStepPositionPreview(currentPreview) &&
              !draggingStepIdsRef.current.has(currentPreview.stepId)
          )
          .map((currentPreview) => [
            currentPreview.stepId,
            currentPreview.position,
          ])
      );
      if (positions.size === 0) return;

      setRemoteStepPositions((currentPositions) => {
        const nextPositions = { ...currentPositions };
        positions.forEach((position, stepId) => {
          nextPositions[stepId] = position;
        });
        return nextPositions;
      });
    }, 33);
  };

  const zoom: PageIdTypes.Zoom = (delta, client) => {
    const $canvas = document.querySelector("canvas");
    if (!$canvas) return;
    const scaleAmount = -delta / 500;
    const _scale = scale * (1 + scaleAmount);
    setScale(_scale);

    // --- get offset value
    // zoom the page based on where the cursor is
    const distX = client.x / $canvas.width;
    const distY = client.y / $canvas.height;

    // calculate how much we need to zoom
    const unitsZoomedX = ($canvas.width / _scale) * scaleAmount;
    const unitsZoomedY = ($canvas.height / _scale) * scaleAmount;
    const unitsAddLeft = unitsZoomedX * distX;
    const unitsAddTop = unitsZoomedY * distY;

    offset.x -= unitsAddLeft;
    offset.y -= unitsAddTop;

    drawCanvas(offset, _scale);
  };

  const positioning: PageIdTypes.Positioning = (shapeP) => {
    if (!isBrowser) return;

    flowInstanceRef.current?.setCenter(shapeP.x, shapeP.y, {
      zoom: 1,
      duration: 300,
    });
    offset = {
      x: window.innerWidth / 2 / scale - shapeP.x,
      y: window.innerHeight / 2 / scale - shapeP.y,
    };

    drawCanvas(offset, scale);
  };

  const onSelectStepFromOverallPanel = (shapeId: string) => {
    const targetShape = shapes.find((shape) => shape.id === shapeId);
    if (!targetShape) return;

    deSelectCurve();
    selection = new Selection(
      `selectionArea_${uuidv4()}`,
      [targetShape],
      getIsSelectionDisableSendingPoint(targetShape)
    );

    setIndivisual(targetShape);
    drawCanvas(offset, scale);
    drawScreenshot(offset, scale);
  };

  const terminateDataChecking = () => {
    worker?.terminate();
    candidates = null;
    setIsCheckingData(false);
  };

  const syncIndivisualWithSelection = () => {
    if (selection?.shapes?.length === 1) {
      setIndivisual(cloneDeep(selection.shapes[0]));
      return;
    }

    setIndivisual(null);
  };

  const onMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    setLeftMouseBtn(true);

    const p = {
      x: e.nativeEvent.offsetX,
      y: e.nativeEvent.offsetY,
    };
    const normalP = getNormalP(p, offset, scale);

    if (!!selection) {
      const target = selection.checkBoundry(normalP, 0, scale);
      const anchorTargets = [
        SelectionTypes.PressingTarget.lt,
        SelectionTypes.PressingTarget.rt,
        SelectionTypes.PressingTarget.rb,
        SelectionTypes.PressingTarget.lb,
      ];

      selection.activeTarget =
        target && anchorTargets.includes(target) ? target : null;
    }

    handleUtils.handle([
      () => startMovingViewport(space, p),
      () => pressSelection(normalP, selection, scale),
      () => triggerCurve(normalP, selection, scale),
      () => selectCurve(normalP),
      () => selectShape(normalP),
      () => startFrameSelecting(p),
    ]);

    syncIndivisualWithSelection();

    syncCandidates(shapes);
    drawCanvas(offset, scale);
  };

  const onMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();

    const p = {
        x: e.nativeEvent.offsetX,
        y: e.nativeEvent.offsetY,
      },
      offsetP = {
        x: p.x - lastP.x,
        y: p.y - lastP.y,
      },
      normalP = getNormalP(p, offset, scale),
      normalOffsetP = getNormalP(offsetP, null, scale);

    if (!!selection) {
      selection.hoverTarget = selection.checkBoundry(normalP, 0, scale);
    }

    if (movingViewport) {
      offset.x += normalOffsetP.x;
      offset.y += normalOffsetP.y;
    }

    handleUtils.handle([
      () => moveViewport(p, space),
      () => moveShapes(normalOffsetP, pressingSelection),
      () => resizeShapes(normalOffsetP, pressingSelection),
      () => defineSelectionFrameRange(p),
      () => movePressingCurve(normalP, pressingCurve),
    ]);

    syncIndivisualWithSelection();

    recordLastP(p);

    // TODO: align feature
    // if (!movingViewport && pressing?.shape && !!selectionFrame) {
    //   if (pressing?.target === CommonTypes.SelectAreaTarget.m) {
    //     actionRecords.register(CommonTypes.Action.multiMove);

    //     const shapesInView = getShapesInView(shapes);
    //     const targetAlignShapes = shapesInView.filter(
    //       (shapeInView) => shapeInView.id !== pressing?.shape?.id
    //     );
    //     const alignP = getAlignP(targetAlignShapes, pressing.ghost);

    //     if (alignP?.x || alignP?.y) {
    //       // pressing.shape.locate(alignP);
    //       // locateMultiSelectingShapes(alignP);
    //     }

    //     if (alignP?.x && !alignP?.y) {
    //       const moveP = getNormalP(
    //         {
    //           x: 0,
    //           y: p.y - lastP.y,
    //         },
    //         null,
    //         scale
    //       );
    //     }

    //     // if (!alignP?.x && alignP?.y) {
    //     //   const moveP = getNormalP(
    //     //     {
    //     //       x: p.x - lastP.x,
    //     //       y: 0,
    //     //     },
    //     //     null,
    //     //     scale
    //     //   )
    //     //   pressing.shape.move(
    //     //     getNormalP(
    //     //       moveP,
    //     //       null,
    //     //       scale
    //     //     )
    //     //   );
    //     // }

    //     // if (!alignP?.x && !alignP?.y) {
    //     //   if (pressing.ghost && pressing.shape.p.x !== pressing.ghost?.p.x) {
    //     //     pressing.shape.locate({
    //     //       x: pressing.ghost.getCenter().m.x,
    //     //       y: null,
    //     //     });
    //     //   }

    //     //   if (pressing.ghost && pressing.shape.p.y !== pressing.ghost?.p.y) {
    //     //     pressing.shape.locate({
    //     //       x: null,
    //     //       y: pressing.ghost.getCenter().m.y,
    //     //     });
    //     //   }
    //     //   pressing.shape.move(
    //     //     getNormalP(
    //     //       {
    //     //         x: p.x - lastP.x,
    //     //         y: p.y - lastP.y,
    //     //       },
    //     //       null,
    //     //       scale
    //     //     )
    //     //   );
    //     // }

    //     // pressing.ghost?.move(
    //     //   getNormalP(
    //     //     {
    //     //       x: 0,
    //     //       // x: p.x - lastP.x,
    //     //       y: p.y - lastP.y,
    //     //       // y: 0,
    //     //     },
    //     //     null,
    //     //     scale
    //     //   )
    //     // );

    //     // console.log("alignP", alignP);
    //   }
    //   // else if (
    //   //   pressing?.target === CommonTypes.SelectAreaTarget.lt ||
    //   //   pressing?.target === CommonTypes.SelectAreaTarget.rt ||
    //   //   pressing?.target === CommonTypes.SelectAreaTarget.rb ||
    //   //   pressing?.target === CommonTypes.SelectAreaTarget.lb
    //   // ) {
    //   //   actionRecords.register(CommonTypes.Action.multiResize);
    //   //   // resizeMultiSelectingShapes(pressing?.target, offsetP, scale);
    //   // }

    //   // // const multiSelectingMap = getMultSelectingMap();

    //   // shapes.forEach((shape) => {
    //   //   // if (!multiSelectingMap[shape.id]) return;
    //   //   moveCurve(shape);
    //   // });
    // }

    // if (
    //   !movingViewport &&
    //   pressing?.shape &&
    //   multiSelectShapeIds.length === 0
    // ) {
    //   if (pressing?.target === CoreTypes.PressingTarget.m) {
    //     actionRecords.register(CommonTypes.Action.move);

    //     const shapesInView = getShapesInView(shapes);
    //     const targetAlignShapes = shapesInView.filter(
    //       (shapeInView) => shapeInView.id !== pressing?.shape?.id
    //     );
    //     alginLines = getAlignLines(targetAlignShapes, {
    //       m: pressing.shape.getCenter().m,
    //       l: pressing.shape.getEdge().l,
    //       t: pressing.shape.getEdge().t,
    //       r: pressing.shape.getEdge().r,
    //       b: pressing.shape.getEdge().b,
    //     });

    //     const alignP = getAlignP(targetAlignShapes, pressing.ghost);

    //     if (alignP?.x || alignP?.y) {
    //       pressing.shape.locate(alignP);
    //     }

    //     if (alignP?.x && !alignP?.y) {
    //       pressing.shape.move(
    //         getNormalP(
    //           {
    //             x: 0,
    //             y: p.y - lastP.y,
    //           },
    //           null,
    //           scale
    //         )
    //       );
    //     }

    //     if (!alignP?.x && alignP?.y) {
    //       pressing.shape.move(
    //         getNormalP(
    //           {
    //             x: p.x - lastP.x,
    //             y: 0,
    //           },
    //           null,
    //           scale
    //         )
    //       );
    //     }

    //     if (!alignP?.x && !alignP?.y) {
    //       if (pressing.ghost && pressing.shape.p.x !== pressing.ghost?.p.x) {
    //         pressing.shape.locate({
    //           x: pressing.ghost.getCenter().m.x,
    //           y: null,
    //         });
    //       }

    //       if (pressing.ghost && pressing.shape.p.y !== pressing.ghost?.p.y) {
    //         pressing.shape.locate({
    //           x: null,
    //           y: pressing.ghost.getCenter().m.y,
    //         });
    //       }
    //       pressing.shape.move(
    //         getNormalP(
    //           {
    //             x: p.x - lastP.x,
    //             y: p.y - lastP.y,
    //           },
    //           null,
    //           scale
    //         )
    //       );
    //     }

    //     pressing.ghost?.move(
    //       getNormalP(
    //         {
    //           x: p.x - lastP.x,
    //           y: p.y - lastP.y,
    //         },
    //         null,
    //         scale
    //       )
    //     );

    //     syncCandidates(pressing?.shape);
    //     moveCurve(pressing?.shape);
    //   }

    //   if (
    //     pressing?.target === CoreTypes.PressingTarget.lt ||
    //     pressing?.target === CoreTypes.PressingTarget.rt ||
    //     pressing?.target === CoreTypes.PressingTarget.rb ||
    //     pressing?.target === CoreTypes.PressingTarget.lb
    //   ) {
    //     actionRecords.register(CommonTypes.Action.resize);
    //     resizeShape(
    //       shapes,
    //       {
    //         shape: pressing.shape,
    //         ghost: pressing.ghost,
    //         target: pressing.target,
    //       },
    //       getNormalP(offsetP, null, scale)
    //     );

    //     syncCandidates(pressing?.shape);
    //   }
    // }

    syncCandidates(shapes);
    drawCanvas(offset, scale);
    drawScreenshot(offset, scale);
  };

  const onMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();

    const p = {
      x: e.nativeEvent.offsetX,
      y: e.nativeEvent.offsetY,
    };

    setLeftMouseBtn(false);
    if (pressingCurve?.shape) {
      pressingCurve.shape.draggingVertex = false;
    }
    frameSelect(selectionFrame, offset, scale);
    syncIndivisualWithSelection();
    checkConnect(getNormalP(p, offset, scale));
    checkSteps();
    syncCandidates(shapes);

    if (!!selection) {
      selection.activeTarget = null;
      selection.hoverTarget = null;
      selection.isSendingPointDisabled = getIsSelectionDisableSendingPoint(
        selection.shapes[0]
      );
    }

    if (actionRecords.peekKey() === CommonTypes.Action.move) {
      actionRecords.finish(CommonTypes.Action.move);
    }

    if (actionRecords.peekKey() === CommonTypes.Action.resize) {
      actionRecords.finish(CommonTypes.Action.resize);
    }

    selectionFrame = null;
    pressingSelection = null;
    pressingCurve = null;
    alginLines = [];

    drawCanvas(offset, scale);
    drawScreenshot(offset, scale);

    // schedule autosave after mouse interaction (move/resize/connect/etc.)
    scheduleAutoSave();
  };

  const onMouseWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    zoom(e.deltaY, { x: e.clientX, y: e.clientY });
    // debounce save for zoom interactions
    scheduleAutoSave(800);
  };

  // build payload for upsert (used by manual save and autosave)
  const buildPayload = () => {
    const shapesPayload = steps.map((step) => ({
      id: step.id,
      epNumber: step.epNumber,
      title: step.title,
      w: step.w,
      h: step.h,
      p: {
        x: step.p.x,
        y: step.p.y,
      },
      importDatas: step.importDatas,
      usingDatas: step.usingDatas,
      deleteDatas: step.deleteDatas,
      type: step.type,
    }));

    const curvesPayload = curves.map((curve) => ({
      from: {
        d: curve.from.d,
        shapeId: curve.from.shape.id,
      },
      shape: {
        id: curve.shape.id,
        p1: curve.shape.p1,
        cp1: curve.shape.cp1,
        cp2: curve.shape.cp2,
        p2: curve.shape.p2,
        text: curve.shape.text || "",
      },
      to: {
        d: curve.to.d,
        shapeId: curve.to.shape.id,
      },
    }));

    return {
      shapes: shapesPayload,
      curves: curvesPayload,
    };
  };

  const scheduleAutoSave = (delay: number = 800) => {
    if (!isShapeApiEnabled || !isBrowser || !isLogIn) return;
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
    }
    saveTimeoutRef.current = window.setTimeout(async () => {
      try {
        setIsUpsertingShape(true);
        const payload = buildPayload();
        await shapeAPIs.upsert(payload);
      } catch (err) {
        console.error("Auto-save failed:", err);
      } finally {
        setIsUpsertingShape(false);
        saveTimeoutRef.current = null;
      }
    }, delay);
  };

  const getClickedShape = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const p = {
      x: e.nativeEvent.offsetX,
      y: e.nativeEvent.offsetY,
    };

    return shapes.find((shape) =>
      shape.checkBoundry(getNormalP(p, offset, scale))
    );
  };

  const onClickShapeInfo = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();

    const clickedShape = getClickedShape(e);
    if (!clickedShape) return;

    setIndivisual(clickedShape);
  };

  const onDoubleClickShapeInfo = (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();

    const clickedShape = getClickedShape(e);
    if (!clickedShape) return;

    setIndivisual(clickedShape);
    setIsIndivisualSidePanelOpen(true);

    const resetIndivisualSidePanel = () => {
      setCreateImportDatas([]);
      setAddImportDatas([]);
      setCreateUsingDatas([]);
      setAddUsingDatas([]);
      setCreateDeleteDatas([]);
      setAddDeleteDatas([]);
    };

    resetIndivisualSidePanel();
  };

  function handleKeyDown(this: Window, e: KeyboardEvent) {
    if (e.key === " " && !space) {
      e.preventDefault();
      setSpace(true);
    } else if (e.key === "Backspace") {
      if (document.activeElement?.tagName === "INPUT") return;
      const $canvas = document.querySelector("canvas");
      if (!$canvas || !ctx) return;

      deleteSelectingShapes();
      drawCanvas(offset, scale);
      drawScreenshot(offset, scale);
      checkSteps();
    }
  }

  function handleKeyUp(this: Window, e: KeyboardEvent) {
    if (e.key === " " && space) {
      e.preventDefault();
      setSpace(false);
    }
  }

  const deleteSelectingShapes = () => {
    if (!selection) return true;

    const selectingMap = selection.getSelectingMap();
    const nodeIds = shapes
      .filter((shape) => selectingMap[shape.id])
      .map((shape) => shape.id);
    const edgeIds = curves
      .filter(
        (curve) =>
          selectingMap[curve.from.shape.id] ||
          selectingMap[curve.to.shape.id]
      )
      .map((curve) => curve.shape.id);

    onFlowDelete(nodeIds, edgeIds);
  };

  const onClickSaveButton = async () => {
    if (!isShapeApiEnabled) return;

    if (!isLogIn) {
      console.warn("Not logged in - skip saving shapes to backend.");
      return;
    }

    setIsUpsertingShape(true);
    try {
      const payload = buildPayload();
      await shapeAPIs.upsert(payload);
    } catch (err) {
      console.error("Save failed:", err);
    } finally {
      setIsUpsertingShape(false);
    }
  };

  const onClickUploadButton = async () => {
    try {
      await fileUtils.upload("application/json").then((result: any) => {
        if (result && result.shapes && result.curves) {
          // 解析上載的檔案並加載
          const uploadedShapes = result.shapes;
          const uploadedCurves = result.curves;
          // TODO: 實現上載邏輯
          console.log(
            "Uploaded shapes and curves",
            uploadedShapes,
            uploadedCurves
          );
        }
      });
    } catch (error) {
      console.error("Upload failed:", error);
    }
  };

  const onClickDownloadButton = () => {
    const projectData = {
      name: projectName.val,
      shapes: steps.map((step) => ({
        id: step.id,
        epNumber: step.epNumber,
        title: step.title,
        w: step.w,
        h: step.h,
        p: step.p,
        type: step.type,
        importDatas: step.importDatas,
        usingDatas: step.usingDatas,
        deleteDatas: step.deleteDatas,
      })),
      curves: curves.map((curve) => ({
        from: {
          d: curve.from.d,
          shapeId: curve.from.shape.id,
        },
        shape: {
          id: curve.shape.id,
          p1: curve.shape.p1,
          cp1: curve.shape.cp1,
          cp2: curve.shape.cp2,
          p2: curve.shape.p2,
          text: curve.shape.text || "",
        },
        to: {
          d: curve.to.d,
          shapeId: curve.to.shape.id,
        },
      })),
    };

    fileUtils.download(
      projectData,
      "application/json",
      `${projectName.val}.json`
    );
  };

  const onClickLogInButton = async () => {
    if (isAuthorized) {
      // when authorized, clicking opens user info modal (handled via Navbar onClickUser)
    } else {
      setIsLogin(true);
      setAuthModalOpenSignal((signal) => signal + 1);
    }
  };

  const [isUserInfoOpen, setIsUserInfoOpen] = useState(false);

  const onClickUser = () => {
    setIsUserInfoOpen(true);
  };

  useEffect(() => {
    if (!isBrowser) return;
    void validateToken(true);

    (async () => {
      drawCanvas(offset, scale);
      drawScreenshot(offset, scale);
    })();

    const resizeViewport = () => {
      const $canvas = document.querySelector("canvas");
      const $screenshot: HTMLCanvasElement | null = document.querySelector(
        "canvas[role='screenshot']"
      );
      if (!isBrowser || !$canvas || !$screenshot) return;
      $canvas.width = window.innerWidth;
      $canvas.height = window.innerHeight;
      $screenshot.width = window.innerWidth;
      $screenshot.height = window.innerHeight;
      drawCanvas(offset, scale);
      drawScreenshot(offset, scale);
    };

    window.addEventListener("resize", resizeViewport);
    window.addEventListener("beforeunload", function (e) {
      e.preventDefault();
      e.returnValue = "";
      return "";
    });

    return () => {
      if (!isBrowser) return;
      window.removeEventListener("resize", resizeViewport);
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
    };
  }, []);

  // Load saved shapes only when there is no local project to preserve.
  useEffect(() => {
    if (!isAuthorized || isProjectSelectionRequired || steps.length > 0) return;
    loadShapes();
  }, [isAuthorized, isProjectSelectionRequired]);

  useEffect(() => {
    if (!isBrowser) return;
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    return () => {
      if (!isBrowser) return;
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
    };
  }, [space, steps, indivisual]);

  useEffect(() => {
    if (authModalOpenSignal < 1) return;
    setIsAccountModalOpen(true);
  }, [authModalOpenSignal]);

  const onClickAuthModalX = () => {
    setIsAccountModalOpen(false);
  };

  useEffect(
    () => () => {
      if (loginSuccessTimeoutRef.current !== null) {
        window.clearTimeout(loginSuccessTimeoutRef.current);
      }
    },
    []
  );

  const showSuccessMessage = (message: string) => {
    if (loginSuccessTimeoutRef.current !== null) {
      window.clearTimeout(loginSuccessTimeoutRef.current);
    }
    setLoginSuccessMessage(message);
    setIsLoginSuccessExiting(false);
    loginSuccessTimeoutRef.current = window.setTimeout(() => {
      setIsLoginSuccessExiting(true);
      loginSuccessTimeoutRef.current = window.setTimeout(() => {
        setLoginSuccessMessage("");
        setIsLoginSuccessExiting(false);
        loginSuccessTimeoutRef.current = null;
      }, 180);
    }, 3000);
  };

  const afterLogin = (message: string) => {
    showSuccessMessage(message);
    setIsAccountModalOpen(false);
    void validateToken();
    if (steps.length > 0) {
      setSaveProjectError("");
      setIsSaveProjectPromptOpen(true);
      return;
    }

    setIsProjectSelectionRequired(true);
    setIsUserInfoOpen(true);
  };

  const onClickSaveCurrentProject = async () => {
    if (isSavingProject) return;

    setIsSavingProject(true);
    setSaveProjectError("");
    let projectId = currentProjectId;
    try {
      if (!projectId) {
        const projectResponse = await createProject(
          projectName.val || "Untitled Project"
        );
        const project = projectResponse.data as ProjectTypes.Project;
        projectId = String(project.id);

        setCurrentProjectId(projectId);
        setCurrentProjectRole("owner");
        setProjectName({
          inputVal: project.name || projectName.val || "Untitled Project",
          val: project.name || projectName.val || "Untitled Project",
        });
      }

      for (const step of shapes) {
        if (validateUuid(step.id)) continue;

        const response = await createStep(projectId, {
          title: step.title,
          description: step.description,
          ac: step.ac,
          width: step.w,
          height: step.h,
          x: step.p.x,
          y: step.p.y,
          ownerId: currentUserId || undefined,
        });
        step.id = response.data.id;
        (step as CommonTypes.Step & { owner?: string; asignee?: string }).owner =
          currentUserId || undefined;
        (step as CommonTypes.Step & { owner?: string; asignee?: string }).asignee =
          currentUserId || undefined;
        (step as CommonTypes.Step & { creatorId?: string }).creatorId =
          response.data.creatorId;
        recordStepCreator(step.id);
      }

      for (const curve of curves) {
        if (
          !validateUuid(curve.from.shape.id) ||
          !validateUuid(curve.to.shape.id)
        ) {
          continue;
        }
        await createStepDependency(
          projectId,
          curve.to.shape.id,
          curve.from.shape.id,
          {
            sourceDirection: curve.from.d,
            targetDirection: curve.to.d,
          }
        );
      }

      checkSteps();
      if (isShapeApiEnabled) {
        await shapeAPIs.upsert(buildPayload());
      }
      setIsSaveProjectPromptOpen(false);
      showSuccessMessage("Current project saved successfully.");
    } catch (error) {
      console.error("Failed to save current project:", error);
      if (projectId) checkSteps();
      setSaveProjectError(
        projectId
          ? "The project was created, but not all steps could be saved. Please try again."
          : "Unable to save the current project. Please try again."
      );
    } finally {
      setIsSavingProject(false);
    }
  };

  const resetCanvasToDefault = () => {
    shapes = [];
    curves = [];
    selection = null;
    selectionFrame = null;
    pressingSelection = null;
    pressingCurve = null;
    offset = cloneDeep(init.offset);
    actions.clear();
    setSteps([]);
    setStepStatuses({});
    setDatas([]);
    setConsoles([]);
    setIndivisual(null);
    setCurrentProjectId(null);
    setCurrentProjectRole(null);
    setProjectName({ inputVal: "Untitled", val: "Untitled" });
    setScale(1);
    setSpace(false);
    setLeftMouseBtn(false);
    setIsConnectMode(false);
    setIsConsoleOpen(false);
    setIsOverAllSidePanelOpen(false);
    setIsIndivisualSidePanelOpen(true);
    try {
    } catch (error) {
      console.error("Failed to clear step statuses:", error);
    }
    drawCanvas(offset, 1);
    drawScreenshot(offset, 1);
  };

  const onClickDoNotSaveProject = () => {
    resetCanvasToDefault();
    setIsSaveProjectPromptOpen(false);
    setIsProjectSelectionRequired(true);
    setIsUserInfoOpen(true);
  };

  const afterLogout = (message?: string) => {
    setIsAuthorized(false);
    setUserAvatarUrl("");
    setUserInitials("U");
    setUserAvatarColor(null);
    window.localStorage.removeItem("userAvatarUrl");
    resetCanvasToDefault();
    setIsProjectSelectionRequired(false);
    if (message) showSuccessMessage(message);
  };

  const openProject = async (project: ProjectTypes.Project) => {
    try {
      const res = await getProject(project.id);
      const name = res.data?.name || "Untitled Project";
      const projectId = String(res.data?.id ?? project.id);
      const [stepsResponse, dependenciesResponse] = await Promise.all([
        getSteps(projectId),
        getStepDependencies(projectId),
      ]);
      const loadedSteps = stepsResponse.data.map((step) => {
        const loadedStep = new Process(step.id, step.width, step.height, {
            x: step.x,
            y: step.y,
          }, step.title);
        loadedStep.description = step.description;
        loadedStep.ac = step.ac;
        (loadedStep as CommonTypes.Step & { owner?: string }).owner =
          step.ownerId;
        (loadedStep as CommonTypes.Step & { creatorId?: string }).creatorId =
          step.creatorId;
        return loadedStep;
      });
      const loadedStepMap = new Map(loadedSteps.map((step) => [step.id, step]));
      const loadedCurves = dependenciesResponse.data.flatMap((dependency) => {
        const source = loadedStepMap.get(dependency.dependsOnStepId);
        const target = loadedStepMap.get(dependency.stepId);
        if (!source || !target) return [];

        const deltaX = target.getCenter().m.x - source.getCenter().m.x;
        const deltaY = target.getCenter().m.y - source.getCenter().m.y;
        const [sourceDirection, targetDirection] =
          Math.abs(deltaX) >= Math.abs(deltaY)
            ? deltaX >= 0
              ? [CommonTypes.Direction.r, CommonTypes.Direction.l]
              : [CommonTypes.Direction.l, CommonTypes.Direction.r]
            : deltaY >= 0
              ? [CommonTypes.Direction.b, CommonTypes.Direction.t]
              : [CommonTypes.Direction.t, CommonTypes.Direction.b];

        return [
          createConnectionCurve(
            source,
            target,
            sourceDirection,
            targetDirection,
            `dependency_${dependency.stepId}_${dependency.dependsOnStepId}`
          ),
        ];
      });

      shapes = loadedSteps;
      curves = loadedCurves;
      selection = null;
      selectionFrame = null;
      pressingSelection = null;
      pressingCurve = null;
      actions.clear();
      setIndivisual(null);
      setDatas([]);
      setConsoles([]);
      setStepStatuses(
        Object.fromEntries(
          stepsResponse.data.map((step) => [
            step.id,
            parseStepStatus(step.status) || "Todo",
          ])
        )
      );
      checkSteps();
      drawCanvas(offset, scale);
      drawScreenshot(offset, scale);

      setCurrentProjectId(projectId);
      setCurrentProjectRole(res.data?.role || project.role || null);
      setProjectName({ inputVal: name, val: name });
      return true;
    } catch (err) {
      console.error("Failed to load project", err);
      return false;
    }
  };

  const onSelectProject = async (project: ProjectTypes.Project) => {
    if (!(await openProject(project))) return;
    setIsProjectSelectionRequired(false);
    setIsUserInfoOpen(false);
  };

  const onCreateProject = async (project: ProjectTypes.Project) => {
    if (!(await openProject(project))) return;
    setIsProjectSelectionRequired(false);
    setIsUserInfoOpen(false);
  };

  const onClickProjectName = () => {
    setIsProjectModalOpen(true);
  };

  const onProjectDeleted = () => {
    resetCanvasToDefault();
    setIsProjectModalOpen(false);
    setIsProjectSelectionRequired(true);
    setIsUserInfoOpen(true);
  };

  useEffect(() => {
    if (!isAuthorized || !currentProjectId) return;

    const connection = createProjectConnection();
    projectConnectionRef.current = connection;
    let isDisposed = false;

    connection.on("projectUsers", (users: ProjectUser[]) => {
      setProjectUsers(users.filter((user) => user.userId !== currentUserId));
    });
    connection.on("projectMembers", (users: ProjectUser[]) => {
      setProjectMembers(users);
    });
    connection.on("projectUserJoined", (user: ProjectUser) => {
      if (user.userId !== currentUserId) {
        setProjectMembers((users) => [
          ...users.filter((current) => current.userId !== user.userId),
          user,
        ]);
        setProjectUsers((users) => [
          ...users.filter((current) => current.userId !== user.userId),
          user,
        ]);
        if (localCursorRef.current) {
          sendCursor(localCursorRef.current);
        }
      }
    });
    connection.on("projectUserUpdated", (user: ProjectUser) => {
      setProjectMembers((users) => [
        ...users.filter((current) => current.userId !== user.userId),
        user,
      ]);
      if (user.userId !== currentUserId) {
        setProjectUsers((users) => {
          if (!users.some((current) => current.userId === user.userId)) {
            return users;
          }

          return users.map((current) =>
            current.userId === user.userId ? user : current
          );
        });
      }
    });
    connection.on("projectUserLeft", (userId: string) => {
      setProjectUsers((users) => users.filter((user) => user.userId !== userId));
      setRemoteCursors((cursors) => {
        const next = { ...cursors };
        delete next[userId];
        return next;
      });
    });
    connection.on("projectCursorMoved", (cursor: ProjectCursor) => {
      if (cursor.userId !== currentUserId) {
        setRemoteCursors((cursors) => ({
          ...cursors,
          [cursor.userId]: cursor.position,
        }));
      }
    });
    connection.on("projectUpdated", (event: ProjectUpdatedEvent) => {
      if (event.projectId !== currentProjectId || isDisposed) return;
      if (event.updatedBy !== currentUserId) {
        setLatestProjectEvent(event);
      }

      if (
        (event.eventType === "step.created" ||
          event.eventType === "step.updated") &&
        event.data &&
        typeof event.data === "object"
      ) {
        const data = event.data as Record<string, unknown>;
        const status = parseStepStatus(data.status);
        if (typeof data.id === "string" && validateUuid(data.id) && status) {
          const stepId = data.id;
          stepStatusEventVersionsRef.current.set(
            stepId,
            (stepStatusEventVersionsRef.current.get(stepId) || 0) + 1
          );
          setStepStatuses((currentStatuses) => ({
            ...currentStatuses,
            [stepId]: status,
          }));
        }
      }

      if (event.updatedBy !== currentUserId) {
        applyProjectUpdatedEvent(event);
      }
    });
    connection.on("stepPositionPreview", (preview: StepPositionPreview) => {
      applyStepPositionPreview(preview);
    });

    const joinProject = async () => {
      await connection.invoke("JoinProject", currentProjectId);
      if (isDisposed) return;

      const eventVersions = new Map(stepStatusEventVersionsRef.current);
      const response = await getSteps(currentProjectId);
      if (isDisposed || currentProjectIdRef.current !== currentProjectId) return;

      setStepStatuses((currentStatuses) => {
        const nextStatuses = { ...currentStatuses };
        response.data.forEach((step) => {
          const status = parseStepStatus(step.status);
          if (
            status &&
            (stepStatusEventVersionsRef.current.get(step.id) || 0) ===
              (eventVersions.get(step.id) || 0)
          ) {
            nextStatuses[step.id] = status;
          }
        });
        return nextStatuses;
      });
    };

    const connect = async () => {
      try {
        await connection.start();
        if (!isDisposed) {
          await joinProject();
        }
      } catch (error) {
        if (!isDisposed) {
          console.error("Failed to connect to project updates:", error);
        }
      }
    };

    connection.onreconnected(async () => {
      if (isDisposed) return;
      try {
        await joinProject();
      } catch (error) {
        if (!isDisposed) {
          console.error("Failed to rejoin project updates:", error);
        }
      }
    });
    void connect();

    return () => {
      isDisposed = true;
      if (stepPositionSendTimeoutRef.current !== null) {
        window.clearTimeout(stepPositionSendTimeoutRef.current);
        stepPositionSendTimeoutRef.current = null;
      }
      if (remoteStepPositionApplyTimeoutRef.current !== null) {
        window.clearTimeout(remoteStepPositionApplyTimeoutRef.current);
        remoteStepPositionApplyTimeoutRef.current = null;
      }
      pendingStepPositionsRef.current.clear();
      pendingStepSavePositionsRef.current.clear();
      pendingRemoteStepPositionsRef.current.clear();
      setProjectUsers([]);
      setProjectMembers([]);
      setRemoteCursors({});
      setRemoteStepPositions({});
      setLatestProjectEvent(null);
      projectConnectionRef.current = null;
      connection.off("projectUpdated");
      connection.off("stepPositionPreview");
      connection.off("projectUsers");
      connection.off("projectMembers");
      connection.off("projectUserJoined");
      connection.off("projectUserUpdated");
      connection.off("projectUserLeft");
      connection.off("projectCursorMoved");
      void connection.stop();
    };
  }, [currentProjectId, currentUserId, isAuthorized]);

  return (
    <>
      <Navbar
        isAuthorized={isAuthorized}
        isCheckingData={isCheckingData}
        isUpsertingShape={isUpsertingShape}
        onClickSave={onClickSaveButton}
        onClickUpload={onClickUploadButton}
        onClickDownload={onClickDownloadButton}
        onClickLogIn={onClickLogInButton}
        onClickUser={onClickUser}
        onClickProjectName={onClickProjectName}
        projectName={projectName.val}
        projectUsers={projectUsers}
        userAvatarUrl={userAvatarUrl}
        userInitials={userInitials}
        userAvatarColor={userAvatarColor || undefined}
      />

      <AuthModal
        isOpen={isAuthModalOpen}
        isLogIn={isLogIn}
        setIsLogin={setIsLogin}
        onCancel={onClickAuthModalX}
        afterLogin={afterLogin}
        afterLogout={afterLogout}
      />

      <Modal
        isOpen={isSaveProjectPromptOpen}
        onClose={onClickDoNotSaveProject}
        placement="center"
        title="Save this canvas as a new project?"
        okText={isSavingProject ? "Saving..." : "Save Project"}
        cancelText="No, Thanks"
        showCancelButton
        footer
        onCancel={onClickDoNotSaveProject}
        onOk={() => {
          void onClickSaveCurrentProject();
        }}
      >
        <p>
          You have steps on the canvas from before signing in. Would you like
          to save this project to your account?
        </p>
        {saveProjectError && (
          <Alert type={AlertTypes.Type.error} text={saveProjectError} />
        )}
      </Modal>

      <Modal
        isOpen={isDeleteStepConfirmOpen}
        onClose={onCancelDeleteSteps}
        placement="center"
        title="Delete step?"
        okText="Delete Step"
        cancelText="Cancel"
        showCancelButton
        onCancel={onCancelDeleteSteps}
        onOk={onConfirmDeleteSteps}
      >
        <p>This action cannot be undone. The step and its attachments will be deleted.</p>
      </Modal>

      <Modal
        isOpen={Boolean(stepDeleteError)}
        onClose={() => setStepDeleteError("")}
        onCancel={() => setStepDeleteError("")}
        placement="center"
        title="Step deletion failed"
        footer={false}
      >
        <Alert type={AlertTypes.Type.error} text={stepDeleteError} />
      </Modal>

      <UserInfoModal
        isOpen={isUserInfoOpen}
        onClose={() => setIsUserInfoOpen(false)}
        isCloseDisabled={isProjectSelectionRequired}
        afterAvatarChange={async (avatarUrl) => {
          setUserAvatarUrl(avatarUrl);
          if (
            currentProjectId &&
            projectConnectionRef.current?.state === HubConnectionState.Connected
          ) {
            await projectConnectionRef.current.invoke(
              "UpdateMemberProfile",
              currentProjectId
            );
          }
        }}
        afterUserProfileLoad={(profile) => {
          setUserInitials(
            `${profile.firstName?.[0] || ""}${profile.lastName?.[0] || ""}`.toUpperCase() ||
              "U"
          );
          setUserAvatarColor(profile.avatarColor || null);
        }}
        afterCreateProject={onCreateProject}
        onSelectProject={onSelectProject}
        afterLogout={(message) => {
          afterLogout(message);
          setIsUserInfoOpen(false);
        }}
      />

      <ProjectModal
        isOpen={isProjectModalOpen}
        onClose={() => setIsProjectModalOpen(false)}
        isAuthorized={isAuthorized}
        isOwner={currentProjectRole === "owner"}
        projectId={currentProjectId}
        onDeleted={onProjectDeleted}
        projectName={projectName.val}
        onChangeProjectName={async (name) => {
          if (!isAuthorized || !currentProjectId || currentProjectRole !== "owner") {
            return;
          }

          await updateProjectName(currentProjectId, name);
          setProjectName({ inputVal: name, val: name });
        }}
      />

      <OverallSidePanel
        steps={steps}
        stepStatuses={stepStatuses}
        onChangeStepStatus={onChangeStepStatus}
        positioning={positioning}
        selectedShapeId={indivisual?.id || null}
        onSelectStep={onSelectStepFromOverallPanel}
        datas={datas}
        setDatas={setDatas}
        projectName={projectName}
        setProjectName={setProjectName}
        updateShapes={updateShapes}
        shapes={shapes}
        isOverAllSidePanelOpen={isOverAllSidePanelOpen}
        setIsOverAllSidePanelOpen={setIsOverAllSidePanelOpen}
      />

      <IndivisaulSidePanel
        projectId={currentProjectId}
        currentUserId={currentUserId}
        projectMembers={projectMembers}
        projectName={projectName.val}
        isLogIn={isLogIn}
        authModalOpenSignal={authModalOpenSignal}
        setIsLogin={setIsLogin}
        setProjectName={setProjectName}
        shapes={shapes}
        curves={curves}
        stepStatuses={stepStatuses}
        onChangeStepStatus={onChangeStepStatus}
        datas={datas}
        setDatas={setDatas}
        isIndivisualSidePanelOpen={isIndivisualSidePanelOpen}
        setIsIndivisualSidePanelOpen={setIsIndivisualSidePanelOpen}
        indivisual={indivisual}
        setIndivisual={setIndivisual}
        latestProjectEvent={latestProjectEvent}
        createImportDatas={createImportDatas}
        setCreateImportDatas={setCreateImportDatas}
        addImportDatas={addImportDatas}
        setAddImportDatas={setAddImportDatas}
        createUsingDatas={createUsingDatas}
        setCreateUsingDatas={setCreateUsingDatas}
        addUsingDatas={addUsingDatas}
        setAddUsingDatas={setAddUsingDatas}
        createDeleteDatas={createDeleteDatas}
        setCreateDeleteDatas={setCreateDeleteDatas}
        addDeleteDatas={addDeleteDatas}
        setAddDeleteDatas={setAddDeleteDatas}
        draw={() => {
          drawCanvas(offset, scale);
        }}
        updateShapes={updateShapes}
        updateCurves={updateCurves}
        positioning={positioning}
        consoles={consoles}
        setConsoles={setConsoles}
        terminateDataChecking={terminateDataChecking}
        deSelect={deSelect}
        onSaveStepDetails={onSaveStepDetails}
      />

      <Console
        shapes={shapes}
        offset={offset}
        scale={scale}
        zoom={zoom}
        isOverAllSidePanelOpen={isOverAllSidePanelOpen}
        isIndivisualSidePanelOpen={isIndivisualSidePanelOpen}
        setIsIndivisualSidePanelOpen={setIsIndivisualSidePanelOpen}
        isConsoleOpen={isConsoleOpen}
        setIsConsoleOpen={setIsConsoleOpen}
        actionRecords={actionRecords}
        onCreateStep={onCreateStep}
        reload={() => {
          checkSteps();
          drawCanvas(offset, scale);
          drawScreenshot(offset, scale);
          scheduleAutoSave();
        }}
        consoles={consoles}
        positioning={positioning}
        setIndivisual={setIndivisual}
        initShapeSize={init.shape.size}
        isConnectMode={isConnectMode}
        onChangeConnectMode={(isEnabled) => {
          setIsConnectMode(isEnabled);
        }}
        onFitView={() =>
          flowInstanceRef.current?.fitView({ padding: 0.3, duration: 300 })
        }
        onZoomIn={() => flowInstanceRef.current?.zoomIn({ duration: 200 })}
        onZoomOut={() => flowInstanceRef.current?.zoomOut({ duration: 200 })}
      />

      <FlowCanvas
        shapes={steps}
        remoteStepPositions={remoteStepPositions}
        curves={curves}
        stepStatuses={stepStatuses}
        selectedShapeId={indivisual?.id || null}
        onSelectShape={onSelectStepFromOverallPanel}
        onOpenShape={() => setIsIndivisualSidePanelOpen(true)}
        onMovePreview={onFlowMovePreview}
        onMoveShape={onFlowMoveShape}
        onMoveStart={onFlowMoveStart}
        onMoveEnd={onFlowMoveEnd}
        onConnect={onFlowConnect}
        onDelete={onFlowDelete}
        isConnectMode={isConnectMode}
        onInit={(instance) => {
          flowInstanceRef.current = instance;
        }}
        projectUsers={projectUsers}
        cursors={remoteCursors}
        onCursorMove={sendCursor}
      />

      {loginSuccessMessage && (
        <Alert
          className={`${styles.loginSuccessAlert} ${
            isLoginSuccessExiting ? styles.loginSuccessAlertExiting : ""
          }`}
          type={AlertTypes.Type.succeess}
          variant="solid"
          text={loginSuccessMessage}
        />
      )}
    </>
  );
}
