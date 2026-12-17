(() => {
  "use strict";

  const VERSION = 26;
  const WIRE_CULL_CELL_SIZE = 960;
  const NODE_CELL_SIZE = 360;
  const WIRE_LINEAR_PICK_LIMIT = 512;
  const MAX_CULL_QUERY_CELLS = 4096;
  const MAX_WIRE_CULL_RECORD_CELLS = 256;
  const SPATIAL_KEY_STRIDE = 2000003;
  const WIRE_CULL_MARGIN_PIXELS = 24;
  const NODE_CULL_MARGIN_PIXELS = 8;
  const GPU_CURVE_STEPS = 32;
  const GPU_MAX_CURVE_STEPS = 64;
  const FLOATS_PER_WIRE_INSTANCE = 15;
  const WIRE_LAYERS_PER_SEGMENT = 1;
  const FLOATS_PER_NODE_INSTANCE = 6;
  const WEBGPU_WORKGROUP_SIZE = 128;

  const GPU_CULL_OVERSCAN_PIXELS = 384;
  const GPU_CULL_SCALE_REUSE_RATIO = 1.125;
  const WEBGPU_ASYNC_INDEX_THRESHOLD = 20000;
  const WEBGPU_INDEX_BATCH_SIZE = 1024;
  const RENDERER_BACKEND_STORAGE_KEY =
    "rml.graph.rendererBackend";
  const RENDERER_BACKENDS = new Set([
    "auto",
    "wgsl",
    "glsl",
    "canvas2d",
    "svg"
  ]);

  function normalizeRendererBackend(value) {
    const normalized = String(value || "auto")
      .trim()
      .toLowerCase();
    if (normalized === "webgpu") {
      return "wgsl";
    }
    if (
      normalized === "webgl" ||
      normalized === "webgl2"
    ) {
      return "glsl";
    }
    return RENDERER_BACKENDS.has(normalized)
      ? normalized
      : null;
  }

  function storedRendererBackend() {
    try {
      return normalizeRendererBackend(
        window.localStorage?.getItem(
          RENDERER_BACKEND_STORAGE_KEY
        )
      ) || "auto";
    } catch {
      return "auto";
    }
  }

  function persistRendererBackend(value) {
    try {
      if (value === "auto") {
        window.localStorage?.removeItem(
          RENDERER_BACKEND_STORAGE_KEY
        );
      } else {
        window.localStorage?.setItem(
          RENDERER_BACKEND_STORAGE_KEY,
          value
        );
      }
    } catch {}
  }

  function curveStepsForScale(
    scale,
    maximumCurveLength = 0
  ) {
    const zoom = Math.max(
      0.0001,
      finite(scale, 1)
    );
    let steps = GPU_CURVE_STEPS;
    if (zoom <= 0.12) {
      steps = 8;
    } else if (zoom <= 0.35) {
      steps = 16;
    } else if (zoom <= 0.75) {
      steps = 24;
    }
    const projectedLength =
      Number.isFinite(maximumCurveLength)
        ? Math.max(0, maximumCurveLength) * zoom
        : Infinity;
    if (projectedLength >= 1800) {
      return GPU_MAX_CURVE_STEPS;
    }
    if (projectedLength >= 900) {
      return Math.max(steps, 48);
    }
    if (projectedLength >= 420) {
      return Math.max(steps, 32);
    }
    if (projectedLength >= 200) {
      return Math.max(steps, 24);
    }
    if (projectedLength >= 80) {
      return Math.max(steps, 16);
    }
    return steps;
  }

  function curveStepsForPresentation(
    scale,
    detailTier = "full"
  ) {
    const steps = curveStepsForScale(
      scale,
      0
    );
    return detailTier === "coarse"
      ? Math.min(steps, 8)
      : detailTier === "summary"
        ? Math.min(steps, 16)
        : steps;
  }

  function curveControlPolygonLength(curve) {
    if (!curve) return 0;
    return (
      Math.hypot(
        curve.p1.x - curve.p0.x,
        curve.p1.y - curve.p0.y
      ) +
      Math.hypot(
        curve.p2.x - curve.p1.x,
        curve.p2.y - curve.p1.y
      ) +
      Math.hypot(
        curve.p3.x - curve.p2.x,
        curve.p3.y - curve.p2.y
      )
    );
  }

  function maximumCurveControlPolygonLength(
    records
  ) {
    let maximum = 0;
    for (const record of records || []) {
      maximum = Math.max(
        maximum,
        curveControlPolygonLength(record?.curve)
      );
      if (!Number.isFinite(maximum)) {
        return Infinity;
      }
    }
    return maximum;
  }

  function webGpuAdapterOptions() {

    return undefined;
  }

  let rendererBackendPreference =
    storedRendererBackend();
  let activeRendererBackend = "none";
  const rendererBackendSubmissionFailures = new Map();

  function markRendererBackendSubmissionFailure(
    backendKind
  ) {
    const previous = rendererBackendSubmissionFailures.get(backendKind);
    rendererBackendSubmissionFailures.set(backendKind, {
      attempts: (previous?.attempts || 0) + 1,
      fallbackCreations: 1
    });
  }

  function rendererBackendTemporarilyUnavailable(
    backendKind
  ) {
    const failure =
      rendererBackendSubmissionFailures.get(backendKind);
    if (!failure) return false;
    const remaining = Math.max(
      0,
      Number(failure.fallbackCreations) || 0
    );
    if (remaining <= 1) {
      rendererBackendSubmissionFailures.delete(
        backendKind
      );
    } else {
      rendererBackendSubmissionFailures.set(
        backendKind,
        {
          ...failure,
          fallbackCreations: remaining - 1
        }
      );
    }
    return remaining > 0;
  }

  function clearRendererBackendSubmissionFailure(
    backendKind
  ) {
    rendererBackendSubmissionFailures.delete(
      backendKind
    );
  }

  const webGpuRuntime = {
    adapter: null,
    device: null,
    format: null,
    pipelines: null,
    error: null,
    ready: null
  };

  webGpuRuntime.ready = (async () => {
    if (
      rendererBackendPreference === "glsl" ||
      rendererBackendPreference === "canvas2d" ||
      rendererBackendPreference === "svg" ||
      typeof navigator === "undefined" ||
      !navigator.gpu
    ) {
      return false;
    }
    let initializedDevice = null;
    try {
      const adapter =
        await navigator.gpu.requestAdapter(
          webGpuAdapterOptions()
        );
      if (!adapter) {
        return false;
      }
      const supportedTextureDimension = Math.max(
        8192,
        Math.floor(
          finite(
            adapter.limits?.maxTextureDimension2D,
            8192
          )
        )
      );
      const requestedTextureDimension = Math.min(
        16384,
        supportedTextureDimension
      );
      const device =
        await adapter.requestDevice(
          requestedTextureDimension > 8192
            ? {
                requiredLimits: {
                  maxTextureDimension2D:
                    requestedTextureDimension
                }
              }
            : undefined
        );
      initializedDevice = device;
      const format =
        navigator.gpu.getPreferredCanvasFormat();
      device.pushErrorScope("validation");
      const pipelineHolder = {
        gpuDevice: device,
        gpuFormat: format,
        gpuPipelines: Object.create(null)
      };
      await GraphWebGpuRenderer.prototype
        .createWebGpuPipelines.call(
          pipelineHolder
        );
      const validationError =
        await device.popErrorScope();
      if (validationError) {
        throw validationError;
      }
      webGpuRuntime.adapter = adapter;
      webGpuRuntime.device = device;
      webGpuRuntime.format = format;
      webGpuRuntime.pipelines =
        pipelineHolder.gpuPipelines;
      initializedDevice = null;
      return true;
    } catch (error) {
      try {
        initializedDevice?.destroy?.();
      } catch {
      }
      webGpuRuntime.error = error;
      console.warn(
        "RML graph WebGPU initialization failed; WebGL2 remains active.",
        error
      );
      return false;
    }
  })();

  function grownCapacity(current, required, minimum = 64) {
    let capacity = Math.max(
      minimum,
      Number.isFinite(current) ? current : 0
    );
    while (capacity < required) {
      capacity *= 2;
    }
    return capacity;
  }

  function clamp(value, minimum, maximum) {
    return Math.min(maximum, Math.max(minimum, value));
  }

  function finite(value, fallback = 0) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  const wireColorComponentsCache = new Map();
  const WIRE_COLOR_CACHE_LIMIT = 512;
  const fallbackWireColorComponents = [0.616, 0.659, 0.706, 1];

  function parseWireColor(text) {
    const hex = text.match(
      /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i
    );
    if (hex) {
      return [
        Number.parseInt(hex[1], 16) / 255,
        Number.parseInt(hex[2], 16) / 255,
        Number.parseInt(hex[3], 16) / 255,
        hex[4] ? Number.parseInt(hex[4], 16) / 255 : 1
      ];
    }

    // Catalog-generated graph colors use the space-separated CSS hsl() form.
    const hsl = text.match(
      /^hsl\(\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s+([+-]?(?:\d+(?:\.\d*)?|\.\d+))%\s+([+-]?(?:\d+(?:\.\d*)?|\.\d+))%\s*\)$/i
    );
    if (!hsl) return null;
    const [degrees, saturationPercent, lightnessPercent] = hsl.slice(1).map(Number);
    if (![degrees, saturationPercent, lightnessPercent].every(Number.isFinite)) return null;

    const hue = ((degrees % 360) + 360) % 360 / 60;
    const saturation = clamp(saturationPercent / 100, 0, 1);
    const lightness = clamp(lightnessPercent / 100, 0, 1);
    const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
    const secondary = chroma * (1 - Math.abs(hue % 2 - 1));
    const [red, green, blue] = [
      [chroma, secondary, 0], [secondary, chroma, 0],
      [0, chroma, secondary], [0, secondary, chroma],
      [secondary, 0, chroma], [chroma, 0, secondary]
    ][Math.floor(hue)];
    const lightnessOffset = lightness - chroma / 2;
    return [red + lightnessOffset, green + lightnessOffset, blue + lightnessOffset, 1];
  }

  function writeColorComponents(value, alpha, target, offset) {
    const text = String(value || "#9da8b4").trim();
    let components = wireColorComponentsCache.get(text);
    if (!components) {
      components = parseWireColor(text) || fallbackWireColorComponents;
      if (wireColorComponentsCache.size >= WIRE_COLOR_CACHE_LIMIT) {
        wireColorComponentsCache.delete(wireColorComponentsCache.keys().next().value);
      }
      wireColorComponentsCache.set(text, components);
    }

    target[offset] = components[0];
    target[offset + 1] = components[1];
    target[offset + 2] = components[2];
    target[offset + 3] = alpha * components[3];
  }

  function cubicPoint(curve, t) {
    const inverse = 1 - t;
    const inverse2 = inverse * inverse;
    const t2 = t * t;
    return {
      x:
        inverse2 * inverse * curve.p0.x +
        3 * inverse2 * t * curve.p1.x +
        3 * inverse * t2 * curve.p2.x +
        t2 * t * curve.p3.x,
      y:
        inverse2 * inverse * curve.p0.y +
        3 * inverse2 * t * curve.p1.y +
        3 * inverse * t2 * curve.p2.y +
        t2 * t * curve.p3.y
    };
  }

  function cubicCoordinate(
    p0,
    p1,
    p2,
    p3,
    t
  ) {
    const inverse = 1 - t;
    const inverse2 = inverse * inverse;
    const t2 = t * t;
    return (
      inverse2 * inverse * p0 +
      3 * inverse2 * t * p1 +
      3 * inverse * t2 * p2 +
      t2 * t * p3
    );
  }

  function approximateCubicLength(
    curve,
    steps
  ) {
    let length = 0;
    let previousX = curve.p0.x;
    let previousY = curve.p0.y;
    for (let index = 1; index <= steps; index += 1) {
      const t = index / steps;
      const x = cubicCoordinate(
        curve.p0.x,
        curve.p1.x,
        curve.p2.x,
        curve.p3.x,
        t
      );
      const y = cubicCoordinate(
        curve.p0.y,
        curve.p1.y,
        curve.p2.y,
        curve.p3.y,
        t
      );
      length += Math.hypot(
        x - previousX,
        y - previousY
      );
      previousX = x;
      previousY = y;
    }
    return length;
  }

  function curveFromSegment(segment) {
    if (segment?.curve?.p0) {
      return segment.curve;
    }

    const from = segment?.from || { x: 0, y: 0, side: "right" };
    const to = segment?.to || { x: 0, y: 0, side: "left" };
    const horizontal = Math.abs(to.x - from.x);
    const vertical = Math.abs(to.y - from.y);
    const control = clamp(
      Math.max(horizontal * 0.48, vertical * 0.24),
      36,
      260
    );
    const fromDirection = from.side === "left" ? -1 : 1;
    const toDirection = to.side === "right" ? 1 : -1;

    return {
      p0: { x: from.x, y: from.y },
      p1: {
        x: from.x + control * fromDirection,
        y: from.y
      },
      p2: {
        x: to.x + control * toDirection,
        y: to.y
      },
      p3: { x: to.x, y: to.y }
    };
  }

  function curveBounds(curve) {
    return {
      left: Math.min(
        curve.p0.x,
        curve.p1.x,
        curve.p2.x,
        curve.p3.x
      ),
      top: Math.min(
        curve.p0.y,
        curve.p1.y,
        curve.p2.y,
        curve.p3.y
      ),
      right: Math.max(
        curve.p0.x,
        curve.p1.x,
        curve.p2.x,
        curve.p3.x
      ),
      bottom: Math.max(
        curve.p0.y,
        curve.p1.y,
        curve.p2.y,
        curve.p3.y
      )
    };
  }

  function sameCurve(a, b) {
    return Boolean(
      a &&
      b &&
      a.p0.x === b.p0.x &&
      a.p0.y === b.p0.y &&
      a.p1.x === b.p1.x &&
      a.p1.y === b.p1.y &&
      a.p2.x === b.p2.x &&
      a.p2.y === b.p2.y &&
      a.p3.x === b.p3.x &&
      a.p3.y === b.p3.y
    );
  }

  function squaredDistanceToSegment(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;

    if (lengthSquared <= 1e-9) {
      const px = point.x - a.x;
      const py = point.y - a.y;
      return {
        distanceSquared: px * px + py * py,
        t: 0,
        point: { x: a.x, y: a.y }
      };
    }

    const t = clamp(
      (
        (point.x - a.x) * dx +
        (point.y - a.y) * dy
      ) / lengthSquared,
      0,
      1
    );
    const x = a.x + dx * t;
    const y = a.y + dy * t;
    const px = point.x - x;
    const py = point.y - y;
    return {
      distanceSquared: px * px + py * py,
      t,
      point: { x, y }
    };
  }

  function nearestPointOnCurve(curve, target) {
    const coarseSteps = 32;
    let bestT = 0;
    let bestDistanceSquared = Infinity;
    let previous = cubicPoint(curve, 0);

    for (let index = 1; index <= coarseSteps; index += 1) {
      const endT = index / coarseSteps;
      const current = cubicPoint(curve, endT);
      const candidate = squaredDistanceToSegment(
        target,
        previous,
        current
      );
      if (candidate.distanceSquared < bestDistanceSquared) {
        bestDistanceSquared = candidate.distanceSquared;
        bestT = (index - 1 + candidate.t) / coarseSteps;
      }
      previous = current;
    }

    let radius = 1 / coarseSteps;
    for (let pass = 0; pass < 7; pass += 1) {
      const candidates = [
        clamp(bestT - radius, 0, 1),
        bestT,
        clamp(bestT + radius, 0, 1)
      ];
      for (const t of candidates) {
        const point = cubicPoint(curve, t);
        const dx = point.x - target.x;
        const dy = point.y - target.y;
        const distanceSquared = dx * dx + dy * dy;
        if (distanceSquared < bestDistanceSquared) {
          bestDistanceSquared = distanceSquared;
          bestT = t;
        }
      }
      radius *= 0.5;
    }

    return {
      ...cubicPoint(curve, bestT),
      t: bestT,
      distanceSquared: bestDistanceSquared
    };
  }

  function shader(gl, type, source) {
    const value = gl.createShader(type);
    gl.shaderSource(value, source);
    gl.compileShader(value);
    if (!gl.getShaderParameter(value, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(value) || "Unknown shader error";
      gl.deleteShader(value);
      throw new Error(message);
    }
    return value;
  }

  function program(gl, vertexSource, fragmentSource) {
    const value = gl.createProgram();
    const vertex = shader(gl, gl.VERTEX_SHADER, vertexSource);
    const fragment = shader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    gl.attachShader(value, vertex);
    gl.attachShader(value, fragment);
    gl.linkProgram(value);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(value, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(value) || "Unknown program error";
      gl.deleteProgram(value);
      throw new Error(message);
    }
    return value;
  }

  function cellRange(bounds, cellSize, padding = 0) {
    return {
      minimumX: Math.floor((bounds.left - padding) / cellSize),
      maximumX: Math.floor((bounds.right + padding) / cellSize),
      minimumY: Math.floor((bounds.top - padding) / cellSize),
      maximumY: Math.floor((bounds.bottom + padding) / cellSize)
    };
  }

  function spatialKey(x, y) {
    return y * SPATIAL_KEY_STRIDE + x;
  }

  function addToSpatialIndex(
    index,
    bounds,
    cellSize,
    value,
    padding = 0,
    collectKeys = true
  ) {
    const range = cellRange(bounds, cellSize, padding);
    const keys = collectKeys ? [] : null;
    for (let y = range.minimumY; y <= range.maximumY; y += 1) {
      for (let x = range.minimumX; x <= range.maximumX; x += 1) {
        const key = spatialKey(x, y);
        const values = index.get(key) || [];
        values.push(value);
        index.set(key, values);
        if (keys) {
          keys.push(key);
        }
      }
    }
    return keys;
  }

  function removeBoundsFromSpatialIndex(
    index,
    bounds,
    cellSize,
    value,
    padding = 0
  ) {
    const range = cellRange(bounds, cellSize, padding);
    for (let y = range.minimumY; y <= range.maximumY; y += 1) {
      for (let x = range.minimumX; x <= range.maximumX; x += 1) {
        const key = spatialKey(x, y);
        const values = index.get(key);
        if (!values) continue;
        const position = values.indexOf(value);
        if (position >= 0) {
          values.splice(position, 1);
        }
        if (values.length === 0) {
          index.delete(key);
        }
      }
    }
  }

  function removeFromSpatialIndex(index, keys, value) {
    if (!Array.isArray(keys)) {
      return;
    }
    for (const key of keys) {
      const values = index.get(key);
      if (!values) {
        continue;
      }
      const position = values.indexOf(value);
      if (position >= 0) {
        values.splice(position, 1);
      }
      if (values.length === 0) {
        index.delete(key);
      }
    }
  }

  function intersectsBounds(record, bounds) {
    return !(
      record.right < bounds.left ||
      record.left > bounds.right ||
      record.bottom < bounds.top ||
      record.top > bounds.bottom
    );
  }

  function containsBounds(outer, inner) {
    return Boolean(
      outer &&
      inner &&
      outer.left <= inner.left &&
      outer.top <= inner.top &&
      outer.right >= inner.right &&
      outer.bottom >= inner.bottom
    );
  }

  function spatialQueryCellCount(bounds, cellSize) {
    const range = cellRange(bounds, cellSize);
    const columns = Math.max(
      0,
      range.maximumX - range.minimumX + 1
    );
    const rows = Math.max(
      0,
      range.maximumY - range.minimumY + 1
    );
    return columns * rows;
  }

  function sameRecordOrder(previous, records) {
    if (previous.length !== records.length) {
      return false;
    }
    for (let index = 0; index < records.length; index += 1) {
      if (previous[index] !== records[index]) {
        return false;
      }
    }
    return true;
  }

  function spatialRecordsInBounds(
    index,
    records,
    bounds,
    cellSize,
    accept = () => true,
    overflowRecords = []
  ) {
    const range = cellRange(bounds, cellSize);
    const columns =
      range.maximumX - range.minimumX + 1;
    const rows =
      range.maximumY - range.minimumY + 1;
    const result = [];

    if (
      columns <= 0 ||
      rows <= 0
    ) {
      return result;
    }

    if (
      columns * rows >
        MAX_CULL_QUERY_CELLS
    ) {
      for (const record of records) {
        if (
          accept(record) &&
          intersectsBounds(
            record.bounds || record,
            bounds
          )
        ) {
          result.push(record);
        }
      }
      return result;
    }

    const candidates = new Set();
    for (
      let y = range.minimumY;
      y <= range.maximumY;
      y += 1
    ) {
      for (
        let x = range.minimumX;
        x <= range.maximumX;
        x += 1
      ) {
        for (const record of
          index.get(spatialKey(x, y)) || []) {
          candidates.add(record);
        }
      }
    }

    for (const record of candidates) {
      if (
        accept(record) &&
        intersectsBounds(
          record.bounds || record,
          bounds
        )
      ) {
        result.push(record);
      }
    }
    for (const record of overflowRecords) {
      if (
        !candidates.has(record) &&
        accept(record) &&
        intersectsBounds(
          record.bounds || record,
          bounds
        )
      ) {
        result.push(record);
      }
    }
    result.sort((a, b) => a.order - b.order);
    return result;
  }

  class GraphHybridRenderer {
    constructor(options = {}) {
      this.viewport = null;
      this.onAvailabilityChange = null;
      this.onRecoveryComplete = null;
      this.onCameraCommitted = null;
      this.backendKind = String(
        options.backendKind || "webgl2-glsl"
      );
      this.lifecycleState =
        options.confirmedFallback === true
          ? "confirmed-fallback"
          : "initializing";
      this.lifecycleGeneration = 0;
      this.canRecoverContext =
        this.backendKind === "webgl2-glsl";
      this.lastSubmissionError = "";
      this.canvas = document.createElement("canvas");
      this.canvas.className = "rml-graph-gpu-canvas";
      this.canvas.setAttribute("aria-hidden", "true");
      this.canvas.dataset.rmlRendererLifecycle =
        this.lifecycleState;
      this.canvas.dataset.rmlRendererBackend =
        this.backendKind;
      this.canvas.tabIndex = -1;
      this.labelCanvas = null;
      this.labelContext = null;
      this.scene = {
        segments: [],
        nodes: []
      };
      this.camera = {
        x: 0,
        y: 0,
        scale: 1
      };
      this.sourceCamera = { ...this.camera };
      this.cssWidth = 1;
      this.cssHeight = 1;
      this.nativePixelRatio = 1;
      this.pixelRatio = 1;
      this.rasterScale = 1;
      this.presentationDetailTier = "full";
      this.presentationQualityKey = "";
      this.available = false;
      this.contextLost = false;
      this.disposed = false;
      this.pendingSubmissionWaiters =
        new Set();
      this.frame = 0;
      this.resizeObserver = null;
      this.resizeListenersInstalled = false;
      this.gridProgram = null;
      this.wireProgram = null;
      this.nodeProgram = null;
      this.uniforms = null;
      this.wireVertexArray = null;
      this.wireVertexBuffer = null;
      this.previewVertexArray = null;
      this.previewVertexBuffer = null;
      this.nodeVertexArray = null;
      this.nodeInstanceBuffer = null;
      this.wireRecords = [];
      this.wireCullSpatialIndex = new Map();
      this.wireCullOverflowRecords = [];
      this.wireRecordIndexByKey = new Map();
      this.wireConnectionSegmentCounts = new Map();
      this.wireHiddenConnectionIds = new Set();
      this.wireInstanceData = new Float32Array(0);
      this.wireInstanceCapacity = 0;
      this.visibleWireInstanceData = new Float32Array(0);
      this.visibleWireInstanceCapacity = 0;
      this.visibleWireRecords = [];
      this.visibleWireCullBounds = null;
      this.visibleWireCullScale = 0;
      this.maximumWireCurveLength = 0;
      this.wireDataRevision = 0;
      this.visibleWireDataRevision = -1;
      this.visibleWireSelectionDirty = true;
      this.wireBufferBytes = 0;
      this.wireScratchData = new Float32Array(
        FLOATS_PER_WIRE_INSTANCE
      );
      this.previewInstanceData = new Float32Array(
        FLOATS_PER_WIRE_INSTANCE
      );
      this.previewSegment = null;
      this.previewInstanceCount = 0;
      this.nodeRecords = [];
      this.nodeRecordIndexById = new Map();
      this.nodeSpatialIndex = new Map();
      this.nodeExcludedIds = new Set();
      this.wireCullSpatialIndexDirty = true;
      this.nodeSpatialIndexDirty = true;
      this.wireVertexCount = 0;
      this.wireInstanceCount = 0;
      this.nodeInstanceData = new Float32Array(0);
      this.nodeInstanceCapacity = 0;
      this.visibleNodeInstanceData = new Float32Array(0);
      this.visibleNodeInstanceCapacity = 0;
      this.visibleNodeRecords = [];
      this.nodeDataRevision = 0;
      this.visibleNodeDataRevision = -1;
      this.visibleNodeSelectionDirty = true;
      this.nodeBufferBytes = 0;
      this.nodeInstanceCount = 0;
      this.nodeVertexCount = 0;
      this.stats = {
        renderer: "svg-fallback",
        segments: 0,
        nodes: 0,
        wireVertices: 0,
        wireInstances: 0,
        visibleSegments: 0,
        culledSegments: 0,
        nodeVertices: 0,
        nodeInstances: 0,
        visibleNodes: 0,
        culledNodes: 0,
        drawCalls: 0,
        curveSteps: GPU_CURVE_STEPS,
        lastDrawMilliseconds: 0,
        averageDrawMilliseconds: 0,
        maximumDrawMilliseconds: 0,
        wireIndexMilliseconds: 0,
        wireCullIndexMilliseconds: 0,
        nodeIndexMilliseconds: 0,
        lastWirePickMilliseconds: 0,
        lastWirePickCandidates: 0,
        hiddenConnections: 0,
        reusedWireGeometries: 0,
        endpointPatchCalls: 0,
        endpointPatchConnections: 0,
        endpointPatchSourceRecords: 0,
        visibleWireUploadPasses: 0,
        visibleWireUploadBytes: 0,
        visibleWireSelectionPasses: 0,
        visibleWireSelectionReusedFrames: 0,
        previewInstances: 0,
        lastNodePickMilliseconds: 0
      };
      this.drawSamples = 0;

      this.handleContextLost = event => {
        event.preventDefault();
        if (this.disposed) return;
        this.contextLost = true;
        this.cancelPendingSubmissionWaits();
        this.setLifecycleState("recovering");
        this.setAvailability(false);
      };
      this.handleContextRestored = () => {
        if (this.disposed) return;
        this.contextLost = false;
        this._rmlContextRestoring = true;
        if (!this.initialize()) {
          this._rmlContextRestoring = false;
          this.onRecoveryComplete?.(false);
          return;
        }
        this.setScene(this.scene, true);
        this.setPreview(
          this.previewSegment
        );
        void Promise.resolve(
          this.whenSceneReady?.()
        ).then(ready => {
          this._rmlContextRestoring = false;
          if (
            this.disposed ||
            this.contextLost ||
            this.available !== true
          ) {
            return;
          }
          this.onRecoveryComplete?.(
            ready !== false
          );
        }).catch(error => {
          this._rmlContextRestoring = false;
          this.reportSubmissionFailure(error);
          this.onRecoveryComplete?.(false);
        });
      };
      this.handleViewportResize = () => {
        if (
          this.disposed ||
          !this.viewport
        ) {
          return;
        }
        this.refreshViewportSurface();
      };
      this.handleViewportActivation = () => {
        if (document.hidden === true) {
          return;
        }
        this.refreshViewportSurface();
      };
      if (!options.deferGraphics) {
        this.canvas.addEventListener(
          "webglcontextlost",
          this.handleContextLost
        );
        this.canvas.addEventListener(
          "webglcontextrestored",
          this.handleContextRestored
        );
        this.initialize();
      }
      this.attach(options);
    }

    cancelPendingSubmissionWaits() {
      for (const cancel of [
        ...this.pendingSubmissionWaiters
      ]) {
        try {
          cancel();
        } catch {
        }
      }
      this.pendingSubmissionWaiters.clear();
    }

    waitForSubmissionSettlement(work) {
      if (this.disposed || this.contextLost) {
        return Promise.resolve(false);
      }
      return new Promise((resolve, reject) => {
        let settled = false;
        const finish = (callback, value) => {
          if (settled) return;
          settled = true;
          this.pendingSubmissionWaiters.delete(
            cancel
          );
          callback(value);
        };
        const cancel = () =>
          finish(resolve, false);
        this.pendingSubmissionWaiters.add(cancel);
        let pending;
        try {
          pending =
            typeof work === "function"
              ? work()
              : work;
        } catch (error) {
          finish(reject, error);
          return;
        }
        Promise.resolve(pending).then(
          value => finish(resolve, value),
          error => finish(reject, error)
        );
      });
    }

    setLifecycleState(value) {
      const next = String(value || "initializing");
      if (this.lifecycleState !== next) {
        this.lifecycleGeneration += 1;
      }
      this.lifecycleState = next;
      this.canvas.dataset.rmlRendererLifecycle = next;
      if (this.stats) {
        this.stats.lifecycleState = next;
        this.stats.backendKind = this.backendKind;
      }
    }

    confirmFallback() {
      this.setLifecycleState("confirmed-fallback");
      this.available = false;
      this.canvas.classList.remove("available");
      this.releaseLabelCanvas();
      this.stats.renderer = "svg-fallback";
      activeRendererBackend = "svg-fallback";
      this.onAvailabilityChange?.(false);
      return false;
    }

    fallbackCanvasAvailable() {
      return false;
    }

    releaseLabelCanvas() {
      if (!this.labelCanvas) return;
      this.labelCanvas.remove();
      this.labelCanvas.width = 1;
      this.labelCanvas.height = 1;
      this.labelCanvas = null;
      this.labelContext = null;
    }

    ensureLabelCanvas() {
      if (!this.labelCanvas) {
        const canvas = document.createElement("canvas");
        canvas.className = "rml-graph-label-canvas";
        canvas.setAttribute("aria-hidden", "true");
        canvas.tabIndex = -1;
        this.labelCanvas = canvas;
        this.labelContext = canvas.getContext("2d", {
          alpha: true
        });
      }
      if (
        this.canvas.parentNode &&
        this.labelCanvas.parentNode !==
          this.canvas.parentNode
      ) {
        this.canvas.insertAdjacentElement(
          "afterend",
          this.labelCanvas
        );
      }
      return this.labelContext;
    }

    drawLabelOverlay() {
      if (
        this.disposed ||
        !this.viewport ||
        this.backendKind === "canvas2d"
      ) {
        this.releaseLabelCanvas();
        return;
      }
      const records =
        this.visibleNodeRecordsForCamera();
      if (records.length === 0) {
        this.releaseLabelCanvas();
        return;
      }
      const context = this.ensureLabelCanvas();
      const canvas = this.labelCanvas;
      if (!context || !canvas) return;
      const labelRasterScale =
        this.presentationDetailTier === "full"
          ? Math.min(1, this.rasterScale)
          : Math.min(0.75, this.rasterScale);
      const ratio = Math.max(
        0.5,
        this.nativePixelRatio * labelRasterScale
      );
      const width = Math.max(
        1,
        Math.round(this.cssWidth * ratio)
      );
      const height = Math.max(
        1,
        Math.round(this.cssHeight * ratio)
      );
      if (
        canvas.width !== width ||
        canvas.height !== height
      ) {
        canvas.width = width;
        canvas.height = height;
      }
      context.setTransform(
        ratio,
        0,
        0,
        ratio,
        0,
        0
      );
      context.clearRect(
        0,
        0,
        this.cssWidth,
        this.cssHeight
      );
      const scale = this.camera.scale;
      const titlePixels = clamp(
        14 * scale,
        5,
        14
      );
      const subtitlePixels = clamp(
        10 * scale,
        4,
        10
      );
      if (titlePixels < 5) return;
      context.textBaseline = "top";
      context.fillStyle =
        "rgba(239, 247, 255, 0.94)";
      context.font =
        `600 ${titlePixels}px Inter, Segoe UI, sans-serif`;
      for (const record of records) {
        const screenLeft =
          record.left * scale + this.camera.x;
        const screenTop =
          record.top * scale + this.camera.y;
        const screenWidth =
          (record.right - record.left) * scale;
        if (
          screenWidth < 12 ||
          screenLeft > this.cssWidth ||
          screenTop > this.cssHeight
        ) continue;
        const padding = Math.max(3, 12 * scale);
        const maximumWidth = Math.max(
          1,
          screenWidth - padding * 2
        );
        context.fillText(
          record.title || "",
          screenLeft + padding,
          screenTop + Math.max(3, 8 * scale),
          maximumWidth
        );
        if (
          record.subtitle &&
          subtitlePixels >= 5 &&
          45 * scale >= titlePixels +
            subtitlePixels + 8
        ) {
          context.fillStyle =
            "rgba(173, 190, 207, 0.86)";
          context.font =
            `500 ${subtitlePixels}px Inter, Segoe UI, sans-serif`;
          context.fillText(
            record.subtitle,
            screenLeft + padding,
            screenTop + Math.max(
              titlePixels + 5,
              25 * scale
            ),
            maximumWidth
          );
          context.fillStyle =
            "rgba(239, 247, 255, 0.94)";
          context.font =
            `600 ${titlePixels}px Inter, Segoe UI, sans-serif`;
        }
      }
    }

    setCameraCompositeContentReady() {
      return false;
    }

    reportSubmissionFailure(error) {
      if (this.disposed) return false;
      this.lastSubmissionError = String(
        error?.message || error || "GPU submission failed"
      );
      markRendererBackendSubmissionFailure(
        this.backendKind
      );
      this.canRecoverContext = false;
      this.contextLost = true;
      this.cancelPendingSubmissionWaits();
      this.setLifecycleState("recovering");
      this.setAvailability(false);
      return false;
    }

    handleGpuOperationException(
      error,
      operation = "GPU operation"
    ) {
      if (
        error?.name === "AbortError" ||
        this.disposed ||
        this.lifecycleState === "recovering"
      ) {
        return false;
      }
      const failure = error instanceof Error
        ? error
        : new Error(
            `${operation} failed: ${String(error)}`
          );
      if (!failure.message) {
        failure.message = `${operation} failed.`;
      }
      return this.reportSubmissionFailure(
        failure
      );
    }

    setAvailability(value) {
      const next = value === true;
      if (next) {
        this.setLifecycleState("active");
      } else {
        this.releaseLabelCanvas();
      }
      if (this.available === next) {
        return;
      }
      this.available = next;
      this.canvas.classList.toggle("available", next);
      this.stats.renderer = next ? "webgl2" : "svg-fallback";
      activeRendererBackend = next
        ? this.backendKind
        : "svg-fallback";
      this.onAvailabilityChange?.(next);
    }

    initialize() {
      if (this.contextLost || this.disposed) {
        return false;
      }

      let gl;
      try {
        gl = this.canvas.getContext("webgl2", {
          alpha: true,
          antialias: true,
          depth: false,
          stencil: false,
          premultipliedAlpha: true,
          preserveDrawingBuffer: false
        });
      } catch {
        gl = null;
      }

      if (!gl) {
        this.gl = null;
        return this.confirmFallback();
      }

      try {
        this.gl = gl;
        this.deleteGpuResources();
        this.createPrograms();
        this.createBuffers();
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        gl.enable(gl.BLEND);
        gl.blendFunc(
          gl.SRC_ALPHA,
          gl.ONE_MINUS_SRC_ALPHA
        );
        this.setAvailability(true);
        return true;
      } catch (error) {
        console.error("RML graph WebGL initialization failed.", error);
        this.deleteGpuResources();
        this.gl = null;
        return this.confirmFallback();
      }
    }

    attach(options = {}) {
      if (this.disposed) {
        return false;
      }

      this.resizeObserver?.disconnect();
      this.resizeObserver = null;
      this.removeViewportResizeListeners();
      this.viewport = options.viewport || null;
      this.onAvailabilityChange =
        typeof options.onAvailabilityChange === "function"
          ? options.onAvailabilityChange
          : null;
      this.onCameraCommitted =
        typeof options.onCameraCommitted === "function"
          ? options.onCameraCommitted
          : null;
      this.onRecoveryComplete =
        typeof options.onRecoveryComplete === "function"
          ? options.onRecoveryComplete
          : null;

      if (
        typeof ResizeObserver === "function" &&
        this.viewport
      ) {
        this.resizeObserver =
          new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(this.viewport);
      }
      this.installViewportResizeListeners();

      this.onAvailabilityChange?.(
        this.available
      );
      if (options.skipResize !== true) {
        this.resize();
      }
      this.scheduleDraw();
      return true;
    }

    suspend() {
      if (this.disposed) {
        return false;
      }
      if (this.frame) {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
      }
      this.resizeObserver?.disconnect();
      this.resizeObserver = null;
      this.removeViewportResizeListeners();
      this.viewport = null;
      this.onAvailabilityChange = null;
      this.onRecoveryComplete = null;
      this.onCameraCommitted = null;
      return true;
    }

    detach() {
      if (!this.suspend()) {
        return false;
      }
      this.clearScene();
      this.canvas.remove();
      this.releaseLabelCanvas();

      this.canvas.width = 1;
      this.canvas.height = 1;
      this.canvas.dataset.rmlCssWidth = "1";
      this.canvas.dataset.rmlCssHeight = "1";
      this.cssWidth = 1;
      this.cssHeight = 1;
      return true;
    }

    clearScene() {
      this.scene = {
        segments: [],
        nodes: []
      };
      this.previewSegment = null;
      this.previewInstanceCount = 0;
      this.wireRecords = [];
      this.nodeRecords = [];
      this.wireCullSpatialIndex.clear();
      this.wireCullOverflowRecords = [];
      this.nodeSpatialIndex.clear();
      this.wireRecordIndexByKey.clear();
      this.wireConnectionSegmentCounts.clear();
      this.wireHiddenConnectionIds.clear();
      this.nodeRecordIndexById.clear();
      this.wireInstanceData = new Float32Array(0);
      this.wireInstanceCapacity = 0;
      this.visibleWireInstanceData = new Float32Array(0);
      this.visibleWireInstanceCapacity = 0;
      this.visibleWireRecords = [];
      this.visibleWireCullBounds = null;
      this.visibleWireCullScale = 0;
      this.maximumWireCurveLength = 0;
      this.wireDataRevision += 1;
      this.visibleWireDataRevision = -1;
      this.visibleWireSelectionDirty = true;
      this.wireBufferBytes = 0;
      this.wireCullSpatialIndexDirty = false;
      this.nodeSpatialIndexDirty = false;
      this.wireVertexCount = 0;
      this.wireInstanceCount = 0;
      this.nodeInstanceData = new Float32Array(0);
      this.nodeInstanceCapacity = 0;
      this.visibleNodeInstanceData = new Float32Array(0);
      this.visibleNodeInstanceCapacity = 0;
      this.visibleNodeRecords = [];
      this.nodeExcludedIds.clear();
      this.nodeDataRevision += 1;
      this.visibleNodeDataRevision = -1;
      this.visibleNodeSelectionDirty = true;
      this.nodeBufferBytes = 0;
      this.nodeInstanceCount = 0;
      this.nodeVertexCount = 0;
      this.stats.segments = 0;
      this.stats.nodes = 0;
      this.stats.wireVertices = 0;
      this.stats.wireInstances = 0;
      this.stats.visibleSegments = 0;
      this.stats.culledSegments = 0;
      this.stats.nodeVertices = 0;
      this.stats.nodeInstances = 0;
      this.stats.visibleNodes = 0;
      this.stats.culledNodes = 0;
      this.stats.hiddenConnections = 0;
      this.stats.previewInstances = 0;

      const gl = this.gl;
      if (
        gl &&
        this.available &&
        !this.contextLost
      ) {
        gl.bindBuffer(
          gl.ARRAY_BUFFER,
          this.wireVertexBuffer
        );
        gl.bufferData(
          gl.ARRAY_BUFFER,
          0,
          gl.DYNAMIC_DRAW
        );
        gl.bindBuffer(
          gl.ARRAY_BUFFER,
          this.nodeInstanceBuffer
        );
        gl.bufferData(
          gl.ARRAY_BUFFER,
          0,
          gl.DYNAMIC_DRAW
        );
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
      }
    }

    deleteGpuResources() {
      const gl = this.gl;
      if (gl) {
        gl.bindVertexArray?.(null);
        gl.bindBuffer?.(gl.ARRAY_BUFFER, null);
        gl.bindBuffer?.(
          gl.ELEMENT_ARRAY_BUFFER,
          null
        );
        gl.useProgram?.(null);

        for (const buffer of [
          this.wireVertexBuffer,
          this.previewVertexBuffer,
          this.nodeInstanceBuffer
        ]) {
          if (buffer) gl.deleteBuffer?.(buffer);
        }
        for (const vertexArray of [
          this.wireVertexArray,
          this.previewVertexArray,
          this.nodeVertexArray
        ]) {
          if (vertexArray) {
            gl.deleteVertexArray?.(vertexArray);
          }
        }
        for (const shaderProgram of [
          this.gridProgram,
          this.wireProgram,
          this.nodeProgram
        ]) {
          if (shaderProgram) {
            gl.deleteProgram?.(shaderProgram);
          }
        }
      }

      this.gridProgram = null;
      this.wireProgram = null;
      this.nodeProgram = null;
      this.uniforms = null;
      this.wireVertexArray = null;
      this.wireVertexBuffer = null;
      this.previewVertexArray = null;
      this.previewVertexBuffer = null;
      this.nodeVertexArray = null;
      this.nodeInstanceBuffer = null;
    }

    createPrograms() {
      const gl = this.gl;
      this.gridProgram = program(
        gl,
        `#version 300 es
        precision highp float;
        out vec2 vPosition;
        void main() {
          vec2 position = vec2(
            gl_VertexID == 1 ? 3.0 : -1.0,
            gl_VertexID == 2 ? 3.0 : -1.0
          );
          vPosition = position;
          gl_Position = vec4(position, 0.0, 1.0);
        }`,
        `#version 300 es
        precision highp float;
        uniform vec2 uResolution;
        uniform float uPixelRatio;
        out vec4 outputColor;
        float lineMask(float coordinate, float spacing) {
          float pixel = coordinate / uPixelRatio;
          float phase = mod(pixel, spacing);
          float distanceToLine = min(
            phase,
            spacing - phase
          );
          return 1.0 - smoothstep(0.45, 1.15, distanceToLine);
        }
        void main() {
          float minor = max(
            lineMask(gl_FragCoord.x, 18.0),
            lineMask(gl_FragCoord.y, 18.0)
          );
          float major = max(
            lineMask(gl_FragCoord.x, 90.0),
            lineMask(gl_FragCoord.y, 90.0)
          );
          vec3 base = vec3(0.0314, 0.0392, 0.0627);
          vec3 minorColor = vec3(1.0);
          vec3 majorColor = vec3(0.337, 0.651, 0.871);
          vec3 color = mix(base, minorColor, minor * 0.025);
          color = mix(color, majorColor, major * 0.025);
          outputColor = vec4(color, 1.0);
        }`
      );

      this.wireProgram = program(
        gl,
        `#version 300 es
        precision highp float;
        layout(location = 0) in vec2 aP0;
        layout(location = 1) in vec2 aP1;
        layout(location = 2) in vec2 aP2;
        layout(location = 3) in vec2 aP3;
        layout(location = 4) in vec4 aColor;
        layout(location = 5) in float aStyle;
        layout(location = 6) in float aDash;
        layout(location = 7) in float aLength;
        uniform vec2 uResolution;
        uniform vec2 uPan;
        uniform float uScale;
        uniform float uCurveSteps;
        flat out vec4 vColor;
        out float vEdgePixels;
        flat out float vCoreHalfPixels;
        out float vDistance;
        flat out float vDash;
        flat out float vStyle;
        vec2 cubicPoint(float t) {
          float inverse = 1.0 - t;
          float inverse2 = inverse * inverse;
          float t2 = t * t;
          return
            inverse2 * inverse * aP0 +
            3.0 * inverse2 * t * aP1 +
            3.0 * inverse * t2 * aP2 +
            t2 * t * aP3;
        }
        vec2 cubicDerivative(float t) {
          float inverse = 1.0 - t;
          return
            3.0 * inverse * inverse * (aP1 - aP0) +
            6.0 * inverse * t * (aP2 - aP1) +
            3.0 * t * t * (aP3 - aP2);
        }
        void main() {
          int pointIndex = gl_VertexID / 2;
          float side = (gl_VertexID & 1) == 0
            ? -1.0
            : 1.0;
          float activeSteps = max(1.0, uCurveSteps);
          float t = clamp(
            float(pointIndex) / activeSteps,
            0.0,
            1.0
          );
          vec2 position = cubicPoint(t);
          float derivativeStep =
            0.5 / activeSteps;
          vec2 incomingDerivative =
            cubicDerivative(
              max(0.0, t - derivativeStep)
            );
          vec2 outgoingDerivative =
            cubicDerivative(
              min(1.0, t + derivativeStep)
            );
          float incomingLength =
            length(incomingDerivative);
          float outgoingLength =
            length(outgoingDerivative);
          vec2 fallbackDirection = aP3 - aP0;
          float fallbackLength = length(fallbackDirection);
          if (fallbackLength <= 0.000001) {
            fallbackDirection = vec2(1.0, 0.0);
            fallbackLength = 1.0;
          }
          vec2 incomingDirection =
            incomingLength > 0.000001
              ? incomingDerivative / incomingLength
              : vec2(0.0);
          vec2 outgoingDirection =
            outgoingLength > 0.000001
              ? outgoingDerivative / outgoingLength
              : vec2(0.0);
          if (pointIndex == 0) {
            incomingDirection = outgoingDirection;
          }
          if (pointIndex == int(activeSteps)) {
            outgoingDirection = incomingDirection;
          }
          vec2 joinedDirection =
            incomingDirection + outgoingDirection;
          float joinedLength =
            length(joinedDirection);
          vec2 tangent = joinedLength > 0.000001
            ? joinedDirection / joinedLength
            : fallbackDirection / fallbackLength;
          vec2 normal = vec2(-tangent.y, tangent.x);
          float reversalDot = dot(
            incomingDirection,
            outgoingDirection
          );
          float joinWidthFactor = smoothstep(
            -0.985,
            -0.90,
            reversalDot
          );
          float safeScale = max(uScale, 0.0001);
          float antialiasGraph = 1.25 / safeScale;
          float totalHalfWidth = 7.0 + antialiasGraph;
          float extrusionHalfWidth =
            totalHalfWidth * joinWidthFactor;
          vec2 graphPosition =
            position + normal * side * extrusionHalfWidth;
          vec2 screenPosition =
            graphPosition * uScale + uPan;
          vec2 clipPosition = vec2(
            screenPosition.x / uResolution.x * 2.0 - 1.0,
            1.0 - screenPosition.y / uResolution.y * 2.0
          );
          gl_Position = vec4(clipPosition, 0.0, 1.0);
          vColor = aColor;
          vEdgePixels = side * extrusionHalfWidth * uScale;
          vCoreHalfPixels = max(0.05, 2.0 * uScale);
          vDistance = t * aLength * uScale;
          vDash = aDash;
          vStyle = aStyle;
        }`,
        `#version 300 es
        precision highp float;
        flat in vec4 vColor;
        in float vEdgePixels;
        flat in float vCoreHalfPixels;
        in float vDistance;
        flat in float vDash;
        flat in float vStyle;
        out vec4 outputColor;
        float coverage(
          float edgeDistance,
          float halfWidth
        ) {
          return 1.0 - smoothstep(
            halfWidth,
            halfWidth + 1.25,
            edgeDistance
          );
        }
        vec4 overPremultiplied(
          vec4 under,
          vec3 upperColor,
          float upperAlpha
        ) {
          float inverse = 1.0 - upperAlpha;
          return vec4(
            upperColor * upperAlpha + under.rgb * inverse,
            upperAlpha + under.a * inverse
          );
        }
        void main() {
          bool selected = mod(vStyle, 2.0) >= 1.0;
          bool valid = mod(floor(vStyle / 2.0), 2.0) >= 1.0;
          bool invalid = floor(vStyle / 4.0) >= 1.0;
          float scaleEstimate = max(
            0.0001,
            vCoreHalfPixels / 2.0
          );
          float edgeDistance = abs(vEdgePixels);
          vec4 result = vec4(0.0);
          result = overPremultiplied(
            result,
            vec3(0.0),
            0.10 * coverage(edgeDistance, 7.0 * scaleEstimate)
          );
          result = overPremultiplied(
            result,
            vec3(0.0),
            0.20 * coverage(edgeDistance, 5.0 * scaleEstimate)
          );
          result = overPremultiplied(
            result,
            vec3(0.0),
            0.72 * coverage(edgeDistance, 4.0 * scaleEstimate)
          );
          if (selected || valid) {
            float glowHalf = (selected ? 7.0 : 6.5) * scaleEstimate;
            float glowAlpha = invalid ? 0.06 : 0.22;
            result = overPremultiplied(
              result,
              vColor.rgb,
              glowAlpha * coverage(edgeDistance, glowHalf)
            );
          }
          float dashMask =
            vDash > 0.5 && mod(vDistance, 17.0) > 10.0
              ? 0.0
              : 1.0;
          float coreHalf = (selected || valid ? 3.0 : 2.0) * scaleEstimate;
          result = overPremultiplied(
            result,
            vColor.rgb,
            vColor.a * coverage(edgeDistance, coreHalf) * dashMask
          );
          if (result.a <= 0.001) {
            discard;
          }
          outputColor = vec4(
            result.rgb / result.a,
            result.a
          );
        }`
      );

      this.nodeProgram = program(
        gl,
        `#version 300 es
        precision highp float;
        layout(location = 0) in vec4 aBounds;
        layout(location = 1) in float aConfiguration;
        layout(location = 2) in float aSelected;
        uniform vec2 uResolution;
        uniform vec2 uPan;
        uniform float uScale;
        out vec2 vLocal;
        flat out vec2 vSize;
        flat out float vConfiguration;
        flat out float vSelected;
        void main() {
          vec2 corner = vec2(
            float(gl_VertexID & 1),
            float(gl_VertexID >> 1)
          );
          vec2 local = corner * aBounds.zw;
          vec2 position = aBounds.xy + local;
          vec2 screenPosition = position * uScale + uPan;
          vec2 clipPosition = vec2(
            screenPosition.x / uResolution.x * 2.0 - 1.0,
            1.0 - screenPosition.y / uResolution.y * 2.0
          );
          gl_Position = vec4(clipPosition, 0.0, 1.0);
          vLocal = local;
          vSize = aBounds.zw;
          vConfiguration = aConfiguration;
          vSelected = aSelected;
        }`,
        `#version 300 es
        precision highp float;
        uniform float uScale;
        in vec2 vLocal;
        flat in vec2 vSize;
        flat in float vConfiguration;
        flat in float vSelected;
        out vec4 outputColor;
        float roundedDistance(vec2 point, vec2 size, float radius) {
          vec2 q = abs(point - size * 0.5) -
            (size * 0.5 - vec2(radius));
          return length(max(q, 0.0)) +
            min(max(q.x, q.y), 0.0) - radius;
        }
        void main() {
          float distance = roundedDistance(vLocal, vSize, 10.0);
          float antialiasGraph = 1.15 / max(uScale, 0.0001);
          float coverage = 1.0 - smoothstep(
            0.0,
            antialiasGraph,
            distance
          );
          if (coverage <= 0.001) {
            discard;
          }
          bool header = vLocal.y <= min(45.0, vSize.y);
          vec3 body = vConfiguration > 0.5
            ? vec3(0.0627, 0.1098, 0.1529)
            : vec3(0.0745, 0.0902, 0.1216);
          vec3 headerTop = vec3(0.1333, 0.1686, 0.2118);
          vec3 headerBottom = vec3(0.0902, 0.1137, 0.1451);
          float headerMix = clamp(vLocal.y / 45.0, 0.0, 1.0);
          vec3 color = header
            ? mix(headerTop, headerBottom, headerMix)
            : body;
          float edge = abs(distance);
          float borderWidth = 1.0 / max(uScale, 0.0001);
          vec3 border = vSelected > 0.5
            ? vec3(0.4392, 0.8118, 1.0)
            : vConfiguration > 0.5
              ? vec3(0.3451, 0.7490, 1.0)
              : vec3(0.2039, 0.2549, 0.3098);
          float borderMask = 1.0 - smoothstep(
            borderWidth,
            borderWidth + antialiasGraph,
            edge
          );
          color = mix(color, border, borderMask);
          float dividerDistance = abs(vLocal.y - 45.0);
          float divider = header
            ? 0.0
            : 1.0 - smoothstep(
                borderWidth,
                borderWidth + antialiasGraph,
                dividerDistance
              );
          color = mix(color, vec3(0.1647, 0.2039, 0.2510), divider);
          outputColor = vec4(color, coverage * 0.99);
        }`
      );

      this.uniforms = {
        grid: {
          resolution: gl.getUniformLocation(this.gridProgram, "uResolution"),
          pixelRatio: gl.getUniformLocation(this.gridProgram, "uPixelRatio")
        },
        wire: {
          resolution: gl.getUniformLocation(this.wireProgram, "uResolution"),
          pan: gl.getUniformLocation(this.wireProgram, "uPan"),
          scale: gl.getUniformLocation(this.wireProgram, "uScale"),
          curveSteps: gl.getUniformLocation(
            this.wireProgram,
            "uCurveSteps"
          )
        },
        node: {
          resolution: gl.getUniformLocation(this.nodeProgram, "uResolution"),
          pan: gl.getUniformLocation(this.nodeProgram, "uPan"),
          scale: gl.getUniformLocation(this.nodeProgram, "uScale")
        }
      };
    }

    createBuffers() {
      const gl = this.gl;
      this.wireBufferBytes = 0;
      this.nodeBufferBytes = 0;
      this.wireVertexArray = gl.createVertexArray();
      this.wireVertexBuffer = gl.createBuffer();
      gl.bindVertexArray(this.wireVertexArray);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.wireVertexBuffer);
      const wireStride = FLOATS_PER_WIRE_INSTANCE * 4;
      const wireAttributes = [
        [0, 2, 0],
        [1, 2, 2],
        [2, 2, 4],
        [3, 2, 6],
        [4, 4, 8],
        [5, 1, 12],
        [6, 1, 13],
        [7, 1, 14]
      ];
      for (const [location, size, offset] of wireAttributes) {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(
          location,
          size,
          gl.FLOAT,
          false,
          wireStride,
          offset * 4
        );
        gl.vertexAttribDivisor(
          location,
          1
        );
      }
      this.previewVertexArray = gl.createVertexArray();
      this.previewVertexBuffer = gl.createBuffer();
      gl.bindVertexArray(this.previewVertexArray);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.previewVertexBuffer);
      for (const [location, size, offset] of wireAttributes) {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(
          location,
          size,
          gl.FLOAT,
          false,
          wireStride,
          offset * 4
        );
        gl.vertexAttribDivisor(
          location,
          1
        );
      }
      gl.bufferData(
        gl.ARRAY_BUFFER,
        FLOATS_PER_WIRE_INSTANCE * 4,
        gl.DYNAMIC_DRAW
      );

      this.nodeVertexArray = gl.createVertexArray();
      this.nodeInstanceBuffer = gl.createBuffer();
      gl.bindVertexArray(this.nodeVertexArray);
      gl.bindBuffer(
        gl.ARRAY_BUFFER,
        this.nodeInstanceBuffer
      );
      const nodeStride =
        FLOATS_PER_NODE_INSTANCE * 4;
      const nodeAttributes = [
        [0, 4, 0],
        [1, 1, 4],
        [2, 1, 5]
      ];
      for (const [location, size, offset] of nodeAttributes) {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(
          location,
          size,
          gl.FLOAT,
          false,
          nodeStride,
          offset * 4
        );
        gl.vertexAttribDivisor(
          location,
          1
        );
      }
      gl.bindVertexArray(null);
    }

    installViewportResizeListeners() {
      if (
        this.resizeListenersInstalled ||
        !this.viewport
      ) {
        return;
      }
      this.resizeListenersInstalled = true;
      window.addEventListener?.(
        "resize",
        this.handleViewportResize,
        { passive: true }
      );
      window.addEventListener?.(
        "focus",
        this.handleViewportActivation,
        { passive: true }
      );
      window.addEventListener?.(
        "pageshow",
        this.handleViewportActivation,
        { passive: true }
      );
      window.addEventListener?.(
        "scroll",
        this.handleViewportActivation,
        { passive: true }
      );
      document.addEventListener?.(
        "visibilitychange",
        this.handleViewportActivation,
        { passive: true }
      );
      window.visualViewport?.addEventListener?.(
        "resize",
        this.handleViewportResize,
        { passive: true }
      );
      window.visualViewport?.addEventListener?.(
        "scroll",
        this.handleViewportActivation,
        { passive: true }
      );
    }

    removeViewportResizeListeners() {
      if (!this.resizeListenersInstalled) {
        return;
      }
      this.resizeListenersInstalled = false;
      window.removeEventListener?.(
        "resize",
        this.handleViewportResize
      );
      window.removeEventListener?.(
        "focus",
        this.handleViewportActivation
      );
      window.removeEventListener?.(
        "pageshow",
        this.handleViewportActivation
      );
      window.removeEventListener?.(
        "scroll",
        this.handleViewportActivation
      );
      document.removeEventListener?.(
        "visibilitychange",
        this.handleViewportActivation
      );
      window.visualViewport?.removeEventListener?.(
        "resize",
        this.handleViewportResize
      );
      window.visualViewport?.removeEventListener?.(
        "scroll",
        this.handleViewportActivation
      );
    }

    refreshViewportSurface() {
      if (
        this.disposed ||
        !this.viewport
      ) {
        return false;
      }
      const changed = this.resize();
      this.invalidateGpuCulling?.();
      this.scheduleDraw();
      return changed;
    }

    resize() {
      if (!this.viewport || this.disposed) {
        return false;
      }
      const rectangle = this.viewport.getBoundingClientRect();
      const width = Math.max(1, Math.round(rectangle.width));
      const height = Math.max(1, Math.round(rectangle.height));
      const nativeRatio = Math.max(
        1,
        finite(window.devicePixelRatio, 1)
      );
      const requestedRatio = Math.max(
        0.5,
        nativeRatio * this.rasterScale
      );
      const maximumRasterDimension = Math.max(
        1,
        finite(
          this.gpuDevice
            ?.limits
            ?.maxTextureDimension2D ||
          this.gl?.getParameter?.(
            this.gl.MAX_RENDERBUFFER_SIZE
          ),
          8192
        )
      );
      const ratio = Math.min(
        requestedRatio,
        maximumRasterDimension /
          Math.max(width, height)
      );
      const pixelWidth = Math.max(1, Math.round(width * ratio));
      const pixelHeight = Math.max(1, Math.round(height * ratio));
      const changed =
        this.cssWidth !== width ||
        this.cssHeight !== height ||
        this.pixelRatio !== ratio ||
        this.canvas.width !== pixelWidth ||
        this.canvas.height !== pixelHeight;

      this.cssWidth = width;
      this.cssHeight = height;
      this.nativePixelRatio = nativeRatio;
      this.pixelRatio = ratio;
      if (changed) {
        this.canvas.width = pixelWidth;
        this.canvas.height = pixelHeight;
        this.canvas.dataset.rmlCssWidth =
          String(width);
        this.canvas.dataset.rmlCssHeight =
          String(height);
        this.visibleWireSelectionDirty = true;
        this.visibleNodeSelectionDirty = true;
        this.scheduleDraw();
      }
      return changed;
    }

    setPresentationQuality(plan = {}) {
      const detailTier = [
        "full",
        "summary",
        "coarse"
      ].includes(plan.detailTier)
        ? plan.detailTier
        : "full";
      const requestedScale = finite(
        plan.rasterScale,
        detailTier === "full" ? 1 : 0.75
      );
      const rasterScale = requestedScale >= 0.875
        ? 1
        : requestedScale >= 0.625
          ? 0.75
          : 0.5;
      const qualityKey = String(
        plan.qualityKey ||
        `${detailTier}:${rasterScale}`
      );
      if (
        this.presentationDetailTier === detailTier &&
        this.rasterScale === rasterScale
      ) {
        this.presentationQualityKey = qualityKey;
        return false;
      }
      const resolutionChanged =
        this.rasterScale !== rasterScale;
      this.presentationDetailTier = detailTier;
      this.rasterScale = rasterScale;
      this.presentationQualityKey = qualityKey;
      if (resolutionChanged) {
        this.resize();
      } else {
        this.scheduleDraw();
      }
      return true;
    }

    setCamera(camera = {}) {
      const x = finite(camera.x, 0);
      const y = finite(camera.y, 0);
      const scale = Math.max(0.0001, finite(camera.scale, 1));
      this.sourceCamera = { x, y, scale };
      if (
        this.camera.x === x &&
        this.camera.y === y &&
        this.camera.scale === scale
      ) {
        return;
      }
      this.camera.x = x;
      this.camera.y = y;
      this.camera.scale = scale;
      this.visibleWireSelectionDirty = true;
      this.visibleNodeSelectionDirty = true;
      this.scheduleDraw();
    }

    setScene(scene = {}, force = false) {
      const segments = Array.isArray(scene.segments)
        ? scene.segments
        : [];
      const nodes = Array.isArray(scene.nodes)
        ? scene.nodes
        : [];
      const segmentsChanged =
        force || this.scene.segments !== segments;
      const nodesChanged =
        force || this.scene.nodes !== nodes;
      this.scene = { segments, nodes };
      if (segmentsChanged) {
        this.prepareWireRecords();
      }
      if (nodesChanged) {
        this.prepareNodeRecords();
      }
      if (this.available && segmentsChanged) {
        this.rebuildWireBuffers();
      }
      if (this.available && nodesChanged) {
        this.rebuildNodeBuffers();
      }
      this.scheduleDraw();
      return segmentsChanged || nodesChanged;
    }

    setNodes(nodes = []) {
      const next = Array.isArray(nodes) ? nodes : [];
      if (
        this.scene.nodes === next &&
        this.nodeRecords.length === next.length
      ) {
        return false;
      }
      this.scene.nodes = next;
      this.prepareNodeRecords();
      if (this.available) {
        this.rebuildNodeBuffers();
      }
      this.scheduleDraw();
      return true;
    }

    appendNodes(nodes = []) {
      if (
        !this.available ||
        !Array.isArray(nodes) ||
        nodes.length === 0
      ) {
        return false;
      }
      const firstIndex = this.nodeRecords.length;
      const sourceAlreadyAppended =
        this.scene.nodes.length ===
          firstIndex + nodes.length &&
        nodes.every(
          (node, offset) =>
            this.scene.nodes[
              firstIndex + offset
            ] === node
        );
      if (
        this.scene.nodes.length !== firstIndex &&
        !sourceAlreadyAppended
      ) {
        return false;
      }
      const suppliedIds = new Set();
      const records = [];
      for (
        let offset = 0;
        offset < nodes.length;
        offset += 1
      ) {
        const node = nodes[offset];
        const nodeId = String(
          node?.nodeId || ""
        );
        if (
          !nodeId ||
          suppliedIds.has(nodeId) ||
          this.nodeRecordIndexById.has(nodeId)
        ) {
          return false;
        }
        suppliedIds.add(nodeId);
        records.push(
          this.prepareNodeRecord(
            node,
            firstIndex + offset
          )
        );
      }

      const requiredInstances =
        firstIndex + records.length;
      if (
        requiredInstances >
          this.nodeInstanceCapacity
      ) {
        const nextCapacity = grownCapacity(
          this.nodeInstanceCapacity,
          requiredInstances
        );
        const nextData = new Float32Array(
          nextCapacity *
            FLOATS_PER_NODE_INSTANCE
        );
        nextData.set(
          this.nodeInstanceData.subarray(
            0,
            firstIndex *
              FLOATS_PER_NODE_INSTANCE
          )
        );
        this.nodeInstanceCapacity =
          nextCapacity;
        this.nodeInstanceData = nextData;
      }

      if (!sourceAlreadyAppended) {
        this.scene.nodes.push(...nodes);
      }
      for (
        let offset = 0;
        offset < records.length;
        offset += 1
      ) {
        const index = firstIndex + offset;
        const record = records[offset];
        this.nodeRecords.push(record);
        this.nodeRecordIndexById.set(
          record.nodeId,
          index
        );
        if (!this.nodeSpatialIndexDirty) {
          addToSpatialIndex(
            this.nodeSpatialIndex,
            record,
            NODE_CELL_SIZE,
            record,
            0,
            false
          );
        }
        const dataOffset =
          index * FLOATS_PER_NODE_INSTANCE;
        this.nodeInstanceData[dataOffset] =
          record.left;
        this.nodeInstanceData[dataOffset + 1] =
          record.top;
        this.nodeInstanceData[dataOffset + 2] =
          Math.max(
            1,
            record.right - record.left
          );
        this.nodeInstanceData[dataOffset + 3] =
          Math.max(
            1,
            record.bottom - record.top
          );
        this.nodeInstanceData[dataOffset + 4] =
          record.configuration === true
            ? 1
            : 0;
        this.nodeInstanceData[dataOffset + 5] =
          record.selected === true ? 1 : 0;
      }
      this.lastNodeUpdateIndices =
        records.map(
          (_record, offset) =>
            firstIndex + offset
        );
      this.stats.nodes =
        this.nodeRecords.length;
      this.nodeDataRevision += 1;
      this.visibleNodeSelectionDirty = true;
      this.scheduleDraw();
      return true;
    }

    removeNodes(nodeIds = []) {
      const ids = new Set(
        Array.isArray(nodeIds) ||
        nodeIds instanceof Set
          ? nodeIds
          : [nodeIds]
      );
      ids.delete("");
      ids.delete(null);
      ids.delete(undefined);
      if (ids.size === 0) {
        return 0;
      }
      const normalizedIds = new Set(
        [...ids].map(nodeId =>
          String(nodeId)
        )
      );
      const nextSceneNodes = [];
      const nextRecords = [];
      const changedIndices = [];
      let removed = 0;
      for (
        let index = 0;
        index < this.nodeRecords.length;
        index += 1
      ) {
        const record =
          this.nodeRecords[index];
        if (
          normalizedIds.has(
            String(record.nodeId || "")
          )
        ) {
          removed += 1;
          if (!this.nodeSpatialIndexDirty) {
            removeBoundsFromSpatialIndex(
              this.nodeSpatialIndex,
              record,
              NODE_CELL_SIZE,
              record
            );
          }
          continue;
        }
        const nextIndex =
          nextRecords.length;
        nextSceneNodes.push(
          this.scene.nodes[index]
        );
        nextRecords.push(record);
        if (nextIndex !== index) {
          this.nodeInstanceData.copyWithin(
            nextIndex *
              FLOATS_PER_NODE_INSTANCE,
            index *
              FLOATS_PER_NODE_INSTANCE,
            (index + 1) *
              FLOATS_PER_NODE_INSTANCE
          );
          record.order = nextIndex;
          changedIndices.push(nextIndex);
        }
      }
      if (removed === 0) {
        return 0;
      }
      this.scene.nodes = nextSceneNodes;
      this.nodeRecords = nextRecords;
      this.nodeRecordIndexById.clear();
      for (
        let index = 0;
        index < nextRecords.length;
        index += 1
      ) {
        this.nodeRecordIndexById.set(
          nextRecords[index].nodeId,
          index
        );
      }
      for (const nodeId of normalizedIds) {
        this.nodeExcludedIds.delete(nodeId);
      }
      this.visibleNodeRecords =
        this.visibleNodeRecords.filter(
          record =>
            !normalizedIds.has(
              String(record.nodeId || "")
            )
        );
      this.lastNodeUpdateIndices =
        changedIndices;
      this.stats.nodes =
        this.nodeRecords.length;
      this.nodeDataRevision += 1;
      this.visibleNodeSelectionDirty = true;
      this.scheduleDraw();
      return removed;
    }

    setNodeExclusions(nodeIds = []) {
      const next = new Set(
        Array.isArray(nodeIds) ||
        nodeIds instanceof Set
          ? nodeIds
          : [nodeIds]
      );
      next.delete("");
      next.delete(null);
      next.delete(undefined);
      if (
        next.size === this.nodeExcludedIds.size &&
        [...next].every(nodeId =>
          this.nodeExcludedIds.has(nodeId)
        )
      ) {
        return false;
      }
      this.nodeExcludedIds = next;
      this.visibleNodeSelectionDirty = true;
      this.scheduleDraw();
      return true;
    }

    updateNodes(nodes = []) {
      if (
        !Array.isArray(nodes) ||
        nodes.length === 0
      ) {
        return false;
      }
      const updates = [];
      for (const node of nodes) {
        const index =
          this.nodeRecordIndexById.get(
            node?.nodeId
          );
        if (!Number.isInteger(index)) {
          return false;
        }
        updates.push({
          index,
          node,
          record:
            this.prepareNodeRecord(
              node,
              index
            )
        });
      }
      for (const update of updates) {
        const previous =
          this.nodeRecords[update.index];
        if (!this.nodeSpatialIndexDirty) {
          removeBoundsFromSpatialIndex(
            this.nodeSpatialIndex,
            previous,
            NODE_CELL_SIZE,
            previous
          );
        }
        this.scene.nodes[update.index] =
          update.node;
        this.nodeRecords[update.index] =
          update.record;
        if (!this.nodeSpatialIndexDirty) {
          addToSpatialIndex(
            this.nodeSpatialIndex,
            update.record,
            NODE_CELL_SIZE,
            update.record,
            0,
            false
          );
        }
        const offset =
          update.index *
          FLOATS_PER_NODE_INSTANCE;
        const record = update.record;
        this.nodeInstanceData[offset] =
          record.left;
        this.nodeInstanceData[offset + 1] =
          record.top;
        this.nodeInstanceData[offset + 2] =
          Math.max(
            1,
            record.right - record.left
          );
        this.nodeInstanceData[offset + 3] =
          Math.max(
            1,
            record.bottom - record.top
          );
        this.nodeInstanceData[offset + 4] =
          record.configuration === true
            ? 1
            : 0;
        this.nodeInstanceData[offset + 5] =
          record.selected === true ? 1 : 0;
      }
      this.nodeDataRevision += 1;
      this.visibleNodeSelectionDirty = true;
      this.scheduleDraw();
      return true;
    }

    setPreview(segment = null) {
      this.previewSegment =
        segment && typeof segment === "object"
          ? segment
          : null;
      this.previewInstanceCount = 0;
      this.stats.previewInstances = 0;

      if (
        !this.available ||
        !this.gl ||
        !this.previewSegment
      ) {
        this.scheduleDraw();
        return this.previewSegment === null;
      }

      const record = this.prepareWireRecord(
        this.previewSegment
      );
      record.connectionId =
        this.previewSegment.connectionId ||
        "__rml-wire-preview__";
      record.segmentIndex = 0;
      record.selected = true;
      this.writeWireLayerData(
        record,
        this.previewInstanceData,
        0
      );

      this.gl.bindBuffer(
        this.gl.ARRAY_BUFFER,
        this.previewVertexBuffer
      );
      this.gl.bufferSubData(
        this.gl.ARRAY_BUFFER,
        0,
        this.previewInstanceData
      );
      this.previewInstanceCount = 1;
      this.stats.previewInstances = 1;
      this.scheduleDraw();
      return true;
    }

    prepareWireRecords() {
      const previousRecords = new Map();
      for (const record of this.wireRecords) {
        previousRecords.set(
          this.wireRecordKey(record),
          record
        );
      }
      this.wireRecords = [];
      this.wireRecordIndexByKey.clear();
      this.wireConnectionSegmentCounts.clear();
      this.wireHiddenConnectionIds.clear();
      let reusedWireGeometries = 0;
      let maximumCurveLength = 0;
      for (
        let index = 0;
        index < this.scene.segments.length;
        index += 1
      ) {
        const segment =
          this.scene.segments[index];
        const key = this.wireRecordKey(
          segment
        );
        const record =
          this.prepareWireRecord(
            segment,
            previousRecords.get(key)
          );
        record.order = index;
        if (record.geometryReused) {
          reusedWireGeometries += 1;
        }
        if (record.hidden === true) {
          this.wireHiddenConnectionIds.add(
            record.connectionId
          );
        }
        this.wireRecords.push(record);
        maximumCurveLength = Math.max(
          maximumCurveLength,
          curveControlPolygonLength(
            record.curve
          )
        );
        this.wireRecordIndexByKey.set(
          this.wireRecordKey(record),
          index
        );
        this.wireConnectionSegmentCounts.set(
          String(record.connectionId || ""),
          (this.wireConnectionSegmentCounts.get(
            String(record.connectionId || "")
          ) || 0) + 1
        );
      }

      this.wireCullSpatialIndexDirty = true;
      this.maximumWireCurveLength =
        maximumCurveLength;
      this.visibleWireSelectionDirty = true;
      this.stats.segments = this.wireRecords.length;
      this.stats.hiddenConnections =
        this.wireHiddenConnectionIds.size;
      this.stats.reusedWireGeometries =
        reusedWireGeometries;
    }

    prepareNodeRecord(node, index) {
      const left = finite(node.x, 0);
      const top = finite(node.y, 0);
      return {
        nodeId: node.nodeId,
        order: index,
        left,
        top,
        right:
          left + Math.max(
            1,
            finite(node.width, 280)
          ),
        bottom:
          top + Math.max(
            1,
            finite(node.height, 180)
          ),
        configuration:
          node.configuration === true,
        selected:
          node.selected === true,
        title: String(node.title || ""),
        subtitle: String(node.subtitle || "")
      };
    }

    prepareNodeRecords() {
      this.nodeRecords = [];
      this.nodeRecordIndexById.clear();
      for (
        let index = 0;
        index < this.scene.nodes.length;
        index += 1
      ) {
        const node = this.scene.nodes[index];
        const record =
          this.prepareNodeRecord(
            node,
            index
          );
        this.nodeRecords.push(record);
        this.nodeRecordIndexById.set(
          record.nodeId,
          index
        );
      }
      this.nodeSpatialIndexDirty = true;
      this.visibleNodeSelectionDirty = true;
      this.stats.nodes = this.nodeRecords.length;
    }

    wireRecordKey(record) {
      return `${record.connectionId}\u0000${record.segmentIndex}`;
    }

    wireConnectionCount() {
      return this.wireConnectionSegmentCounts.size;
    }

    hasWireConnection(connectionId) {
      return this.wireConnectionSegmentCounts.has(
        String(connectionId || "")
      );
    }

    mutateWireConnections(
      segments = [],
      {
        allowExisting = true,
        allowNew = true
      } = {}
    ) {
      if (
        !this.available ||
        !Array.isArray(segments) ||
        segments.length === 0 ||
        this.scene.segments.length !==
          this.wireRecords.length
      ) {
        return false;
      }
      const groups = new Map();
      const suppliedKeys = new Set();
      for (const segment of segments) {
        const connectionId = String(
          segment?.connectionId || ""
        );
        const segmentIndex = Number(
          segment?.segmentIndex
        );
        if (
          !connectionId ||
          !Number.isSafeInteger(segmentIndex) ||
          segmentIndex < 0
        ) {
          return false;
        }
        const key = this.wireRecordKey({
          connectionId,
          segmentIndex
        });
        if (suppliedKeys.has(key)) {
          return false;
        }
        suppliedKeys.add(key);
        let group = groups.get(connectionId);
        if (!group) {
          group = [];
          groups.set(connectionId, group);
        }
        group.push({
          segment,
          connectionId,
          segmentIndex,
          key
        });
      }

      const plans = [];
      let appendedCount = 0;
      for (const [connectionId, group] of groups) {
        group.sort(
          (left, right) =>
            left.segmentIndex -
            right.segmentIndex
        );
        if (
          group.some(
            (entry, index) =>
              entry.segmentIndex !== index
          )
        ) {
          return false;
        }
        const existingCount =
          this.wireConnectionSegmentCounts.get(
            connectionId
          );
        const exists =
          Number.isSafeInteger(existingCount);
        if (
          (exists && !allowExisting) ||
          (!exists && !allowNew) ||
          (exists && existingCount !== group.length)
        ) {
          return false;
        }
        const records = [];
        for (const entry of group) {
          const index = exists
            ? this.wireRecordIndexByKey.get(
                entry.key
              )
            : this.wireRecords.length +
              appendedCount;
          if (
            exists &&
            !Number.isSafeInteger(index)
          ) {
            return false;
          }
          const previous = exists
            ? this.wireRecords[index]
            : null;
          const record = this.prepareWireRecord(
            entry.segment,
            previous
          );
          record.order = index;
          records.push({
            ...entry,
            index,
            previous,
            record
          });
          if (!exists) {
            appendedCount += 1;
          }
        }
        plans.push({
          connectionId,
          exists,
          records
        });
      }

      const requiredInstances =
        this.wireRecords.length +
        appendedCount;
      if (
        requiredInstances >
          this.wireInstanceCapacity
      ) {
        const nextCapacity = grownCapacity(
          this.wireInstanceCapacity,
          requiredInstances
        );
        const nextData = new Float32Array(
          nextCapacity *
            WIRE_LAYERS_PER_SEGMENT *
            FLOATS_PER_WIRE_INSTANCE
        );
        nextData.set(
          this.wireInstanceData.subarray(
            0,
            this.wireRecords.length *
              WIRE_LAYERS_PER_SEGMENT *
              FLOATS_PER_WIRE_INSTANCE
          )
        );
        this.wireInstanceCapacity =
          nextCapacity;
        this.wireInstanceData = nextData;
      }

      const changedIndices = [];
      let reusedWireGeometries = 0;
      for (const plan of plans) {
        let hidden = false;
        for (const update of plan.records) {
          if (
            plan.exists &&
            !this.wireCullSpatialIndexDirty
          ) {
            this.removeWireCullRecord(
              update.previous
            );
          }
          if (plan.exists) {
            this.wireRecords[update.index] =
              update.record;
            this.scene.segments[update.index] =
              update.segment;
          } else {
            this.wireRecords.push(
              update.record
            );
            this.scene.segments.push(
              update.segment
            );
            this.wireRecordIndexByKey.set(
              update.key,
              update.index
            );
          }
          if (!this.wireCullSpatialIndexDirty) {
            this.addWireCullRecord(
              update.record
            );
          }
          const floatOffset =
            update.index *
            WIRE_LAYERS_PER_SEGMENT *
            FLOATS_PER_WIRE_INSTANCE;
          this.writeWireLayerData(
            update.record,
            this.wireScratchData,
            0
          );
          this.wireInstanceData.set(
            this.wireScratchData,
            floatOffset
          );
          hidden = hidden ||
            update.record.hidden === true;
          reusedWireGeometries +=
            update.record.geometryReused === true
              ? 1
              : 0;
          this.maximumWireCurveLength =
            Math.max(
              this.maximumWireCurveLength,
              curveControlPolygonLength(
                update.record.curve
              )
            );
          changedIndices.push(update.index);
        }
        if (!plan.exists) {
          this.wireConnectionSegmentCounts.set(
            plan.connectionId,
            plan.records.length
          );
        }
        if (hidden) {
          this.wireHiddenConnectionIds.add(
            plan.connectionId
          );
        } else {
          this.wireHiddenConnectionIds.delete(
            plan.connectionId
          );
        }
      }
      changedIndices.sort(
        (left, right) => left - right
      );
      this.lastWireUpdateIndices =
        changedIndices;
      this.stats.segments =
        this.wireRecords.length;
      this.stats.hiddenConnections =
        this.wireHiddenConnectionIds.size;
      this.stats.reusedWireGeometries =
        (this.stats.reusedWireGeometries || 0) +
        reusedWireGeometries;
      this.wireDataRevision += 1;
      this.visibleWireSelectionDirty = true;
      this.scheduleDraw();
      return true;
    }

    appendSegments(segments = []) {
      return this.mutateWireConnections(
        segments,
        {
          allowExisting: false,
          allowNew: true
        }
      );
    }

    updateOrAppendSegments(segments = []) {
      return this.mutateWireConnections(
        segments,
        {
          allowExisting: true,
          allowNew: true
        }
      );
    }

    countHiddenConnections() {
      return this.wireHiddenConnectionIds.size;
    }

    prepareWireRecord(segment, previous = null) {
      const candidateCurve =
        curveFromSegment(segment);
      const geometryReused =
        sameCurve(
          candidateCurve,
          previous?.curve
        );
      const curve = geometryReused
        ? previous.curve
        : candidateCurve;
      const length =
        this.computeWireLength(
          curve,
          previous,
          geometryReused
        );
      return {
        connectionId:
          segment.connectionId,
        segmentIndex:
          segment.segmentIndex,
        color: segment.color,
        impulse:
          segment.impulse === true,
        selected:
          segment.selected === true,
        targetState:
          segment.targetState || null,
        hidden:
          segment.hidden === true,
        curve,
        length,
        bounds: geometryReused
          ? previous.bounds
          : curveBounds(curve),
        geometryReused,
        spatialKeys: null,
        spatialOverflow: false
      };
    }

    computeWireLength(
      curve,
      previous,
      geometryReused
    ) {
      return geometryReused
        ? previous.length
        : approximateCubicLength(
            curve,
            12
          );
    }

    writeWireLayerData(
      record,
      target,
      offset = 0
    ) {
      if (record.hidden === true) {
        target.fill(
          0,
          offset,
          offset + FLOATS_PER_WIRE_INSTANCE
        );
        for (let index = 0; index < 8; index += 1) {
          target[offset + index] = -1000000;
        }
        return target;
      }
      const invalid =
        record.targetState === "invalid";
      const selected =
        record.selected === true;
      const valid =
        record.targetState === "valid";
      const curve = record.curve;
      target[offset] = curve.p0.x;
      target[offset + 1] = curve.p0.y;
      target[offset + 2] = curve.p1.x;
      target[offset + 3] = curve.p1.y;
      target[offset + 4] = curve.p2.x;
      target[offset + 5] = curve.p2.y;
      target[offset + 6] = curve.p3.x;
      target[offset + 7] = curve.p3.y;
      writeColorComponents(
        record.color,
        1,
        target,
        offset + 8
      );
      target[offset + 12] =
        (selected ? 1 : 0) +
        (valid ? 2 : 0) +
        (invalid ? 4 : 0);
      target[offset + 13] =
        record.impulse === true ? 1 : 0;
      target[offset + 14] = record.length;
      return target;
    }

    buildWireCullSpatialIndex() {
      if (!this.wireCullSpatialIndexDirty) {
        return;
      }
      const started = performance.now();
      this.wireCullSpatialIndex.clear();
      this.wireCullOverflowRecords = [];
      for (const record of this.wireRecords) {
        this.addWireCullRecord(record);
      }
      this.wireCullSpatialIndexDirty = false;
      this.stats.wireCullIndexMilliseconds =
        performance.now() - started;
    }

    addWireCullRecord(record) {
      const range = cellRange(
        record.bounds,
        WIRE_CULL_CELL_SIZE
      );
      const columns =
        range.maximumX - range.minimumX + 1;
      const rows =
        range.maximumY - range.minimumY + 1;
      if (
        columns * rows >
          MAX_WIRE_CULL_RECORD_CELLS
      ) {
        record.spatialKeys = null;
        record.spatialOverflow = true;
        this.wireCullOverflowRecords.push(record);
        return;
      }
      record.spatialOverflow = false;
      record.spatialKeys = addToSpatialIndex(
        this.wireCullSpatialIndex,
        record.bounds,
        WIRE_CULL_CELL_SIZE,
        record
      );
    }

    removeWireCullRecord(record) {
      if (record.spatialOverflow) {
        const position =
          this.wireCullOverflowRecords.indexOf(
            record
          );
        if (position >= 0) {
          this.wireCullOverflowRecords.splice(
            position,
            1
          );
        }
      } else {
        removeFromSpatialIndex(
          this.wireCullSpatialIndex,
          record.spatialKeys,
          record
        );
      }
      record.spatialKeys = null;
      record.spatialOverflow = false;
    }

    buildNodeSpatialIndex() {
      if (!this.nodeSpatialIndexDirty) {
        return;
      }
      const started = performance.now();
      this.nodeSpatialIndex.clear();
      for (const record of this.nodeRecords) {
        addToSpatialIndex(
          this.nodeSpatialIndex,
          record,
          NODE_CELL_SIZE,
          record,
          0,
          false
        );
      }
      this.nodeSpatialIndexDirty = false;
      this.stats.nodeIndexMilliseconds =
        performance.now() - started;
    }

    viewportGraphBounds(marginPixels = 0) {
      const scale = Math.max(
        0.0001,
        this.camera.scale
      );
      const margin = Math.max(
        0,
        marginPixels
      ) / scale;
      return {
        left: -this.camera.x / scale - margin,
        top: -this.camera.y / scale - margin,
        right:
          (this.cssWidth - this.camera.x) / scale +
          margin,
        bottom:
          (this.cssHeight - this.camera.y) / scale +
          margin
      };
    }

    visibleWireRecordsForCamera() {
      if (this.wireRecords.length === 0) {
        return [];
      }
      this.buildWireCullSpatialIndex();
      return spatialRecordsInBounds(
        this.wireCullSpatialIndex,
        this.wireRecords,
        arguments[0] || this.viewportGraphBounds(
          WIRE_CULL_MARGIN_PIXELS
        ),
        WIRE_CULL_CELL_SIZE,
        record => record.hidden !== true,
        this.wireCullOverflowRecords
      );
    }

    visibleWireGeometryWorkload() {
      const records =
        this.visibleWireRecordsForCamera(
          this.viewportGraphBounds(0)
        );
      const instances =
        records.length *
        WIRE_LAYERS_PER_SEGMENT;
      const vertexCount = detailTier =>
        instances *
        (
          curveStepsForPresentation(
            this.camera.scale,
            detailTier
          ) + 1
        ) * 2;
      return {
        visibleWireSegmentCount:
          records.length,
        fullWireVertexCount:
          vertexCount("full"),
        summaryWireVertexCount:
          vertexCount("summary"),
        coarseWireVertexCount:
          vertexCount("coarse")
      };
    }

    visibleNodeRecordsForCamera() {
      if (this.nodeRecords.length === 0) {
        return [];
      }
      this.buildNodeSpatialIndex();
      return spatialRecordsInBounds(
        this.nodeSpatialIndex,
        this.nodeRecords,
        this.viewportGraphBounds(
          NODE_CULL_MARGIN_PIXELS
        ),
        NODE_CELL_SIZE,
        record =>
          !this.nodeExcludedIds.has(
            record.nodeId
          )
      );
    }

    uploadVisibleWireInstances() {
      if (
        !this.visibleWireSelectionDirty &&
        this.visibleWireDataRevision ===
          this.wireDataRevision
      ) {
        return;
      }
      const dataChanged =
        this.visibleWireDataRevision !==
        this.wireDataRevision;
      const viewportBounds =
        this.viewportGraphBounds(
          WIRE_CULL_MARGIN_PIXELS
        );
      const scaleReuseRatio =
        Math.max(
          this.camera.scale,
          this.visibleWireCullScale ||
            this.camera.scale
        ) /
        Math.max(
          0.0001,
          Math.min(
            this.camera.scale,
            this.visibleWireCullScale ||
              this.camera.scale
          )
        );
      if (
        !dataChanged &&
        scaleReuseRatio <
          GPU_CULL_SCALE_REUSE_RATIO &&
        containsBounds(
          this.visibleWireCullBounds,
          viewportBounds
        )
      ) {
        this.visibleWireSelectionDirty = false;
        this.stats
          .visibleWireSelectionReusedFrames += 1;
        return;
      }
      const cullBounds =
        this.viewportGraphBounds(
          GPU_CULL_OVERSCAN_PIXELS
        );
      const records =
        this.visibleWireRecordsForCamera(
          cullBounds
        );
      this.visibleWireCullBounds = cullBounds;
      this.visibleWireCullScale =
        this.camera.scale;
      this.stats.visibleWireSelectionPasses += 1;
      const selectionChanged =
        !sameRecordOrder(
          this.visibleWireRecords,
          records
        );
      this.visibleWireSelectionDirty = false;
      if (!selectionChanged && !dataChanged) {
        return;
      }

      this.visibleWireRecords = records;
      const requiredInstances =
        records.length *
        WIRE_LAYERS_PER_SEGMENT;
      if (
        requiredInstances >
          this.visibleWireInstanceCapacity
      ) {
        this.visibleWireInstanceCapacity =
          grownCapacity(
            this.visibleWireInstanceCapacity,
            requiredInstances
          );
        this.visibleWireInstanceData =
          new Float32Array(
            this.visibleWireInstanceCapacity *
              FLOATS_PER_WIRE_INSTANCE
          );
      }

      for (
        let index = 0;
        index < records.length;
        index += 1
      ) {
        const sourceOffset =
          records[index].order *
          FLOATS_PER_WIRE_INSTANCE;
        this.visibleWireInstanceData.set(
          this.wireInstanceData.subarray(
            sourceOffset,
            sourceOffset +
              FLOATS_PER_WIRE_INSTANCE
          ),
          index * FLOATS_PER_WIRE_INSTANCE
        );
      }

      const gl = this.gl;
      gl.bindBuffer(
        gl.ARRAY_BUFFER,
        this.wireVertexBuffer
      );
      if (
        this.wireBufferBytes !==
          this.visibleWireInstanceData.byteLength
      ) {
        gl.bufferData(
          gl.ARRAY_BUFFER,
          this.visibleWireInstanceData.byteLength,
          gl.DYNAMIC_DRAW
        );
        this.wireBufferBytes =
          this.visibleWireInstanceData.byteLength;
      }
      const requiredFloats =
        requiredInstances *
        FLOATS_PER_WIRE_INSTANCE;
      if (requiredFloats > 0) {
        gl.bufferSubData(
          gl.ARRAY_BUFFER,
          0,
          this.visibleWireInstanceData,
          0,
          requiredFloats
        );
      }
      this.wireInstanceCount = requiredInstances;
      this.wireVertexCount =
        requiredInstances *
        (GPU_CURVE_STEPS + 1) * 2;
      this.stats.wireVertices =
        this.wireVertexCount;
      this.stats.wireInstances =
        requiredInstances;
      this.stats.visibleSegments = records.length;
      this.stats.culledSegments = Math.max(
        0,
        this.wireRecords.length - records.length
      );
      this.visibleWireDataRevision =
        this.wireDataRevision;
    }

    uploadVisibleNodeInstances() {
      if (
        !this.visibleNodeSelectionDirty &&
        this.visibleNodeDataRevision ===
          this.nodeDataRevision
      ) {
        return;
      }
      const records =
        this.visibleNodeRecordsForCamera();
      const selectionChanged =
        !sameRecordOrder(
          this.visibleNodeRecords,
          records
        );
      const dataChanged =
        this.visibleNodeDataRevision !==
        this.nodeDataRevision;
      this.visibleNodeSelectionDirty = false;
      if (!selectionChanged && !dataChanged) {
        return;
      }

      this.visibleNodeRecords = records;
      const requiredInstances = records.length;
      if (
        requiredInstances >
          this.visibleNodeInstanceCapacity
      ) {
        this.visibleNodeInstanceCapacity =
          grownCapacity(
            this.visibleNodeInstanceCapacity,
            requiredInstances
          );
        this.visibleNodeInstanceData =
          new Float32Array(
            this.visibleNodeInstanceCapacity *
              FLOATS_PER_NODE_INSTANCE
          );
      }

      for (
        let index = 0;
        index < records.length;
        index += 1
      ) {
        const sourceOffset =
          records[index].order *
          FLOATS_PER_NODE_INSTANCE;
        this.visibleNodeInstanceData.set(
          this.nodeInstanceData.subarray(
            sourceOffset,
            sourceOffset +
              FLOATS_PER_NODE_INSTANCE
          ),
          index * FLOATS_PER_NODE_INSTANCE
        );
      }

      const gl = this.gl;
      gl.bindBuffer(
        gl.ARRAY_BUFFER,
        this.nodeInstanceBuffer
      );
      if (
        this.nodeBufferBytes !==
          this.visibleNodeInstanceData.byteLength
      ) {
        gl.bufferData(
          gl.ARRAY_BUFFER,
          this.visibleNodeInstanceData.byteLength,
          gl.DYNAMIC_DRAW
        );
        this.nodeBufferBytes =
          this.visibleNodeInstanceData.byteLength;
      }
      const requiredFloats =
        requiredInstances *
        FLOATS_PER_NODE_INSTANCE;
      if (requiredFloats > 0) {
        gl.bufferSubData(
          gl.ARRAY_BUFFER,
          0,
          this.visibleNodeInstanceData,
          0,
          requiredFloats
        );
      }
      this.nodeInstanceCount = requiredInstances;
      this.nodeVertexCount = requiredInstances * 4;
      this.stats.nodeVertices =
        this.nodeVertexCount;
      this.stats.nodeInstances = requiredInstances;
      this.stats.visibleNodes = records.length;
      this.stats.culledNodes = Math.max(
        0,
        this.nodeRecords.length - records.length
      );
      this.visibleNodeDataRevision =
        this.nodeDataRevision;
    }

    prepareVisibleInstances() {
      this.uploadVisibleWireInstances();
      this.uploadVisibleNodeInstances();
    }

    rebuildWireBuffers() {
      const requiredInstances =
        this.wireRecords.length *
          WIRE_LAYERS_PER_SEGMENT;
      if (
        requiredInstances >
          this.wireInstanceCapacity
      ) {
        this.wireInstanceCapacity =
          grownCapacity(
            this.wireInstanceCapacity,
            requiredInstances
          );
        this.wireInstanceData =
          new Float32Array(
            this.wireInstanceCapacity *
              FLOATS_PER_WIRE_INSTANCE
          );
      }

      for (
        let index = 0;
        index < this.wireRecords.length;
        index += 1
      ) {
        this.writeWireLayerData(
          this.wireRecords[index],
          this.wireInstanceData,
          index * FLOATS_PER_WIRE_INSTANCE
        );
      }

      this.wireDataRevision += 1;
      this.visibleWireSelectionDirty = true;
    }

    updateRetainedSegments(
      segments = [],
      { deferDraw = false } = {}
    ) {
      if (
        !this.available ||
        !Array.isArray(segments) ||
        segments.length === 0
      ) {
        return false;
      }

      const prepared = [];
      const suppliedKeys = new Set();
      for (const segment of segments) {
        const key =
          this.wireRecordKey(segment);
        if (suppliedKeys.has(key)) {
          return false;
        }
        suppliedKeys.add(key);
        const index =
          this.wireRecordIndexByKey.get(
            key
          );
        if (!Number.isInteger(index)) {
          return false;
        }
        const record =
          this.prepareWireRecord(
            segment,
            this.wireRecords[index]
          );
        prepared.push({
          index,
          record,
          segment
        });
      }

      for (const update of prepared) {
        const previous =
          this.wireRecords[update.index];
        if (!this.wireCullSpatialIndexDirty) {
          this.removeWireCullRecord(previous);
        }
        update.record.order = update.index;
        const floatOffset =
          update.index *
          WIRE_LAYERS_PER_SEGMENT *
          FLOATS_PER_WIRE_INSTANCE;
        this.wireRecords[
          update.index
        ] = update.record;
        if (!this.wireCullSpatialIndexDirty) {
          this.addWireCullRecord(
            update.record
          );
        }
        this.scene.segments[
          update.index
        ] = update.segment;
        this.writeWireLayerData(
          update.record,
          this.wireScratchData,
          0
        );
        this.wireInstanceData.set(
          this.wireScratchData,
          floatOffset
        );
      }
      for (const update of prepared) {
        this.maximumWireCurveLength = Math.max(
          this.maximumWireCurveLength,
          curveControlPolygonLength(
            update.record.curve
          )
        );
      }
      this.wireDataRevision += 1;
      this.visibleWireSelectionDirty = true;
      const changedIndices = prepared
        .map(update => update.index)
        .sort((left, right) => left - right);
      this.lastWireUpdateIndices =
        changedIndices;
      this.lastWireUpdateRange = {
        tailShifted: false,
        start: changedIndices[0],
        end:
          changedIndices[
            changedIndices.length - 1
          ] + 1,
        indices: changedIndices
      };
      if (!deferDraw) {
        this.scheduleDraw();
      }
      return true;
    }

    updateWireEndpoints(
      patches = [],
      options = {}
    ) {
      this.lastWireEndpointPatchChanged = false;
      if (
        !this.available ||
        !Array.isArray(patches) ||
        patches.length === 0
      ) {
        return false;
      }

      const plans = [];
      const connectionIds = new Set();
      for (const patch of patches) {
        const connectionId = String(
          patch?.connectionId || ""
        );
        const deltaX = Number(patch?.deltaX);
        const deltaY = Number(patch?.deltaY);
        const translateFrom =
          patch?.translateFrom === true;
        const translateTo =
          patch?.translateTo === true;
        const segmentCount =
          this.wireConnectionSegmentCounts.get(
            connectionId
          );
        if (
          !connectionId ||
          connectionIds.has(connectionId) ||
          !Number.isFinite(deltaX) ||
          !Number.isFinite(deltaY) ||
          (!translateFrom && !translateTo) ||
          !Number.isSafeInteger(segmentCount) ||
          segmentCount < 1
        ) {
          return false;
        }
        const firstIndex =
          this.wireRecordIndexByKey.get(
            this.wireRecordKey({
              connectionId,
              segmentIndex: 0
            })
          );
        const lastIndex =
          this.wireRecordIndexByKey.get(
            this.wireRecordKey({
              connectionId,
              segmentIndex: segmentCount - 1
            })
          );
        const first =
          this.scene.segments[firstIndex];
        const last =
          this.scene.segments[lastIndex];
        if (
          !Number.isSafeInteger(firstIndex) ||
          !Number.isSafeInteger(lastIndex) ||
          !first?.from ||
          !first?.to ||
          !last?.from ||
          !last?.to ||
          (
            translateFrom &&
            first.from.branch !== true &&
            (
              !Number.isFinite(Number(first.from.x)) ||
              !Number.isFinite(Number(first.from.y))
            )
          ) ||
          (
            translateTo &&
            (
              !Number.isFinite(Number(last.to.x)) ||
              !Number.isFinite(Number(last.to.y))
            )
          )
        ) {
          return false;
        }
        connectionIds.add(connectionId);
        plans.push({
          connectionId,
          deltaX,
          deltaY,
          translateFrom,
          translateTo,
          firstIndex,
          lastIndex
        });
      }

      const segmentUpdates = new Map();
      const mutableSegment = index => {
        let segment = segmentUpdates.get(index);
        if (segment) return segment;
        const source = this.scene.segments[index];
        segment = {
          ...source,
          from: { ...source.from },
          to: { ...source.to }
        };
        segmentUpdates.set(index, segment);
        return segment;
      };
      const patchedConnections = new Set();
      for (const plan of plans) {
        let changed = false;
        if (
          plan.translateFrom &&
          this.scene.segments[
            plan.firstIndex
          ].from.branch !== true &&
          (plan.deltaX !== 0 || plan.deltaY !== 0)
        ) {
          const segment = mutableSegment(
            plan.firstIndex
          );
          segment.from.x =
            Number(segment.from.x) + plan.deltaX;
          segment.from.y =
            Number(segment.from.y) + plan.deltaY;
          changed = true;
        }
        if (
          plan.translateTo &&
          (plan.deltaX !== 0 || plan.deltaY !== 0)
        ) {
          const segment = mutableSegment(
            plan.lastIndex
          );
          segment.to.x =
            Number(segment.to.x) + plan.deltaX;
          segment.to.y =
            Number(segment.to.y) + plan.deltaY;
          changed = true;
        }
        if (changed) {
          patchedConnections.add(
            plan.connectionId
          );
        }
      }

      if (segmentUpdates.size === 0) {
        return true;
      }
      for (const segment of
        segmentUpdates.values()) {
        if (segment.from.endpoint === "point") {
          segment.from.side =
            segment.to.x >= segment.from.x
              ? "right"
              : "left";
        }
        if (segment.to.endpoint === "point") {
          segment.to.side =
            segment.from.x <= segment.to.x
              ? "left"
              : "right";
        }
      }

      const updated = this.updateRetainedSegments(
        [...segmentUpdates.values()],
        options
      );
      if (!updated) {
        return false;
      }
      this.lastWireEndpointPatchChanged = true;
      this.stats.endpointPatchCalls += 1;
      this.stats.endpointPatchConnections +=
        patchedConnections.size;
      this.stats.endpointPatchSourceRecords +=
        segmentUpdates.size;
      return true;
    }

    updateSegments(
      segments = [],
      options = {}
    ) {
      return this.updateRetainedSegments(
        segments,
        options
      );
    }

    hideConnections(connectionIds = []) {
      const ids = new Set(
        Array.isArray(connectionIds) ||
        connectionIds instanceof Set
          ? connectionIds
          : [connectionIds]
      );
      ids.delete("");
      ids.delete(null);
      ids.delete(undefined);
      if (ids.size === 0) {
        return 0;
      }

      const updates = [];
      for (
        let index = 0;
        index < this.wireRecords.length;
        index += 1
      ) {
        const previous = this.wireRecords[index];
        if (
          previous.hidden === true ||
          !ids.has(previous.connectionId)
        ) {
          continue;
        }
        const record = {
          ...previous,
          hidden: true
        };
        const segment = {
          ...(this.scene.segments[index] || {}),
          hidden: true
        };
        updates.push({
          index,
          previous,
          record,
          segment
        });
      }

      if (updates.length === 0) {
        return 0;
      }

      for (const update of updates) {
        if (!this.wireCullSpatialIndexDirty) {
          this.removeWireCullRecord(
            update.previous
          );
        }
        this.wireRecords[update.index] =
          update.record;
        this.scene.segments[update.index] =
          update.segment;
        if (!this.wireCullSpatialIndexDirty) {
          this.addWireCullRecord(
            update.record
          );
        }
        const floatOffset =
          update.index *
          WIRE_LAYERS_PER_SEGMENT *
          FLOATS_PER_WIRE_INSTANCE;
        this.writeWireLayerData(
          update.record,
          this.wireScratchData,
          0
        );
        this.wireInstanceData.set(
          this.wireScratchData,
          floatOffset
        );
      }

      this.wireDataRevision += 1;
      this.visibleWireSelectionDirty = true;
      for (const connectionId of ids) {
        this.wireHiddenConnectionIds.add(
          String(connectionId || "")
        );
      }
      this.stats.hiddenConnections =
        this.countHiddenConnections();
      this.scheduleDraw();
      return new Set(
        updates.map(
          update => update.record.connectionId
        )
      ).size;
    }

    rebuildNodeBuffers() {
      const requiredInstances =
        this.nodeRecords.length;
      if (
        requiredInstances >
          this.nodeInstanceCapacity
      ) {
        this.nodeInstanceCapacity =
          grownCapacity(
            this.nodeInstanceCapacity,
            requiredInstances
          );
        this.nodeInstanceData =
          new Float32Array(
            this.nodeInstanceCapacity *
              FLOATS_PER_NODE_INSTANCE
          );
      }

      for (
        let index = 0;
        index < requiredInstances;
        index += 1
      ) {
        const node = this.nodeRecords[index];
        const offset =
          index * FLOATS_PER_NODE_INSTANCE;
        this.nodeInstanceData[offset] =
          node.left;
        this.nodeInstanceData[offset + 1] =
          node.top;
        this.nodeInstanceData[offset + 2] =
          Math.max(1, node.right - node.left);
        this.nodeInstanceData[offset + 3] =
          Math.max(1, node.bottom - node.top);
        this.nodeInstanceData[offset + 4] =
          node.configuration === true ? 1 : 0;
        this.nodeInstanceData[offset + 5] =
          node.selected === true ? 1 : 0;
      }

      this.nodeDataRevision += 1;
      this.visibleNodeSelectionDirty = true;
    }

    scheduleDraw() {
      if (
        this.frame ||
        !this.available ||
        !this.viewport ||
        this.disposed
      ) {
        return;
      }
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.drawFrame();
      });
    }
    drawFrame() {
      const viewport = this.viewport;
      const commit = this.onCameraCommitted;
      if (!viewport || !this.available || this.contextLost || this.disposed) {
        return false;
      }
      const camera = { ...this.camera };
      if (this.draw() === false) return false;
      if (this.viewport === viewport && this.onCameraCommitted === commit &&
          this.available && !this.contextLost && !this.disposed) {
        commit?.(camera);
      }
      return true;
    }

    drawNow() {
      if (this.frame) {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
      }
      return this.drawFrame();
    }

    async whenSceneReady() {
      if (this.disposed || !this.viewport || !this.available) return false;
      this.buildWireCullSpatialIndex();
      this.buildNodeSpatialIndex();
      this.drawNow();
      const submitted =
        await this.whenSubmittedWorkDone();
      const ready = Boolean(
        submitted !== false &&
        !this.disposed &&
        this.available &&
        this.viewport
      );
      if (ready) {
        clearRendererBackendSubmissionFailure(
          this.backendKind
        );
      }
      return ready;
    }

    whenSubmittedWorkDone() {
      const gl = this.gl;
      const viewport = this.viewport;
      if (!gl || !this.available || !viewport || !gl.fenceSync) return Promise.resolve(false);
      const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!fence) return Promise.resolve(false);
      let frame = 0;
      let fenceDeleted = false;
      const cleanup = () => {
        if (frame) {
          window.cancelAnimationFrame(frame);
          frame = 0;
        }
        if (!fenceDeleted) {
          fenceDeleted = true;
          try {
            gl.deleteSync(fence);
          } catch {
          }
        }
      };
      const pending = new Promise((resolve, reject) => {
        const inspect = () => {
          frame = 0;
          if (this.disposed || this.contextLost || this.gl !== gl || this.viewport !== viewport) {
            cleanup();
            resolve(false);
            return;
          }
          const state = gl.clientWaitSync(
            fence,
            gl.SYNC_FLUSH_COMMANDS_BIT,
            0
          );
          if (state === gl.ALREADY_SIGNALED || state === gl.CONDITION_SATISFIED) {
            cleanup();
            resolve(true);
          } else if (state === gl.WAIT_FAILED) {
            cleanup();
            reject(new Error("The initial WebGL graph submission failed."));
          } else {
            frame = window.requestAnimationFrame(
              inspect
            );
          }
        };
        inspect();
      });
      return this.waitForSubmissionSettlement(
        pending
      ).finally(cleanup);
    }

    draw() {
      const gl = this.gl;
      if (
        !gl ||
        !this.available ||
        this.contextLost ||
        !this.viewport ||
        this.disposed
      ) {
        return false;
      }
      this.resize();
      const started = performance.now();
      this.prepareVisibleInstances();
      const curveSteps = curveStepsForPresentation(
        this.camera.scale,
        this.presentationDetailTier
      );
      const wireVertexCount =
        (curveSteps + 1) * 2;
      this.stats.curveSteps = curveSteps;
      this.wireVertexCount =
        this.wireInstanceCount * wireVertexCount;
      this.stats.wireVertices =
        this.wireVertexCount;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0.0314, 0.0392, 0.0627, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      let drawCalls = 0;

      gl.useProgram(this.gridProgram);
      gl.uniform2f(
        this.uniforms.grid.resolution,
        this.canvas.width,
        this.canvas.height
      );
      gl.uniform1f(
        this.uniforms.grid.pixelRatio,
        this.pixelRatio
      );
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      drawCalls += 1;

      if (this.wireInstanceCount > 0) {
        gl.useProgram(this.wireProgram);
        gl.uniform2f(
          this.uniforms.wire.resolution,
          this.cssWidth,
          this.cssHeight
        );
        gl.uniform2f(
          this.uniforms.wire.pan,
          this.camera.x,
          this.camera.y
        );
        gl.uniform1f(
          this.uniforms.wire.scale,
          this.camera.scale
        );
        gl.uniform1f(
          this.uniforms.wire.curveSteps,
          curveSteps
        );
        gl.bindVertexArray(this.wireVertexArray);
        gl.drawArraysInstanced(
          gl.TRIANGLE_STRIP,
          0,
          wireVertexCount,
          this.wireInstanceCount
        );
        drawCalls += 1;
      }

      if (this.previewInstanceCount > 0) {
        gl.useProgram(this.wireProgram);
        gl.uniform2f(
          this.uniforms.wire.resolution,
          this.cssWidth,
          this.cssHeight
        );
        gl.uniform2f(
          this.uniforms.wire.pan,
          this.camera.x,
          this.camera.y
        );
        gl.uniform1f(
          this.uniforms.wire.scale,
          this.camera.scale
        );
        gl.uniform1f(
          this.uniforms.wire.curveSteps,
          curveSteps
        );
        gl.bindVertexArray(
          this.previewVertexArray
        );
        gl.drawArraysInstanced(
          gl.TRIANGLE_STRIP,
          0,
          wireVertexCount,
          this.previewInstanceCount
        );
        drawCalls += 1;
      }

      if (this.nodeInstanceCount > 0) {
        gl.useProgram(this.nodeProgram);
        gl.uniform2f(
          this.uniforms.node.resolution,
          this.cssWidth,
          this.cssHeight
        );
        gl.uniform2f(
          this.uniforms.node.pan,
          this.camera.x,
          this.camera.y
        );
        gl.uniform1f(
          this.uniforms.node.scale,
          this.camera.scale
        );
        gl.bindVertexArray(this.nodeVertexArray);
        gl.drawArraysInstanced(
          gl.TRIANGLE_STRIP,
          0,
          4,
          this.nodeInstanceCount
        );
        drawCalls += 1;
      }

      gl.bindVertexArray(null);
      this.stats.drawCalls = drawCalls;
      const elapsed = performance.now() - started;
      this.drawSamples += 1;
      this.stats.lastDrawMilliseconds = elapsed;
      this.stats.maximumDrawMilliseconds = Math.max(
        this.stats.maximumDrawMilliseconds,
        elapsed
      );
      this.stats.averageDrawMilliseconds +=
        (elapsed - this.stats.averageDrawMilliseconds) /
        this.drawSamples;
      this.drawLabelOverlay();
      return true;
    }

    clientToGraph(
      clientX,
      clientY,
      viewportRectangle = null
    ) {
      const rectangle = viewportRectangle ||
        this.viewport?.getBoundingClientRect();
      if (!rectangle) {
        return { x: 0, y: 0 };
      }
      return {
        x:
          (
            clientX - rectangle.left - this.camera.x
          ) / this.camera.scale,
        y:
          (
            clientY - rectangle.top - this.camera.y
          ) / this.camera.scale
      };
    }

    virtualPath(record) {
      const curve = record.curve;
      const approximateLength = (() => {
        let length = 0;
        let previous = cubicPoint(curve, 0);
        for (let index = 1; index <= 36; index += 1) {
          const point = cubicPoint(curve, index / 36);
          length += Math.hypot(
            point.x - previous.x,
            point.y - previous.y
          );
          previous = point;
        }
        return length;
      })();
      return {
        dataset: {
          connectionId: String(record.connectionId || ""),
          segmentIndex: String(record.segmentIndex ?? 0)
        },
        isConnected: true,
        _rmlGraphSegment: record,
        getTotalLength() {
          return approximateLength;
        },
        getPointAtLength(length) {
          const t = approximateLength > 0
            ? clamp(length / approximateLength, 0, 1)
            : 0;
          return cubicPoint(curve, t);
        }
      };
    }

    pickWire(
      clientX,
      clientY,
      radiusPixels = 12,
      excludedConnectionId = null,
      viewportRectangle = null
    ) {
      if (!this.wireRecords.length) {
        return null;
      }
      const started = performance.now();
      const target = this.clientToGraph(
        clientX,
        clientY,
        viewportRectangle
      );
      const radius = Math.max(1, radiusPixels / this.camera.scale);
      const bounds = {
        left: target.x - radius,
        top: target.y - radius,
        right: target.x + radius,
        bottom: target.y + radius
      };
      const candidates = new Set();
      if (
        this.wireRecords.length <=
          WIRE_LINEAR_PICK_LIMIT
      ) {
        for (const record of this.wireRecords) {
          if (
            record.bounds.right >= bounds.left &&
            record.bounds.left <= bounds.right &&
            record.bounds.bottom >= bounds.top &&
            record.bounds.top <= bounds.bottom
          ) {
            candidates.add(record);
          }
        }
      } else {
        this.buildWireCullSpatialIndex();
        const range = cellRange(
          bounds,
          WIRE_CULL_CELL_SIZE
        );
        for (let y = range.minimumY; y <= range.maximumY; y += 1) {
          for (let x = range.minimumX; x <= range.maximumX; x += 1) {
            for (const record of this.wireCullSpatialIndex.get(spatialKey(x, y)) || []) {
              candidates.add(record);
            }
          }
        }
        for (const record of
          this.wireCullOverflowRecords) {
          if (
            intersectsBounds(
              record.bounds,
              bounds
            )
          ) {
            candidates.add(record);
          }
        }
      }
      let best = null;
      this.stats.lastWirePickCandidates =
        candidates.size;
      for (const record of candidates) {
        if (record.hidden === true) {
          continue;
        }
        if (
          excludedConnectionId &&
          record.connectionId === excludedConnectionId
        ) {
          continue;
        }
        const nearest = nearestPointOnCurve(record.curve, target);
        if (
          nearest.distanceSquared <= radius * radius &&
          (!best || nearest.distanceSquared < best.nearest.distanceSquared)
        ) {
          best = { record, nearest };
        }
      }
      if (!best) {
        this.stats.lastWirePickMilliseconds =
          performance.now() - started;
        return null;
      }
      this.stats.lastWirePickMilliseconds =
        performance.now() - started;
      return {
        connectionId: best.record.connectionId,
        segmentIndex: best.record.segmentIndex,
        point: {
          x: best.nearest.x,
          y: best.nearest.y
        },
        distancePixels:
          Math.sqrt(best.nearest.distanceSquared) * this.camera.scale,
        path: this.virtualPath(best.record)
      };
    }

    pickNode(
      clientX,
      clientY,
      viewportRectangle = null
    ) {
      if (!this.nodeRecords.length) {
        return null;
      }
      const started = performance.now();
      this.buildNodeSpatialIndex();
      const target = this.clientToGraph(
        clientX,
        clientY,
        viewportRectangle
      );
      const cellX = Math.floor(target.x / NODE_CELL_SIZE);
      const cellY = Math.floor(target.y / NODE_CELL_SIZE);
      const candidates = this.nodeSpatialIndex.get(spatialKey(cellX, cellY)) || [];
      for (let index = candidates.length - 1; index >= 0; index -= 1) {
        const record = candidates[index];
        if (
          this.nodeExcludedIds.has(
            record.nodeId
          )
        ) {
          continue;
        }
        if (
          target.x >= record.left &&
          target.x <= record.right &&
          target.y >= record.top &&
          target.y <= record.bottom
        ) {
          this.stats.lastNodePickMilliseconds =
            performance.now() - started;
          return {
            nodeId: record.nodeId,
            header: target.y <= record.top + Math.min(45, record.bottom - record.top),
            graphX: target.x,
            graphY: target.y
          };
        }
      }
      this.stats.lastNodePickMilliseconds =
        performance.now() - started;
      return null;
    }

    nearestGraphPoint(pathOrRecord, clientX, clientY) {
      const record =
        pathOrRecord?._rmlGraphSegment ||
        pathOrRecord?.curve
          ? pathOrRecord._rmlGraphSegment || pathOrRecord
          : null;
      if (!record) {
        return this.clientToGraph(clientX, clientY);
      }
      const target = this.clientToGraph(clientX, clientY);
      const nearest = nearestPointOnCurve(record.curve, target);
      return {
        x: nearest.x,
        y: nearest.y
      };
    }

    getStats() {
      return {
        ...this.stats,
        available: this.available,
        contextLost: this.contextLost,
        backendKind: this.backendKind,
        lifecycleState: this.lifecycleState,
        lifecycleGeneration:
          this.lifecycleGeneration,
        nativePixelRatio:
          this.nativePixelRatio,
        pixelRatio: this.pixelRatio,
        rasterScale: this.rasterScale,
        presentationDetailTier:
          this.presentationDetailTier,
        presentationQualityKey:
          this.presentationQualityKey,
        width: this.cssWidth,
        height: this.cssHeight
      };
    }

    dispose() {
      if (this.disposed) {
        return;
      }
      this.disposed = true;
      this.cancelPendingSubmissionWaits();
      this.setLifecycleState("disposed");
      this.onAvailabilityChange = null;
      this.onRecoveryComplete = null;
      if (this.frame) {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
      }
      this.resizeObserver?.disconnect();
      this.resizeObserver = null;
      this.removeViewportResizeListeners();
      this.clearScene();
      this.deleteGpuResources();
      this.canvas.remove();
      this.releaseLabelCanvas();
      this.setAvailability(false);
      this.canvas.removeEventListener(
        "webglcontextlost",
        this.handleContextLost
      );
      this.canvas.removeEventListener(
        "webglcontextrestored",
        this.handleContextRestored
      );
      this.viewport = null;
      this.onCameraCommitted = null;
      this.gl = null;
    }
  }

  function traceCanvasCurve(context, curve) {
    context.beginPath();
    context.moveTo(curve.p0.x, curve.p0.y);
    context.bezierCurveTo(
      curve.p1.x,
      curve.p1.y,
      curve.p2.x,
      curve.p2.y,
      curve.p3.x,
      curve.p3.y
    );
  }

  function roundedCanvasRectangle(
    context,
    x,
    y,
    width,
    height,
    radius
  ) {
    const safeRadius = Math.min(
      Math.max(0, radius),
      width * 0.5,
      height * 0.5
    );
    context.beginPath();
    if (typeof context.roundRect === "function") {
      context.roundRect(
        x,
        y,
        width,
        height,
        safeRadius
      );
      return;
    }
    context.moveTo(x + safeRadius, y);
    context.lineTo(x + width - safeRadius, y);
    context.quadraticCurveTo(
      x + width,
      y,
      x + width,
      y + safeRadius
    );
    context.lineTo(
      x + width,
      y + height - safeRadius
    );
    context.quadraticCurveTo(
      x + width,
      y + height,
      x + width - safeRadius,
      y + height
    );
    context.lineTo(x + safeRadius, y + height);
    context.quadraticCurveTo(
      x,
      y + height,
      x,
      y + height - safeRadius
    );
    context.lineTo(x, y + safeRadius);
    context.quadraticCurveTo(x, y, x + safeRadius, y);
    context.closePath();
  }

  class GraphCanvas2DRenderer extends GraphHybridRenderer {
    constructor(options = {}) {
      super({
        ...options,
        deferGraphics: true,
        backendKind: "canvas2d"
      });
      this.canRecoverContext = false;
      try {
        this.context2d = this.canvas.getContext("2d", {
          alpha: false,
          desynchronized: true
        });
      } catch {
        this.context2d = null;
      }
      if (this.context2d) {
        this.setAvailability(true);
        this.stats.renderer = "canvas2d";
        activeRendererBackend = "canvas2d";
        this.resize();
        this.scheduleDraw();
      } else {
        this.confirmFallback();
      }
    }

    fallbackCanvasAvailable() {
      return Boolean(
        this.available && this.context2d
      );
    }

    rebuildWireBuffers() {
      this.wireInstanceData = new Float32Array(0);
      this.wireInstanceCapacity = 0;
      this.wireDataRevision += 1;
      this.visibleWireSelectionDirty = true;
    }

    rebuildNodeBuffers() {
      this.nodeInstanceData = new Float32Array(0);
      this.nodeInstanceCapacity = 0;
      this.nodeDataRevision += 1;
      this.visibleNodeSelectionDirty = true;
    }

    deleteGpuResources() {
      super.deleteGpuResources();
      this.context2d = null;
    }

    prepareVisibleInstances() {
      this.visibleWireRecords =
        this.visibleWireRecordsForCamera(
          this.viewportGraphBounds(
            WIRE_CULL_MARGIN_PIXELS
          )
        );
      this.visibleNodeRecords =
        this.visibleNodeRecordsForCamera();
      this.wireInstanceCount =
        this.visibleWireRecords.length;
      this.nodeInstanceCount =
        this.visibleNodeRecords.length;
      this.stats.wireInstances =
        this.wireInstanceCount;
      this.stats.nodeInstances =
        this.nodeInstanceCount;
      this.stats.visibleSegments =
        this.visibleWireRecords.length;
      this.stats.culledSegments = Math.max(
        0,
        this.wireRecords.length -
          this.visibleWireRecords.length
      );
      this.stats.visibleNodes =
        this.visibleNodeRecords.length;
      this.stats.culledNodes = Math.max(
        0,
        this.nodeRecords.length -
          this.visibleNodeRecords.length
      );
    }

    setPreview(segment = null) {
      this.previewSegment =
        segment && typeof segment === "object"
          ? segment
          : null;
      this.previewInstanceCount =
        this.previewSegment ? 1 : 0;
      this.stats.previewInstances =
        this.previewInstanceCount;
      this.scheduleDraw();
      return true;
    }

    drawCanvasGrid(context) {
      context.setTransform(
        this.pixelRatio,
        0,
        0,
        this.pixelRatio,
        0,
        0
      );
      context.fillStyle = "#080a10";
      context.fillRect(
        0,
        0,
        this.cssWidth,
        this.cssHeight
      );
      context.lineWidth = 1;
      for (const [spacing, color] of [
        [18, "rgba(255,255,255,0.025)"],
        [90, "rgba(86,166,222,0.025)"]
      ]) {
        context.beginPath();
        for (
          let x = 0.5;
          x <= this.cssWidth;
          x += spacing
        ) {
          context.moveTo(x, 0);
          context.lineTo(x, this.cssHeight);
        }
        for (
          let y = 0.5;
          y <= this.cssHeight;
          y += spacing
        ) {
          context.moveTo(0, y);
          context.lineTo(this.cssWidth, y);
        }
        context.strokeStyle = color;
        context.stroke();
      }
    }

    drawCanvasWire(context, record) {
      if (!record || record.hidden === true) return;
      const inverseScale =
        1 / Math.max(0.0001, this.camera.scale);
      traceCanvasCurve(context, record.curve);
      context.setLineDash([]);
      context.lineCap = "round";
      context.lineJoin = "round";
      context.strokeStyle = "rgba(0,0,0,0.20)";
      context.lineWidth = 14 * inverseScale;
      context.stroke();
      traceCanvasCurve(context, record.curve);
      context.strokeStyle =
        record.targetState === "invalid"
          ? "#ff5e73"
          : record.targetState === "valid"
            ? "#61d99b"
            : String(record.color || "#9da8b4");
      context.lineWidth =
        (record.selected ? 6 : 4) * inverseScale;
      if (record.impulse === true) {
        context.setLineDash([
          10 * inverseScale,
          7 * inverseScale
        ]);
      }
      context.stroke();
      context.setLineDash([]);
    }

    drawCanvasNode(context, record) {
      const width = record.right - record.left;
      const height = record.bottom - record.top;
      const inverseScale =
        1 / Math.max(0.0001, this.camera.scale);
      roundedCanvasRectangle(
        context,
        record.left,
        record.top,
        width,
        height,
        10
      );
      context.fillStyle =
        record.configuration === true
          ? "#101c27"
          : "#13171f";
      context.fill();
      context.save();
      roundedCanvasRectangle(
        context,
        record.left,
        record.top,
        width,
        height,
        10
      );
      context.clip();
      const headerHeight = Math.min(45, height);
      const gradient = context.createLinearGradient(
        0,
        record.top,
        0,
        record.top + headerHeight
      );
      gradient.addColorStop(0, "#222b36");
      gradient.addColorStop(1, "#171d25");
      context.fillStyle = gradient;
      context.fillRect(
        record.left,
        record.top,
        width,
        headerHeight
      );
      context.strokeStyle = "#2a343f";
      context.lineWidth = inverseScale;
      context.beginPath();
      context.moveTo(
        record.left,
        record.top + headerHeight
      );
      context.lineTo(
        record.right,
        record.top + headerHeight
      );
      context.stroke();
      context.restore();
      roundedCanvasRectangle(
        context,
        record.left,
        record.top,
        width,
        height,
        10
      );
      context.strokeStyle =
        record.selected === true
          ? "#70cfff"
          : record.configuration === true
            ? "#58bfff"
            : "#34414f";
      context.lineWidth =
        (record.selected ? 2 : 1) * inverseScale;
      context.stroke();

      if (this.camera.scale < 0.055) return;
      context.save();
      roundedCanvasRectangle(
        context,
        record.left,
        record.top,
        width,
        height,
        10
      );
      context.clip();
      context.fillStyle = "#eff7ff";
      context.textBaseline = "top";
      context.font =
        "600 14px Inter, Segoe UI, sans-serif";
      context.fillText(
        record.title || "",
        record.left + 12,
        record.top + 8,
        Math.max(1, width - 24)
      );
      if (record.subtitle && headerHeight >= 42) {
        context.fillStyle = "#adbecf";
        context.font =
          "500 10px Inter, Segoe UI, sans-serif";
        context.fillText(
          record.subtitle,
          record.left + 12,
          record.top + 27,
          Math.max(1, width - 24)
        );
      }
      context.restore();
    }

    draw() {
      const context = this.context2d;
      if (
        !context ||
        !this.available ||
        !this.viewport ||
        this.disposed
      ) {
        return false;
      }
      const started = performance.now();
      this.prepareVisibleInstances();
      this.drawCanvasGrid(context);
      context.save();
      context.setTransform(
        this.pixelRatio * this.camera.scale,
        0,
        0,
        this.pixelRatio * this.camera.scale,
        this.pixelRatio * this.camera.x,
        this.pixelRatio * this.camera.y
      );
      for (const record of this.visibleWireRecords) {
        this.drawCanvasWire(context, record);
      }
      if (this.previewSegment) {
        const preview = this.prepareWireRecord(
          this.previewSegment
        );
        preview.selected = true;
        this.drawCanvasWire(context, preview);
      }
      for (const record of this.visibleNodeRecords) {
        this.drawCanvasNode(context, record);
      }
      context.restore();
      this.stats.drawCalls = 1;
      this.stats.curveSteps = 0;
      const elapsed = performance.now() - started;
      this.drawSamples += 1;
      this.stats.lastDrawMilliseconds = elapsed;
      this.stats.maximumDrawMilliseconds = Math.max(
        this.stats.maximumDrawMilliseconds,
        elapsed
      );
      this.stats.averageDrawMilliseconds +=
        (elapsed - this.stats.averageDrawMilliseconds) /
        this.drawSamples;
      this.drawLabelOverlay();
      return true;
    }

    whenSubmittedWorkDone() {
      return Promise.resolve(
        Boolean(
          this.context2d &&
          this.available &&
          !this.disposed
        )
      );
    }
  }

  class GraphWebGpuRenderer extends GraphHybridRenderer {
    constructor(options = {}, runtime) {
      super({
        ...options,
        deferGraphics: true,
        backendKind: "webgpu-wgsl"
      });
      this.gpuAdapter = runtime.adapter;
      this.gpuDevice = runtime.device;
      this.gpuContext = null;
      this.gpuFormat = runtime.format;
      this.gpuBuffers = Object.create(null);
      this.gpuBufferSizes = Object.create(null);
      this.gpuPipelines = {
        ...runtime.pipelines
      };
      this.gpuBindGroups = Object.create(null);
      this.wireCandidateData = new Uint32Array(0);
      this.nodeCandidateData = new Uint32Array(0);
      this.renderUniformData = new Float32Array(8);
      this.cullUniformData = new ArrayBuffer(32);
      this.cullUniformFloats =
        new Float32Array(
          this.cullUniformData,
          0,
          4
        );
      this.cullUniformIntegers =
        new Uint32Array(
          this.cullUniformData,
          16,
          4
        );
      this.wireIndirectData =
        new Uint32Array([
          (GPU_CURVE_STEPS + 1) * 2,
          0,
          0,
          0
        ]);
      this.nodeIndirectData =
        new Uint32Array([4, 0, 0, 0]);
      this.activeCurveSteps = GPU_CURVE_STEPS;
      this.canRecoverContext = false;
      this.gpuCullBounds = null;
      this.gpuCullScale = 0;
      this.gpuCullDirty = true;
      this.gpuCullReady = false;
      this.gpuWireCandidateCount = 0;
      this.gpuNodeCandidateCount = 0;
      this.gpuWireCandidateMode = "empty";
      this.gpuNodeCandidateMode = "empty";
      this.gpuCandidateMaximumCurveLength = 0;
      this.gpuSpatialBuildTasks = {
        wire: null,
        node: null
      };
      this.stats.gpuCullPasses = 0;
      this.stats.gpuCullReusedFrames = 0;
      this.stats.gpuWireCandidates = 0;
      this.stats.gpuNodeCandidates = 0;
      this.stats.gpuWireCandidateMode = "empty";
      this.stats.gpuNodeCandidateMode = "empty";
      this.stats.gpuCullOverscanPixels =
        GPU_CULL_OVERSCAN_PIXELS;
      this.stats.gpuLastCullMilliseconds = 0;
      this.stats.gpuSpatialIndexBuilding = false;
      this.gpuResourcesReady = false;
      this.initializeWebGpu();
    }

    setAvailability(value) {
      const next = value === true;
      if (next) {
        this.setLifecycleState("active");
      }
      if (this.available === next) {
        return;
      }
      this.available = next;
      this.canvas.classList.toggle(
        "available",
        next
      );
      this.stats.renderer = next
        ? "webgpu-wgsl"
        : "svg-fallback";
      activeRendererBackend = next
        ? "webgpu-wgsl"
        : "svg-fallback";
      this.stats.gpuComputeCulling = next;
      this.onAvailabilityChange?.(next);
    }

    initializeWebGpu() {
      if (
        !this.gpuDevice ||
        !navigator.gpu ||
        this.disposed
      ) {
        return this.confirmFallback();
      }
      try {
        this.gpuContext =
          this.canvas.getContext("webgpu");
        if (!this.gpuContext) {
          return this.confirmFallback();
        }
        this.gpuContext.configure({
          device: this.gpuDevice,
          format: this.gpuFormat,
          alphaMode: "premultiplied"
        });
        if (!this.gpuPipelines.compute) {
          throw new Error(
            "Validated WebGPU graph pipelines are unavailable."
          );
        }
        this.ensureWebGpuBuffers();
        this.gpuResourcesReady = true;
        this.gpuDevice.lost.then(info => {
          if (this.disposed) {
            return;
          }
          console.warn(
            "RML graph WebGPU device was lost; switching to the SVG fallback.",
            info
          );
          this.contextLost = true;
          this.cancelPendingSubmissionWaits();
          if (webGpuRuntime.device === this.gpuDevice) {
            webGpuRuntime.device = null;
            webGpuRuntime.error =
              info?.message || "WebGPU device lost";
          }
          this.setLifecycleState("recovering");
          this.setAvailability(false);
        });
        this.setAvailability(true);
        this.resize();
        this.scheduleDraw();
        return true;
      } catch (error) {
        console.warn(
          "RML graph WebGPU renderer failed; switching to the SVG fallback.",
          error
        );
        this.deleteGpuResources();
        return this.confirmFallback();
      }
    }

    resize() {
      const changed = super.resize();
      if (
        changed &&
        this.gpuBuffers
      ) {
        this.invalidateGpuCulling();
      }
      return changed;
    }

    setCamera(camera = {}) {
      const previousX = this.camera.x;
      const previousY = this.camera.y;
      const previousScale = this.camera.scale;
      super.setCamera(camera);
      if (
        this.gpuBuffers &&
        (
          this.camera.x !== previousX ||
          this.camera.y !== previousY ||
          this.camera.scale !== previousScale
        )
      ) {
        this.invalidateGpuCulling();
      }
    }

    async createWebGpuPipelines() {
      const device = this.gpuDevice;
      const format = this.gpuFormat;
      const computeModule =
        device.createShaderModule({
          label: window.RMLI18n.t("ui.literal.c0f8fc186b10"),
          code: `
            struct CullUniforms {
              bounds: vec4<f32>,
              wireCount: u32,
              nodeCount: u32,
              wireCandidateMode: u32,
              nodeCandidateMode: u32,
            };
            struct FloatData {
              values: array<f32>,
            };
            struct UintData {
              values: array<u32>,
            };
            struct DrawIndirect {
              vertexCount: u32,
              instanceCount: atomic<u32>,
              firstVertex: u32,
              firstInstance: u32,
            };
            @group(0) @binding(0)
            var<uniform> cull: CullUniforms;
            @group(0) @binding(1)
            var<storage, read> masterWires: FloatData;
            @group(0) @binding(2)
            var<storage, read_write> visibleWires: FloatData;
            @group(0) @binding(3)
            var<storage, read_write> wireDraw: DrawIndirect;
            @group(0) @binding(4)
            var<storage, read> masterNodes: FloatData;
            @group(0) @binding(5)
            var<storage, read_write> visibleNodes: FloatData;
            @group(0) @binding(6)
            var<storage, read_write> nodeDraw: DrawIndirect;
            @group(0) @binding(7)
            var<storage, read> wireCandidates: UintData;
            @group(0) @binding(8)
            var<storage, read> nodeCandidates: UintData;

            fn intersects(
              left: f32,
              top: f32,
              right: f32,
              bottom: f32
            ) -> bool {
              return !(
                right < cull.bounds.x ||
                left > cull.bounds.z ||
                bottom < cull.bounds.y ||
                top > cull.bounds.w
              );
            }

            @compute @workgroup_size(${WEBGPU_WORKGROUP_SIZE})
            fn main(
              @builtin(global_invocation_id) invocation: vec3<u32>
            ) {
              let index = invocation.x;
              if (index < cull.wireCount) {
                var sourceIndex = index;
                if (cull.wireCandidateMode != 0u) {
                  sourceIndex = wireCandidates.values[index];
                }
                let sourceOffset =
                  sourceIndex * ${FLOATS_PER_WIRE_INSTANCE}u;
                let minimumX = min(
                  min(
                    masterWires.values[sourceOffset],
                    masterWires.values[sourceOffset + 2u]
                  ),
                  min(
                    masterWires.values[sourceOffset + 4u],
                    masterWires.values[sourceOffset + 6u]
                  )
                );
                let minimumY = min(
                  min(
                    masterWires.values[sourceOffset + 1u],
                    masterWires.values[sourceOffset + 3u]
                  ),
                  min(
                    masterWires.values[sourceOffset + 5u],
                    masterWires.values[sourceOffset + 7u]
                  )
                );
                let maximumX = max(
                  max(
                    masterWires.values[sourceOffset],
                    masterWires.values[sourceOffset + 2u]
                  ),
                  max(
                    masterWires.values[sourceOffset + 4u],
                    masterWires.values[sourceOffset + 6u]
                  )
                );
                let maximumY = max(
                  max(
                    masterWires.values[sourceOffset + 1u],
                    masterWires.values[sourceOffset + 3u]
                  ),
                  max(
                    masterWires.values[sourceOffset + 5u],
                    masterWires.values[sourceOffset + 7u]
                  )
                );
                if (
                  masterWires.values[sourceOffset + 11u] > 0.0001 &&
                  intersects(
                    minimumX,
                    minimumY,
                    maximumX,
                    maximumY
                  )
                ) {
                  let destination =
                    atomicAdd(&wireDraw.instanceCount, 1u);
                  let destinationOffset =
                    destination * ${FLOATS_PER_WIRE_INSTANCE}u;
                  for (
                    var component = 0u;
                    component < ${FLOATS_PER_WIRE_INSTANCE}u;
                    component += 1u
                  ) {
                    visibleWires.values[
                      destinationOffset + component
                    ] = masterWires.values[
                      sourceOffset + component
                    ];
                  }
                  let p0 = vec2<f32>(
                    masterWires.values[sourceOffset],
                    masterWires.values[sourceOffset + 1u]
                  );
                  let p1 = vec2<f32>(
                    masterWires.values[sourceOffset + 2u],
                    masterWires.values[sourceOffset + 3u]
                  );
                  let p2 = vec2<f32>(
                    masterWires.values[sourceOffset + 4u],
                    masterWires.values[sourceOffset + 5u]
                  );
                  let p3 = vec2<f32>(
                    masterWires.values[sourceOffset + 6u],
                    masterWires.values[sourceOffset + 7u]
                  );
                  visibleWires.values[
                    destinationOffset + 14u
                  ] = distance(p0, p1) +
                    distance(p1, p2) +
                    distance(p2, p3);
                }
              }

              if (index < cull.nodeCount) {
                var sourceIndex = index;
                if (cull.nodeCandidateMode != 0u) {
                  sourceIndex = nodeCandidates.values[index];
                }
                let sourceOffset =
                  sourceIndex * ${FLOATS_PER_NODE_INSTANCE}u;
                let left = masterNodes.values[sourceOffset];
                let top = masterNodes.values[sourceOffset + 1u];
                let right =
                  left + masterNodes.values[sourceOffset + 2u];
                let bottom =
                  top + masterNodes.values[sourceOffset + 3u];
                if (
                  intersects(left, top, right, bottom)
                ) {
                  let destination =
                    atomicAdd(&nodeDraw.instanceCount, 1u);
                  let destinationOffset =
                    destination * ${FLOATS_PER_NODE_INSTANCE}u;
                  for (
                    var component = 0u;
                    component < ${FLOATS_PER_NODE_INSTANCE}u;
                    component += 1u
                  ) {
                    visibleNodes.values[
                      destinationOffset + component
                    ] = masterNodes.values[
                      sourceOffset + component
                    ];
                  }
                }
              }
            }
          `
        });

      const gridModule =
        device.createShaderModule({
          label: window.RMLI18n.t("ui.literal.910c8808c36a"),
          code: `
            struct RenderUniforms {
              resolution: vec2<f32>,
              pan: vec2<f32>,
              scale: f32,
              pixelRatio: f32,
              curveSteps: f32,
              padding: f32,
            };
            @group(0) @binding(0)
            var<uniform> scene: RenderUniforms;
            @vertex
            fn vertexMain(
              @builtin(vertex_index) index: u32
            ) -> @builtin(position) vec4<f32> {
              let x = select(-1.0, 3.0, index == 1u);
              let y = select(-1.0, 3.0, index == 2u);
              return vec4<f32>(x, y, 0.0, 1.0);
            }
            fn lineMask(coordinate: f32, spacing: f32) -> f32 {
              let pixel = coordinate / scene.pixelRatio;
              let phase = pixel % spacing;
              let distanceToLine = min(phase, spacing - phase);
              return 1.0 - smoothstep(0.45, 1.15, distanceToLine);
            }
            @fragment
            fn fragmentMain(
              @builtin(position) position: vec4<f32>
            ) -> @location(0) vec4<f32> {
              let minor = max(
                lineMask(position.x, 18.0),
                lineMask(position.y, 18.0)
              );
              let major = max(
                lineMask(position.x, 90.0),
                lineMask(position.y, 90.0)
              );
              let base = vec3<f32>(0.0314, 0.0392, 0.0627);
              var color = mix(base, vec3<f32>(1.0), minor * 0.025);
              color = mix(
                color,
                vec3<f32>(0.337, 0.651, 0.871),
                major * 0.025
              );
              return vec4<f32>(color, 1.0);
            }
          `
        });

      const wireModule =
        device.createShaderModule({
          label: window.RMLI18n.t("ui.literal.f4798ad1ce95"),
          code: `
            struct RenderUniforms {
              resolution: vec2<f32>,
              pan: vec2<f32>,
              scale: f32,
              pixelRatio: f32,
              curveSteps: f32,
              padding: f32,
            };
            struct FloatData {
              values: array<f32>,
            };
            struct WireOutput {
              @builtin(position) position: vec4<f32>,
              @location(0) @interpolate(flat) color: vec4<f32>,
              @location(1) edgePixels: f32,
              @location(2) @interpolate(flat) coreHalfPixels: f32,
              @location(3) distance: f32,
              @location(4) @interpolate(flat) dash: f32,
              @location(5) @interpolate(flat) style: f32,
            };
            @group(0) @binding(0)
            var<uniform> scene: RenderUniforms;
            @group(0) @binding(1)
            var<storage, read> wires: FloatData;

            fn wireValue(instance: u32, component: u32) -> f32 {
              return wires.values[
                instance * ${FLOATS_PER_WIRE_INSTANCE}u + component
              ];
            }
            fn cubic(
              p0: vec2<f32>,
              p1: vec2<f32>,
              p2: vec2<f32>,
              p3: vec2<f32>,
              t: f32
            ) -> vec2<f32> {
              let inverse = 1.0 - t;
              let inverse2 = inverse * inverse;
              let t2 = t * t;
              return inverse2 * inverse * p0 +
                3.0 * inverse2 * t * p1 +
                3.0 * inverse * t2 * p2 +
                t2 * t * p3;
            }
            fn cubicDerivative(
              p0: vec2<f32>,
              p1: vec2<f32>,
              p2: vec2<f32>,
              p3: vec2<f32>,
              t: f32
            ) -> vec2<f32> {
              let inverse = 1.0 - t;
              return 3.0 * inverse * inverse * (p1 - p0) +
                6.0 * inverse * t * (p2 - p1) +
                3.0 * t * t * (p3 - p2);
            }
            @vertex
            fn vertexMain(
              @builtin(vertex_index) vertex: u32,
              @builtin(instance_index) instance: u32
            ) -> WireOutput {
              let p0 = vec2<f32>(
                wireValue(instance, 0u),
                wireValue(instance, 1u)
              );
              let p1 = vec2<f32>(
                wireValue(instance, 2u),
                wireValue(instance, 3u)
              );
              let p2 = vec2<f32>(
                wireValue(instance, 4u),
                wireValue(instance, 5u)
              );
              let p3 = vec2<f32>(
                wireValue(instance, 6u),
                wireValue(instance, 7u)
              );
              let pointIndex = vertex / 2u;
              let side = select(-1.0, 1.0, vertex % 2u == 1u);
              let t = clamp(
                f32(pointIndex) / max(1.0, scene.curveSteps),
                0.0,
                1.0
              );
              let position = cubic(p0, p1, p2, p3, t);
              let derivativeStep =
                0.5 / max(1.0, scene.curveSteps);
              let incomingDerivative = cubicDerivative(
                p0,
                p1,
                p2,
                p3,
                max(0.0, t - derivativeStep)
              );
              let outgoingDerivative = cubicDerivative(
                p0,
                p1,
                p2,
                p3,
                min(1.0, t + derivativeStep)
              );
              let incomingLength =
                length(incomingDerivative);
              let outgoingLength =
                length(outgoingDerivative);
              var incomingDirection = vec2<f32>(0.0);
              var outgoingDirection = vec2<f32>(0.0);
              if (incomingLength > 0.000001) {
                incomingDirection =
                  incomingDerivative / incomingLength;
              }
              if (outgoingLength > 0.000001) {
                outgoingDirection =
                  outgoingDerivative / outgoingLength;
              }
              if (pointIndex == 0u) {
                incomingDirection = outgoingDirection;
              }
              if (
                pointIndex ==
                  u32(max(1.0, scene.curveSteps))
              ) {
                outgoingDirection = incomingDirection;
              }
              let joinedDirection =
                incomingDirection + outgoingDirection;
              let joinedLength =
                length(joinedDirection);
              var tangent = p3 - p0;
              let fallbackLength = length(tangent);
              if (joinedLength > 0.000001) {
                tangent =
                  joinedDirection / joinedLength;
              } else if (fallbackLength < 0.000001) {
                tangent = vec2<f32>(1.0, 0.0);
              } else {
                tangent /= fallbackLength;
              }
              let normal = vec2<f32>(-tangent.y, tangent.x);
              let reversalDot = dot(
                incomingDirection,
                outgoingDirection
              );
              let joinWidthFactor = smoothstep(
                -0.985,
                -0.90,
                reversalDot
              );
              let safeScale = max(scene.scale, 0.0001);
              let extrusion =
                (7.0 + 1.25 / safeScale) *
                joinWidthFactor;
              let graphPosition =
                position + normal * side * extrusion;
              let screenPosition =
                graphPosition * scene.scale + scene.pan;
              let clip = vec2<f32>(
                screenPosition.x / scene.resolution.x * 2.0 - 1.0,
                1.0 - screenPosition.y / scene.resolution.y * 2.0
              );
              var output: WireOutput;
              output.position = vec4<f32>(clip, 0.0, 1.0);
              output.color = vec4<f32>(
                wireValue(instance, 8u),
                wireValue(instance, 9u),
                wireValue(instance, 10u),
                wireValue(instance, 11u)
              );
              output.edgePixels = side * extrusion * scene.scale;
              output.coreHalfPixels = max(0.05, 2.0 * scene.scale);
              output.distance = t * wireValue(instance, 14u) * scene.scale;
              output.dash = wireValue(instance, 13u);
              output.style = wireValue(instance, 12u);
              return output;
            }
            fn coverage(edgeDistance: f32, halfWidth: f32) -> f32 {
              return 1.0 - smoothstep(
                halfWidth,
                halfWidth + 1.25,
                edgeDistance
              );
            }
            fn overPremultiplied(
              under: vec4<f32>,
              upperColor: vec3<f32>,
              upperAlpha: f32
            ) -> vec4<f32> {
              let inverse = 1.0 - upperAlpha;
              return vec4<f32>(
                upperColor * upperAlpha + under.rgb * inverse,
                upperAlpha + under.a * inverse
              );
            }
            @fragment
            fn fragmentMain(input: WireOutput) -> @location(0) vec4<f32> {
              let selected = input.style % 2.0 >= 1.0;
              let valid = floor(input.style / 2.0) % 2.0 >= 1.0;
              let invalid = floor(input.style / 4.0) >= 1.0;
              let scaleEstimate = max(
                0.0001,
                input.coreHalfPixels / 2.0
              );
              let edgeDistance = abs(input.edgePixels);
              var result = vec4<f32>(0.0);
              result = overPremultiplied(
                result,
                vec3<f32>(0.0),
                0.10 * coverage(
                  edgeDistance,
                  7.0 * scaleEstimate
                )
              );
              result = overPremultiplied(
                result,
                vec3<f32>(0.0),
                0.20 * coverage(
                  edgeDistance,
                  5.0 * scaleEstimate
                )
              );
              result = overPremultiplied(
                result,
                vec3<f32>(0.0),
                0.72 * coverage(
                  edgeDistance,
                  4.0 * scaleEstimate
                )
              );
              if (selected || valid) {
                let glowHalf = select(6.5, 7.0, selected) * scaleEstimate;
                let glowAlpha = select(0.22, 0.06, invalid);
                result = overPremultiplied(
                  result,
                  input.color.rgb,
                  glowAlpha * coverage(
                    edgeDistance,
                    glowHalf
                  )
                );
              }
              let dashMask = select(
                1.0,
                0.0,
                input.dash > 0.5 && input.distance % 17.0 > 10.0
              );
              let coreHalf = select(2.0, 3.0, selected || valid) * scaleEstimate;
              result = overPremultiplied(
                result,
                input.color.rgb,
                input.color.a *
                  coverage(edgeDistance, coreHalf) *
                  dashMask
              );
              if (result.a <= 0.001) {
                discard;
              }
              return vec4<f32>(
                result.rgb / result.a,
                result.a
              );
            }
          `
        });

      const nodeModule =
        device.createShaderModule({
          label: window.RMLI18n.t("ui.literal.874ca39eb4de"),
          code: `
            struct RenderUniforms {
              resolution: vec2<f32>,
              pan: vec2<f32>,
              scale: f32,
              pixelRatio: f32,
              curveSteps: f32,
              padding: f32,
            };
            struct FloatData {
              values: array<f32>,
            };
            struct NodeOutput {
              @builtin(position) position: vec4<f32>,
              @location(0) local: vec2<f32>,
              @location(1) @interpolate(flat) size: vec2<f32>,
              @location(2) @interpolate(flat) configuration: f32,
              @location(3) @interpolate(flat) selected: f32,
            };
            @group(0) @binding(0)
            var<uniform> scene: RenderUniforms;
            @group(0) @binding(1)
            var<storage, read> nodes: FloatData;
            fn nodeValue(instance: u32, component: u32) -> f32 {
              return nodes.values[
                instance * ${FLOATS_PER_NODE_INSTANCE}u + component
              ];
            }
            @vertex
            fn vertexMain(
              @builtin(vertex_index) vertex: u32,
              @builtin(instance_index) instance: u32
            ) -> NodeOutput {
              let corner = vec2<f32>(
                f32(vertex % 2u),
                f32(vertex / 2u)
              );
              let origin = vec2<f32>(
                nodeValue(instance, 0u),
                nodeValue(instance, 1u)
              );
              let size = vec2<f32>(
                nodeValue(instance, 2u),
                nodeValue(instance, 3u)
              );
              let local = corner * size;
              let screenPosition =
                (origin + local) * scene.scale + scene.pan;
              let clip = vec2<f32>(
                screenPosition.x / scene.resolution.x * 2.0 - 1.0,
                1.0 - screenPosition.y / scene.resolution.y * 2.0
              );
              var output: NodeOutput;
              output.position = vec4<f32>(clip, 0.0, 1.0);
              output.local = local;
              output.size = size;
              output.configuration = nodeValue(instance, 4u);
              output.selected = nodeValue(instance, 5u);
              return output;
            }
            fn roundedDistance(
              point: vec2<f32>,
              size: vec2<f32>,
              radius: f32
            ) -> f32 {
              let q = abs(point - size * 0.5) -
                (size * 0.5 - vec2<f32>(radius));
              return length(max(q, vec2<f32>(0.0))) +
                min(max(q.x, q.y), 0.0) - radius;
            }
            @fragment
            fn fragmentMain(input: NodeOutput) -> @location(0) vec4<f32> {
              let distance = roundedDistance(
                input.local,
                input.size,
                10.0
              );
              let antialiasGraph =
                1.15 / max(scene.scale, 0.0001);
              let alpha = 1.0 - smoothstep(
                0.0,
                antialiasGraph,
                distance
              );
              if (alpha <= 0.001) {
                discard;
              }
              let header = input.local.y <= min(45.0, input.size.y);
              let body = select(
                vec3<f32>(0.0745, 0.0902, 0.1216),
                vec3<f32>(0.0627, 0.1098, 0.1529),
                input.configuration > 0.5
              );
              let headerMix = clamp(input.local.y / 45.0, 0.0, 1.0);
              let headerColor = mix(
                vec3<f32>(0.1333, 0.1686, 0.2118),
                vec3<f32>(0.0902, 0.1137, 0.1451),
                headerMix
              );
              var color = select(body, headerColor, header);
              let borderWidth = 1.0 / max(scene.scale, 0.0001);
              let border = select(
                select(
                  vec3<f32>(0.2039, 0.2549, 0.3098),
                  vec3<f32>(0.3451, 0.7490, 1.0),
                  input.configuration > 0.5
                ),
                vec3<f32>(0.4392, 0.8118, 1.0),
                input.selected > 0.5
              );
              let borderMask = 1.0 - smoothstep(
                borderWidth,
                borderWidth + antialiasGraph,
                abs(distance)
              );
              color = mix(color, border, borderMask);
              let dividerDistance = abs(input.local.y - 45.0);
              let divider = select(
                1.0 - smoothstep(
                  borderWidth,
                  borderWidth + antialiasGraph,
                  dividerDistance
                ),
                0.0,
                header
              );
              color = mix(
                color,
                vec3<f32>(0.1647, 0.2039, 0.2510),
                divider
              );
              return vec4<f32>(color, alpha * 0.99);
            }
          `
        });

      const blend = {
        color: {
          srcFactor: "src-alpha",
          dstFactor: "one-minus-src-alpha",
          operation: "add"
        },
        alpha: {
          srcFactor: "one",
          dstFactor: "one-minus-src-alpha",
          operation: "add"
        }
      };
      const computeDescriptor = {
          label: window.RMLI18n.t("ui.literal.d8f4b30e57a8"),
          layout: "auto",
          compute: {
            module: computeModule,
            entryPoint: "main"
          }
        };
      const gridDescriptor = {
          label: window.RMLI18n.t("ui.literal.0880ddfab2e9"),
          layout: "auto",
          vertex: {
            module: gridModule,
            entryPoint: "vertexMain"
          },
          fragment: {
            module: gridModule,
            entryPoint: "fragmentMain",
            targets: [{ format }]
          },
          primitive: { topology: "triangle-list" }
        };
      const wireDescriptor = {
          label: window.RMLI18n.t("ui.literal.4113397084e1"),
          layout: "auto",
          vertex: {
            module: wireModule,
            entryPoint: "vertexMain"
          },
          fragment: {
            module: wireModule,
            entryPoint: "fragmentMain",
            targets: [{ format, blend }]
          },
          primitive: { topology: "triangle-strip" }
        };
      const nodeDescriptor = {
          label: window.RMLI18n.t("ui.literal.5a266d519e16"),
          layout: "auto",
          vertex: {
            module: nodeModule,
            entryPoint: "vertexMain"
          },
          fragment: {
            module: nodeModule,
            entryPoint: "fragmentMain",
            targets: [{ format, blend }]
          },
          primitive: { topology: "triangle-strip" }
        };
      const createCompute = descriptor =>
        typeof device.createComputePipelineAsync ===
          "function"
          ? device.createComputePipelineAsync(
              descriptor
            )
          : Promise.resolve(
              device.createComputePipeline(
                descriptor
              )
            );
      const createRender = descriptor =>
        typeof device.createRenderPipelineAsync ===
          "function"
          ? device.createRenderPipelineAsync(
              descriptor
            )
          : Promise.resolve(
              device.createRenderPipeline(
                descriptor
              )
            );
      [
        this.gpuPipelines.compute,
        this.gpuPipelines.grid,
        this.gpuPipelines.wire,
        this.gpuPipelines.node
      ] = await Promise.all([
        createCompute(computeDescriptor),
        createRender(gridDescriptor),
        createRender(wireDescriptor),
        createRender(nodeDescriptor)
      ]);
    }

    ensureBuffer(name, requiredBytes, usage) {
      const size = Math.max(
        4,
        Math.ceil(requiredBytes / 4) * 4
      );
      if (
        this.gpuBuffers[name] &&
        this.gpuBufferSizes[name] >= size
      ) {
        return false;
      }
      this.gpuBuffers[name]?.destroy?.();
      this.gpuBuffers[name] =
        this.gpuDevice.createBuffer({
          label: `RML graph ${name}`,
          size: grownCapacity(
            this.gpuBufferSizes[name] || 0,
            size,
            256
          ),
          usage
        });
      this.gpuBufferSizes[name] =
        this.gpuBuffers[name].size;
      return true;
    }

    invalidateGpuCulling() {
      this.gpuCullDirty = true;
      this.gpuCullReady = false;
      this.gpuCullBounds = null;
      this.gpuCullScale = 0;
    }

    scheduleGpuSpatialIndexBuild(kind) {
      const isWire = kind === "wire";
      const records = isWire
        ? this.wireRecords
        : this.nodeRecords;
      const revision = isWire
        ? this.wireDataRevision
        : this.nodeDataRevision;
      const existing =
        this.gpuSpatialBuildTasks[kind];
      if (
        existing &&
        existing.records === records &&
        existing.revision === revision
      ) {
        return existing.promise;
      }
      existing?.finish?.(false);
      const task = {
        records,
        revision,
        position: 0,
        commitPosition: 0,
        indexComplete: false,
        index: new Map(),
        overflow: [],
        spatialKeys: isWire
          ? new Array(records.length)
          : null,
        workMilliseconds: 0
      };
      task.promise = new Promise((resolve, reject) => {
        task.finish = resolve;
        task.fail = reject;
      });
      task.promise.catch(() => {});
      this.gpuSpatialBuildTasks[kind] = task;
      this.stats.gpuSpatialIndexBuilding = true;

      const schedule = callback => {
        if (typeof globalThis.requestIdleCallback === "function") {
          globalThis.requestIdleCallback(callback);
          return;
        }
        globalThis.requestAnimationFrame(() => {
          callback(null);
        });
      };
      const runBatch = deadline => {
        try {
        if (
          this.disposed ||
          this.gpuSpatialBuildTasks[kind] !== task ||
          task.records !== (
            isWire
              ? this.wireRecords
              : this.nodeRecords
          ) ||
          task.revision !== (
            isWire
              ? this.wireDataRevision
              : this.nodeDataRevision
          ) ||
          (isWire
            ? !this.wireCullSpatialIndexDirty
            : !this.nodeSpatialIndexDirty)
        ) {
          if (
            this.gpuSpatialBuildTasks[kind] ===
            task
          ) {
            this.gpuSpatialBuildTasks[kind] = null;
          }
          this.stats.gpuSpatialIndexBuilding =
            Boolean(
              this.gpuSpatialBuildTasks.wire ||
              this.gpuSpatialBuildTasks.node
            );
          task.finish(false);
          return;
        }
        const started = performance.now();
        if (!task.indexComplete) {
          const batchEnd = Math.min(
            records.length,
            task.position + WEBGPU_INDEX_BATCH_SIZE
          );
          let processed = 0;
          while (
            task.position < batchEnd &&
            processed < 256
          ) {
            const record = records[task.position];
            if (isWire) {
              const range = cellRange(
                record.bounds,
                WIRE_CULL_CELL_SIZE
              );
              const columns =
                range.maximumX - range.minimumX + 1;
              const rows =
                range.maximumY - range.minimumY + 1;
              if (
                columns * rows >
                  MAX_WIRE_CULL_RECORD_CELLS
              ) {
                task.spatialKeys[task.position] = null;
                task.overflow.push(record);
              } else {
                task.spatialKeys[task.position] =
                  addToSpatialIndex(
                    task.index,
                    record.bounds,
                    WIRE_CULL_CELL_SIZE,
                    record
                  );
              }
            } else {
              addToSpatialIndex(
                task.index,
                record,
                NODE_CELL_SIZE,
                record,
                0,
                false
              );
            }
            task.position += 1;
            processed += 1;
          }
          task.workMilliseconds +=
            performance.now() - started;
          if (task.position < records.length) {
            schedule(runBatch);
            return;
          }
          task.indexComplete = true;
          schedule(runBatch);
          return;
        }
        const commitEnd = Math.min(
          records.length,
          task.commitPosition + WEBGPU_INDEX_BATCH_SIZE
        );
        let committed = 0;
        while (
          task.commitPosition < commitEnd &&
          committed < 256
        ) {
          const index = task.commitPosition;
          if (isWire) {
            records[index].spatialKeys = task.spatialKeys[index];
            records[index].spatialOverflow =
              task.spatialKeys[index] === null;
          }
          task.commitPosition += 1;
          committed += 1;
        }
        task.workMilliseconds +=
          performance.now() - started;
        if (task.commitPosition < records.length) {
          schedule(runBatch);
          return;
        }
        if (isWire) {
          this.wireCullSpatialIndex = task.index;
          this.wireCullOverflowRecords =
            task.overflow;
          this.wireCullSpatialIndexDirty = false;
          this.stats.wireCullIndexMilliseconds =
            task.workMilliseconds;
        } else {
          this.nodeSpatialIndex = task.index;
          this.nodeSpatialIndexDirty = false;
          this.stats.nodeIndexMilliseconds =
            task.workMilliseconds;
        }
        this.gpuSpatialBuildTasks[kind] = null;
        task.finish(true);
        this.stats.gpuSpatialIndexBuilding =
          Boolean(
            this.gpuSpatialBuildTasks.wire ||
            this.gpuSpatialBuildTasks.node
          );
        } catch (error) {
          if (this.gpuSpatialBuildTasks[kind] === task) this.gpuSpatialBuildTasks[kind] = null;
          this.stats.gpuSpatialIndexBuilding = Boolean(
            this.gpuSpatialBuildTasks.wire || this.gpuSpatialBuildTasks.node);
          task.fail(error);
        }
      };
      schedule(runBatch);
      return task.promise;
    }

    gpuWireCullPlan(bounds) {
      const total = this.wireRecords.length;
      if (total === 0) {
        return {
          mode: "empty",
          records: [],
          count: 0
        };
      }
      if (
        total < WEBGPU_WORKGROUP_SIZE * 4 ||
        spatialQueryCellCount(
          bounds,
          WIRE_CULL_CELL_SIZE
        ) > MAX_CULL_QUERY_CELLS
      ) {
        return {
          mode: "full",
          records: null,
          count: total
        };
      }
      if (
        this.wireCullSpatialIndexDirty &&
        total >= WEBGPU_ASYNC_INDEX_THRESHOLD
      ) {
        this.scheduleGpuSpatialIndexBuild("wire");
        return {
          mode: "full",
          records: null,
          count: total
        };
      }
      this.buildWireCullSpatialIndex();
      const records = spatialRecordsInBounds(
        this.wireCullSpatialIndex,
        this.wireRecords,
        bounds,
        WIRE_CULL_CELL_SIZE,
        record => record.hidden !== true,
        this.wireCullOverflowRecords
      );
      return {
        mode: "tiles",
        records,
        count: records.length
      };
    }

    gpuNodeCullPlan(bounds) {
      const total = this.nodeRecords.length;
      if (total === 0) {
        return {
          mode: "empty",
          records: [],
          count: 0
        };
      }
      if (
        this.nodeExcludedIds.size === 0 &&
        (
          total < WEBGPU_WORKGROUP_SIZE * 4 ||
          spatialQueryCellCount(
            bounds,
            NODE_CELL_SIZE
          ) > MAX_CULL_QUERY_CELLS
        )
      ) {
        return {
          mode: "full",
          records: null,
          count: total
        };
      }
      if (
        this.nodeSpatialIndexDirty &&
        total >= WEBGPU_ASYNC_INDEX_THRESHOLD
      ) {
        this.scheduleGpuSpatialIndexBuild("node");
        if (this.nodeExcludedIds.size === 0) {
          return {
            mode: "full",
            records: null,
            count: total
          };
        }
        const records = this.nodeRecords.filter(
          record =>
            !this.nodeExcludedIds.has(
              record.nodeId
            )
        );
        return {
          mode: "tiles",
          records,
          count: records.length
        };
      }
      this.buildNodeSpatialIndex();
      const records = spatialRecordsInBounds(
        this.nodeSpatialIndex,
        this.nodeRecords,
        bounds,
        NODE_CELL_SIZE,
        record =>
          !this.nodeExcludedIds.has(
            record.nodeId
          )
      );
      return {
        mode: "tiles",
        records,
        count: records.length
      };
    }

    uploadGpuCandidateIndices(
      name,
      records
    ) {
      if (!records || records.length === 0) {
        return;
      }
      const property = name === "wire"
        ? "wireCandidateData"
        : "nodeCandidateData";
      if (
        this[property].length < records.length
      ) {
        this[property] = new Uint32Array(
          grownCapacity(
            this[property].length,
            records.length
          )
        );
      }
      const data = this[property];
      for (
        let index = 0;
        index < records.length;
        index += 1
      ) {
        data[index] = records[index].order;
      }
      this.gpuDevice.queue.writeBuffer(
        this.gpuBuffers[
          name === "wire"
            ? "wireCandidates"
            : "nodeCandidates"
        ],
        0,
        data.subarray(0, records.length)
      );
    }

    prepareGpuCulling(bounds) {
      const started = performance.now();
      const wirePlan =
        this.gpuWireCullPlan(bounds);
      const nodePlan =
        this.gpuNodeCullPlan(bounds);
      const curveRecords = wirePlan.records ||
        (
          wirePlan.count <=
            WEBGPU_WORKGROUP_SIZE * 16
            ? this.wireRecords
            : null
        );
      this.gpuCandidateMaximumCurveLength =
        curveRecords
          ? maximumCurveControlPolygonLength(
              curveRecords
            )
          : wirePlan.count > 0
            ? this.maximumWireCurveLength
            : 0;
      this.uploadGpuCandidateIndices(
        "wire",
        wirePlan.records
      );
      this.uploadGpuCandidateIndices(
        "node",
        nodePlan.records
      );
      this.cullUniformFloats[0] = bounds.left;
      this.cullUniformFloats[1] = bounds.top;
      this.cullUniformFloats[2] = bounds.right;
      this.cullUniformFloats[3] = bounds.bottom;
      this.cullUniformIntegers[0] =
        wirePlan.count;
      this.cullUniformIntegers[1] =
        nodePlan.count;
      this.cullUniformIntegers[2] =
        wirePlan.mode === "tiles" ? 1 : 0;
      this.cullUniformIntegers[3] =
        nodePlan.mode === "tiles" ? 1 : 0;
      this.gpuDevice.queue.writeBuffer(
        this.gpuBuffers.cullUniform,
        0,
        this.cullUniformData
      );
      this.gpuWireCandidateCount =
        wirePlan.count;
      this.gpuNodeCandidateCount =
        nodePlan.count;
      this.gpuWireCandidateMode =
        wirePlan.mode;
      this.gpuNodeCandidateMode =
        nodePlan.mode;
      this.stats.gpuWireCandidates =
        wirePlan.count;
      this.stats.gpuNodeCandidates =
        nodePlan.count;
      this.stats.gpuWireCandidateMode =
        wirePlan.mode;
      this.stats.gpuNodeCandidateMode =
        nodePlan.mode;
      this.stats.gpuLastCullMilliseconds =
        performance.now() - started;
      return Math.max(
        wirePlan.count,
        nodePlan.count
      );
    }

    ensureWebGpuBuffers() {
      const storageCopy =
        GPUBufferUsage.STORAGE |
        GPUBufferUsage.COPY_DST;
      let changed = false;
      changed = this.ensureBuffer(
        "renderUniform",
        32,
        GPUBufferUsage.UNIFORM |
          GPUBufferUsage.COPY_DST
      ) || changed;
      changed = this.ensureBuffer(
        "cullUniform",
        32,
        GPUBufferUsage.UNIFORM |
          GPUBufferUsage.COPY_DST
      ) || changed;
      changed = this.ensureBuffer(
        "wireMaster",
        this.wireInstanceCapacity *
          FLOATS_PER_WIRE_INSTANCE * 4,
        storageCopy
      ) || changed;
      changed = this.ensureBuffer(
        "wireCandidates",
        this.wireInstanceCapacity * 4,
        storageCopy
      ) || changed;
      changed = this.ensureBuffer(
        "wireVisible",
        this.wireInstanceCapacity *
          FLOATS_PER_WIRE_INSTANCE * 4,
        GPUBufferUsage.STORAGE
      ) || changed;
      changed = this.ensureBuffer(
        "wireIndirect",
        16,
        GPUBufferUsage.STORAGE |
          GPUBufferUsage.INDIRECT |
          GPUBufferUsage.COPY_DST
      ) || changed;
      changed = this.ensureBuffer(
        "nodeMaster",
        this.nodeInstanceCapacity *
          FLOATS_PER_NODE_INSTANCE * 4,
        storageCopy
      ) || changed;
      changed = this.ensureBuffer(
        "nodeCandidates",
        this.nodeInstanceCapacity * 4,
        storageCopy
      ) || changed;
      changed = this.ensureBuffer(
        "nodeVisible",
        this.nodeInstanceCapacity *
          FLOATS_PER_NODE_INSTANCE * 4,
        GPUBufferUsage.STORAGE
      ) || changed;
      changed = this.ensureBuffer(
        "nodeIndirect",
        16,
        GPUBufferUsage.STORAGE |
          GPUBufferUsage.INDIRECT |
          GPUBufferUsage.COPY_DST
      ) || changed;
      changed = this.ensureBuffer(
        "preview",
        FLOATS_PER_WIRE_INSTANCE * 4,
        storageCopy
      ) || changed;
      if (changed) {
        this.invalidateGpuCulling();
        this.createWebGpuBindGroups();
        this.gpuDevice.queue.writeBuffer(
          this.gpuBuffers.wireIndirect,
          0,
          this.wireIndirectData
        );
        this.gpuDevice.queue.writeBuffer(
          this.gpuBuffers.nodeIndirect,
          0,
          this.nodeIndirectData
        );
      }
    }

    createWebGpuBindGroups() {
      const device = this.gpuDevice;
      const buffers = this.gpuBuffers;
      if (
        !buffers.renderUniform ||
        !this.gpuPipelines.compute
      ) {
        return;
      }
      this.gpuBindGroups.compute =
        device.createBindGroup({
          layout:
            this.gpuPipelines.compute
              .getBindGroupLayout(0),
          entries: [
            [0, buffers.cullUniform],
            [1, buffers.wireMaster],
            [2, buffers.wireVisible],
            [3, buffers.wireIndirect],
            [4, buffers.nodeMaster],
            [5, buffers.nodeVisible],
            [6, buffers.nodeIndirect],
            [7, buffers.wireCandidates],
            [8, buffers.nodeCandidates]
          ].map(([binding, buffer]) => ({
            binding,
            resource: { buffer }
          }))
        });
      const renderGroup = (
        pipeline,
        dataBuffer
      ) => device.createBindGroup({
        layout:
          pipeline.getBindGroupLayout(0),
        entries: [
          {
            binding: 0,
            resource: {
              buffer: buffers.renderUniform
            }
          },
          ...(dataBuffer
            ? [{
                binding: 1,
                resource: {
                  buffer: dataBuffer
                }
              }]
            : [])
        ]
      });
      this.gpuBindGroups.grid =
        renderGroup(
          this.gpuPipelines.grid,
          null
        );
      this.gpuBindGroups.wire =
        renderGroup(
          this.gpuPipelines.wire,
          buffers.wireVisible
        );
      this.gpuBindGroups.wireMaster =
        renderGroup(
          this.gpuPipelines.wire,
          buffers.wireMaster
        );
      this.gpuBindGroups.preview =
        renderGroup(
          this.gpuPipelines.wire,
          buffers.preview
        );
      this.gpuBindGroups.node =
        renderGroup(
          this.gpuPipelines.node,
          buffers.nodeVisible
        );
    }

    rebuildWireBuffers() {
      super.rebuildWireBuffers();
      if (!this.gpuResourcesReady) {
        return;
      }
      this.ensureWebGpuBuffers();
      const count = this.wireRecords.length;
      if (count > 0) {
        this.gpuDevice.queue.writeBuffer(
          this.gpuBuffers.wireMaster,
          0,
          this.wireInstanceData.subarray(
            0,
            count * FLOATS_PER_WIRE_INSTANCE
          )
        );
      }
      this.invalidateGpuCulling();
    }

    computeWireLength(
      curve,
      previous,
      geometryReused
    ) {
      return geometryReused
        ? previous.length
        : approximateCubicLength(
            curve,
            12
          );
    }

    rebuildNodeBuffers() {
      super.rebuildNodeBuffers();
      if (!this.gpuResourcesReady) {
        return;
      }
      this.ensureWebGpuBuffers();
      const count = this.nodeRecords.length;
      if (count > 0) {
        this.gpuDevice.queue.writeBuffer(
          this.gpuBuffers.nodeMaster,
          0,
          this.nodeInstanceData.subarray(
            0,
            count * FLOATS_PER_NODE_INSTANCE
          )
        );
      }
      this.invalidateGpuCulling();
    }

    uploadWireMutation(previousMaster) {
      if (!this.gpuResourcesReady) {
        return;
      }
      this.ensureWebGpuBuffers();
      const activeFloatCount =
        this.wireRecords.length *
        FLOATS_PER_WIRE_INSTANCE;
      if (
        this.gpuBuffers.wireMaster !==
          previousMaster
      ) {
        if (activeFloatCount > 0) {
          this.gpuDevice.queue.writeBuffer(
            this.gpuBuffers.wireMaster,
            0,
            this.wireInstanceData.subarray(
              0,
              activeFloatCount
            )
          );
          this.stats.visibleWireUploadPasses += 1;
          this.stats.visibleWireUploadBytes +=
            activeFloatCount *
            Float32Array.BYTES_PER_ELEMENT;
        }
      } else {
        this.writeWireDataRanges(
          this.gpuBuffers.wireMaster,
          this.lastWireUpdateIndices || []
        );
      }
      this.invalidateGpuCulling();
    }

    writeWireDataRanges(
      buffer,
      indices,
      data = this.wireInstanceData
    ) {
      if (!buffer) return false;
      const ordered = [
        ...new Set(indices || [])
      ].filter(Number.isSafeInteger).sort(
        (left, right) => left - right
      );
      if (ordered.length === 0) return true;
      let rangeStart = ordered[0];
      let rangeEnd = rangeStart + 1;
      const uploadRange = () => {
        const dataStart =
          rangeStart * FLOATS_PER_WIRE_INSTANCE;
        const dataEnd =
          rangeEnd * FLOATS_PER_WIRE_INSTANCE;
        this.gpuDevice.queue.writeBuffer(
          buffer,
          dataStart *
            Float32Array.BYTES_PER_ELEMENT,
          data.subarray(dataStart, dataEnd)
        );
        this.stats.visibleWireUploadPasses += 1;
        this.stats.visibleWireUploadBytes +=
          (dataEnd - dataStart) *
          Float32Array.BYTES_PER_ELEMENT;
      };
      for (
        let offset = 1;
        offset < ordered.length;
        offset += 1
      ) {
        const next = ordered[offset];
        if (next <= rangeEnd) {
          rangeEnd = Math.max(
            rangeEnd,
            next + 1
          );
          continue;
        }
        uploadRange();
        rangeStart = next;
        rangeEnd = next + 1;
      }
      uploadRange();
      return true;
    }

    uploadRetainedWireUpdateRange(
      previousMaster,
      { buffersReady = false } = {}
    ) {
      if (!buffersReady) {
        this.ensureWebGpuBuffers();
      }
      const activeFloatCount =
        this.wireRecords.length *
        FLOATS_PER_WIRE_INSTANCE;
      if (
        this.gpuBuffers.wireMaster !==
          previousMaster
      ) {
        if (activeFloatCount > 0) {
          this.gpuDevice.queue.writeBuffer(
            this.gpuBuffers.wireMaster,
            0,
            this.wireInstanceData.subarray(
              0,
              activeFloatCount
            )
          );
          this.stats.visibleWireUploadPasses += 1;
          this.stats.visibleWireUploadBytes +=
            activeFloatCount *
            Float32Array.BYTES_PER_ELEMENT;
        }
      } else {
        this.writeWireDataRanges(
          this.gpuBuffers.wireMaster,
          this.lastWireUpdateRange?.indices || []
        );
      }
      this.invalidateGpuCulling();
      return true;
    }

    captureRetainedWireMutationState(
      segments
    ) {
      const saved = [];
      const indices = [];
      for (const segment of segments || []) {
        const index =
          this.wireRecordIndexByKey.get(
            this.wireRecordKey(segment)
          );
        if (!Number.isSafeInteger(index)) {
          return null;
        }
        indices.push(index);
        saved.push({
          index,
          segment: this.scene.segments[index],
          record: this.wireRecords[index],
          data: this.wireInstanceData.slice(
            index * FLOATS_PER_WIRE_INSTANCE,
            (index + 1) *
              FLOATS_PER_WIRE_INSTANCE
          )
        });
      }
      return {
        saved,
        indices,
        wireDataRevision: this.wireDataRevision,
        visibleWireSelectionDirty:
          this.visibleWireSelectionDirty,
        lastWireUpdateIndices:
          this.lastWireUpdateIndices,
        lastWireUpdateRange:
          this.lastWireUpdateRange,
        maximumWireCurveLength:
          this.maximumWireCurveLength,
        wireCullSpatialIndexDirty:
          this.wireCullSpatialIndexDirty,
        stats: { ...this.stats },
        frame: this.frame
      };
    }

    restoreRetainedWireMutationState(snapshot) {
      if (!snapshot) return false;
      try {
        if (
          this.frame &&
          this.frame !== snapshot.frame
        ) {
          cancelAnimationFrame(this.frame);
        }
        for (const saved of snapshot.saved) {
          const current =
            this.wireRecords[saved.index];
          if (
            snapshot.wireCullSpatialIndexDirty !==
              true &&
            current &&
            current !== saved.record
          ) {
            this.removeWireCullRecord(current);
            this.addWireCullRecord(saved.record);
          }
          this.wireRecords[saved.index] =
            saved.record;
          this.scene.segments[saved.index] =
            saved.segment;
          this.wireInstanceData.set(
            saved.data,
            saved.index *
              FLOATS_PER_WIRE_INSTANCE
          );
        }
        this.wireDataRevision =
          snapshot.wireDataRevision;
        this.visibleWireSelectionDirty =
          snapshot.visibleWireSelectionDirty;
        this.lastWireUpdateIndices =
          snapshot.lastWireUpdateIndices;
        this.lastWireUpdateRange =
          snapshot.lastWireUpdateRange;
        this.maximumWireCurveLength =
          snapshot.maximumWireCurveLength;
        this.wireCullSpatialIndexDirty =
          snapshot.wireCullSpatialIndexDirty;
        for (const key of Object.keys(this.stats)) {
          if (!(key in snapshot.stats)) {
            delete this.stats[key];
          }
        }
        Object.assign(this.stats, snapshot.stats);
        this.frame = snapshot.frame;
        return true;
      } catch {
        this.wireCullSpatialIndexDirty = true;
        this.wireCullSpatialIndex.clear();
        this.wireCullOverflowRecords.length = 0;
        return false;
      }
    }

    uploadNodeMutation(previousMaster) {
      if (!this.gpuResourcesReady) {
        return;
      }
      this.ensureWebGpuBuffers();
      const activeFloatCount =
        this.nodeRecords.length *
        FLOATS_PER_NODE_INSTANCE;
      if (
        this.gpuBuffers.nodeMaster !==
          previousMaster
      ) {
        if (activeFloatCount > 0) {
          this.gpuDevice.queue.writeBuffer(
            this.gpuBuffers.nodeMaster,
            0,
            this.nodeInstanceData.subarray(
              0,
              activeFloatCount
            )
          );
        }
      } else {
        for (const index of [
          ...new Set(
            this.lastNodeUpdateIndices || []
          )
        ]) {
          const offset =
            index * FLOATS_PER_NODE_INSTANCE;
          this.gpuDevice.queue.writeBuffer(
            this.gpuBuffers.nodeMaster,
            offset * 4,
            this.nodeInstanceData.subarray(
              offset,
              offset + FLOATS_PER_NODE_INSTANCE
            )
          );
        }
      }
      this.invalidateGpuCulling();
    }

    appendSegments(segments = []) {
      const previousMaster =
        this.gpuBuffers.wireMaster;
      const changed =
        super.appendSegments(segments);
      if (!changed) {
        return false;
      }
      this.uploadWireMutation(previousMaster);
      return true;
    }

    updateOrAppendSegments(segments = []) {
      const previousMaster =
        this.gpuBuffers.wireMaster;
      const changed =
        super.updateOrAppendSegments(
          segments
        );
      if (!changed) {
        return false;
      }
      this.uploadWireMutation(previousMaster);
      return true;
    }

    appendNodes(nodes = []) {
      const previousMaster =
        this.gpuBuffers.nodeMaster;
      const changed =
        super.appendNodes(nodes);
      if (!changed) {
        return false;
      }
      this.uploadNodeMutation(previousMaster);
      return true;
    }

    removeNodes(nodeIds = []) {
      const previousMaster =
        this.gpuBuffers.nodeMaster;
      const removed =
        super.removeNodes(nodeIds);
      if (!removed) {
        return 0;
      }
      this.uploadNodeMutation(previousMaster);
      return removed;
    }

    updateRetainedSegments(
      segments = [],
      options = {}
    ) {
      try {

        this.ensureWebGpuBuffers();
      } catch (error) {
        this.handleGpuOperationException(
          error,
          "WebGPU retained wire preflight"
        );
        return false;
      }
      const previousMaster =
        this.gpuBuffers.wireMaster;
      const snapshot =
        this.captureRetainedWireMutationState(
          segments
        );
      if (!snapshot) return false;
      try {
        const updated =
          super.updateRetainedSegments(
            segments,
            options
          );
        if (!updated) return false;
        return this.uploadRetainedWireUpdateRange(
          previousMaster,
          { buffersReady: true }
        );
      } catch (error) {
        const failedIndices =
          this.lastWireUpdateRange?.indices ||
          snapshot.indices;
        const restored =
          this.restoreRetainedWireMutationState(
            snapshot
          );
        if (restored) {
          try {
            this.writeWireDataRanges(
              this.gpuBuffers.wireMaster,
              failedIndices
            );
          } catch {

          }
        }
        this.handleGpuOperationException(
          error,
          restored
            ? "WebGPU retained wire update (rolled back)"
            : "WebGPU retained wire update rollback"
        );
        return false;
      }
    }

    updateSegments(
      segments = [],
      options = {}
    ) {
      return super.updateSegments(
        segments,
        options
      );
    }

    updateNodes(nodes = []) {
      const indices = nodes.map(node =>
        this.nodeRecordIndexById.get(
          node?.nodeId
        )
      );
      const updated = super.updateNodes(nodes);
      if (!updated) {
        return false;
      }
      for (const index of indices) {
        const offset =
          index * FLOATS_PER_NODE_INSTANCE;
        this.gpuDevice.queue.writeBuffer(
          this.gpuBuffers.nodeMaster,
          offset * 4,
          this.nodeInstanceData.subarray(
            offset,
            offset + FLOATS_PER_NODE_INSTANCE
          )
        );
      }
      this.invalidateGpuCulling();
      return true;
    }

    hideConnections(connectionIds = []) {
      const ids = new Set(
        Array.isArray(connectionIds) ||
        connectionIds instanceof Set
          ? connectionIds
          : [connectionIds]
      );
      const indices = [];
      for (
        let index = 0;
        index < this.wireRecords.length;
        index += 1
      ) {
        if (
          ids.has(
            this.wireRecords[index]
              .connectionId
          )
        ) {
          indices.push(index);
        }
      }
      const hidden =
        super.hideConnections(connectionIds);
      if (!hidden) {
        return hidden;
      }
      for (const index of indices) {
        const offset =
          index * FLOATS_PER_WIRE_INSTANCE;
        this.gpuDevice.queue.writeBuffer(
          this.gpuBuffers.wireMaster,
          offset * 4,
          this.wireInstanceData.subarray(
            offset,
            offset + FLOATS_PER_WIRE_INSTANCE
          )
        );
      }
      this.invalidateGpuCulling();
      return hidden;
    }

    setNodeExclusions(nodeIds = []) {
      const changed =
        super.setNodeExclusions(nodeIds);
      if (!changed) {
        return false;
      }
      this.invalidateGpuCulling();
      return true;
    }

    setPreview(segment = null) {
      this.previewSegment =
        segment && typeof segment === "object"
          ? segment
          : null;
      if (!this.previewSegment) {
        this.previewInstanceCount = 0;
        this.stats.previewInstances = 0;
        this.scheduleDraw();
        return true;
      }
      const record = this.prepareWireRecord(
        this.previewSegment
      );
      record.selected = true;
      record.length = approximateCubicLength(
        record.curve,
        12
      );
      this.writeWireLayerData(
        record,
        this.previewInstanceData,
        0
      );
      this.gpuDevice.queue.writeBuffer(
        this.gpuBuffers.preview,
        0,
        this.previewInstanceData
      );
      this.previewInstanceCount = 1;
      this.stats.previewInstances = 1;
      this.scheduleDraw();
      return true;
    }

    draw() {
      if (
        !this.available ||
        !this.gpuResourcesReady ||
        this.contextLost ||
        !this.viewport ||
        this.disposed
      ) {
        return false;
      }
      this.resize();
      const started = performance.now();
      const device = this.gpuDevice;
      const viewportBounds = this.viewportGraphBounds(
        WIRE_CULL_MARGIN_PIXELS
      );
      const scaleReuseRatio =
        Math.max(
          this.camera.scale,
          this.gpuCullScale || this.camera.scale
        ) /
        Math.max(
          0.0001,
          Math.min(
            this.camera.scale,
            this.gpuCullScale || this.camera.scale
          )
        );
      const needsCull =
        this.gpuCullDirty ||
        !this.gpuCullReady ||
        scaleReuseRatio >=
          GPU_CULL_SCALE_REUSE_RATIO ||
        !containsBounds(
          this.gpuCullBounds,
          viewportBounds
        );
      let cullBounds = null;
      let maximumCount = 0;
      if (needsCull) {
        cullBounds =
          this.viewportGraphBounds(
            GPU_CULL_OVERSCAN_PIXELS
          );
        maximumCount =
          this.prepareGpuCulling(cullBounds);
      }
      const curveSteps = curveStepsForPresentation(
        this.camera.scale,
        this.presentationDetailTier
      );
      if (curveSteps !== this.activeCurveSteps) {
        this.activeCurveSteps = curveSteps;
        this.wireIndirectData[0] =
          (curveSteps + 1) * 2;
        device.queue.writeBuffer(
          this.gpuBuffers.wireIndirect,
          0,
          this.wireIndirectData.subarray(0, 1)
        );
      }
      this.stats.curveSteps = curveSteps;
      this.renderUniformData[0] = this.cssWidth;
      this.renderUniformData[1] = this.cssHeight;
      this.renderUniformData[2] = this.camera.x;
      this.renderUniformData[3] = this.camera.y;
      this.renderUniformData[4] = this.camera.scale;
      this.renderUniformData[5] = this.pixelRatio;
      this.renderUniformData[6] = curveSteps;
      device.queue.writeBuffer(
        this.gpuBuffers.renderUniform,
        0,
        this.renderUniformData
      );
      const encoder =
        device.createCommandEncoder({
          label: window.RMLI18n.t("ui.literal.ddfc6bd256a2")
        });
      if (needsCull) {
        encoder.clearBuffer(
          this.gpuBuffers.wireIndirect,
          4,
          4
        );
        encoder.clearBuffer(
          this.gpuBuffers.nodeIndirect,
          4,
          4
        );
        if (maximumCount > 0) {
          const compute =
            encoder.beginComputePass({
              label: window.RMLI18n.t("ui.literal.ae82a2262f5a")
            });
          compute.setPipeline(
            this.gpuPipelines.compute
          );
          compute.setBindGroup(
            0,
            this.gpuBindGroups.compute
          );
          compute.dispatchWorkgroups(
            Math.ceil(
              maximumCount /
                WEBGPU_WORKGROUP_SIZE
            )
          );
          compute.end();
        }
        this.gpuCullBounds = cullBounds;
        this.gpuCullScale = this.camera.scale;
        this.gpuCullDirty = false;
        this.gpuCullReady = true;
        this.stats.gpuCullPasses += 1;
      } else {
        this.stats.gpuCullReusedFrames += 1;
      }

      const render = encoder.beginRenderPass({
        label: window.RMLI18n.t("ui.literal.cb0c4b66c63b"),
        colorAttachments: [{
          view:
            this.gpuContext
              .getCurrentTexture()
              .createView(),
          clearValue: {
            r: 0.0314,
            g: 0.0392,
            b: 0.0627,
            a: 1
          },
          loadOp: "clear",
          storeOp: "store"
        }]
      });
      let drawCalls = 0;
      render.setPipeline(
        this.gpuPipelines.grid
      );
      render.setBindGroup(
        0,
        this.gpuBindGroups.grid
      );
      render.draw(3);
      drawCalls += 1;
      if (this.wireRecords.length > 0) {
        render.setPipeline(
          this.gpuPipelines.wire
        );
        render.setBindGroup(
          0,
          this.gpuBindGroups.wireMaster
        );
        render.draw(
          (curveSteps + 1) * 2,
          this.wireRecords.length
        );
        drawCalls += 1;
      }
      if (this.previewInstanceCount > 0) {
        render.setPipeline(
          this.gpuPipelines.wire
        );
        render.setBindGroup(
          0,
          this.gpuBindGroups.preview
        );
        render.draw(
          (curveSteps + 1) * 2,
          1
        );
        drawCalls += 1;
      }
      if (this.nodeRecords.length > 0) {
        render.setPipeline(
          this.gpuPipelines.node
        );
        render.setBindGroup(
          0,
          this.gpuBindGroups.node
        );
        render.drawIndirect(
          this.gpuBuffers.nodeIndirect,
          0
        );
        drawCalls += 1;
      }
      render.end();
      device.queue.submit([encoder.finish()]);

      this.stats.drawCalls = drawCalls;
      this.stats.wireInstances = null;
      this.stats.nodeInstances = null;
      this.stats.visibleSegments = null;
      this.stats.visibleNodes = null;
      this.stats.culledSegments = null;
      this.stats.culledNodes = null;
      this.stats.gpuSubmittedSegments =
        this.wireRecords.length;
      this.stats.gpuSubmittedNodes =
        this.gpuNodeCandidateCount;
      this.stats.gpuMasterSegments =
        this.wireRecords.length;
      this.stats.gpuMasterNodes =
        this.nodeRecords.length;
      this.stats.gpuCullReused = !needsCull;
      const elapsed = performance.now() - started;
      this.drawSamples += 1;
      this.stats.lastDrawMilliseconds = elapsed;
      this.stats.maximumDrawMilliseconds = Math.max(
        this.stats.maximumDrawMilliseconds,
        elapsed
      );
      this.stats.averageDrawMilliseconds +=
        (elapsed - this.stats.averageDrawMilliseconds) /
        this.drawSamples;
      this.drawLabelOverlay();
      return true;
    }

    async whenSceneReady() {
      const viewport = this.viewport;
      while (!this.disposed && this.available && this.viewport === viewport && viewport) {
        const wireRevision = this.wireDataRevision;
        const nodeRevision = this.nodeDataRevision;
        const work = [];
        if (this.wireCullSpatialIndexDirty) {
          if (this.wireRecords.length >= WEBGPU_ASYNC_INDEX_THRESHOLD) {
            work.push(this.scheduleGpuSpatialIndexBuild("wire"));
          } else { this.buildWireCullSpatialIndex(); }
        }
        if (this.nodeSpatialIndexDirty) {
          if (this.nodeRecords.length >= WEBGPU_ASYNC_INDEX_THRESHOLD) {
            work.push(this.scheduleGpuSpatialIndexBuild("node"));
          } else { this.buildNodeSpatialIndex(); }
        }
        await Promise.all(work);
        if (this.disposed || !this.available || this.viewport !== viewport) return false;
        if (wireRevision !== this.wireDataRevision || nodeRevision !== this.nodeDataRevision) continue;
        this.invalidateGpuCulling();
        this.drawNow();
        const submitted =
          await this.whenSubmittedWorkDone();
        if (submitted === false) {
          return false;
        }
        if (wireRevision === this.wireDataRevision && nodeRevision === this.nodeDataRevision &&
            !this.wireCullSpatialIndexDirty && !this.nodeSpatialIndexDirty) {
          clearRendererBackendSubmissionFailure(
            this.backendKind
          );
          return true;
        }
      }
      return false;
    }

    whenSubmittedWorkDone() {
      const queue = this.gpuDevice?.queue;
      if (
        typeof queue?.onSubmittedWorkDone !==
          "function"
      ) {
        return Promise.resolve(true);
      }
      return this.waitForSubmissionSettlement(
        () => queue.onSubmittedWorkDone()
      );
    }

    clearScene() {
      for (const task of Object.values(this.gpuSpatialBuildTasks || {})) task?.finish?.(false);
      this.gpuSpatialBuildTasks = { wire: null, node: null };
      super.clearScene();
      this.invalidateGpuCulling();
      this.gpuWireCandidateCount = 0;
      this.gpuNodeCandidateCount = 0;
      this.gpuWireCandidateMode = "empty";
      this.gpuNodeCandidateMode = "empty";
      this.gpuCandidateMaximumCurveLength = 0;
      if (
        this.gpuResourcesReady &&
        this.gpuBuffers.wireIndirect
      ) {
        this.gpuDevice.queue.writeBuffer(
          this.gpuBuffers.wireIndirect,
          0,
          this.wireIndirectData
        );
        this.gpuDevice.queue.writeBuffer(
          this.gpuBuffers.nodeIndirect,
          0,
          this.nodeIndirectData
        );
      }
    }

    deleteGpuResources() {
      if (this.gpuBuffers) {
        for (const buffer of
          Object.values(this.gpuBuffers)) {
          buffer?.destroy?.();
        }
      }
      this.gpuBuffers = Object.create(null);
      this.gpuBufferSizes = Object.create(null);
      this.gpuBindGroups = Object.create(null);
      this.gpuResourcesReady = false;
      for (const task of Object.values(this.gpuSpatialBuildTasks || {})) task?.finish?.(false);
      this.gpuSpatialBuildTasks = {
        wire: null,
        node: null
      };
      this.stats.gpuSpatialIndexBuilding = false;
      this.invalidateGpuCulling();
    }
  }

  function guardRendererGpuOperations(
    RendererClass,
    operationNames
  ) {
    for (const operation of operationNames) {
      const original =
        RendererClass.prototype[operation];
      if (
        typeof original !== "function" ||
        original._rmlRecoveryGuard === true
      ) {
        continue;
      }
      const guarded = function (...args) {
        try {
          const result = original.apply(
            this,
            args
          );
          if (
            result &&
            typeof result.then === "function"
          ) {
            return Promise.resolve(result).catch(
              error =>
                this.handleGpuOperationException(
                  error,
                  operation
                )
            );
          }
          return result;
        } catch (error) {
          return this.handleGpuOperationException(
            error,
            operation
          );
        }
      };
      guarded._rmlRecoveryGuard = true;
      RendererClass.prototype[operation] =
        guarded;
    }
  }

  guardRendererGpuOperations(
    GraphHybridRenderer,
    [
      "resize", "setScene", "setNodes", "updateNodes", "removeNodes",
      "setPreview", "uploadVisibleWireInstances", "uploadVisibleNodeInstances",
      "rebuildWireBuffers", "updateSegments", "updateWireEndpoints", "hideConnections",
      "rebuildNodeBuffers", "draw", "whenSceneReady", "whenSubmittedWorkDone",
      "clearScene"
    ]
  );
  guardRendererGpuOperations(
    GraphWebGpuRenderer,
    [
      "initializeWebGpu", "createWebGpuPipelines", "ensureBuffer",
      "scheduleGpuSpatialIndexBuild", "uploadGpuCandidateIndices",
      "prepareGpuCulling", "ensureWebGpuBuffers", "createWebGpuBindGroups",
      "rebuildWireBuffers", "rebuildNodeBuffers", "updateRetainedSegments",
      "updateSegments", "updateNodes",
      "removeNodes", "hideConnections", "setPreview", "draw", "whenSceneReady",
      "whenSubmittedWorkDone", "clearScene"
    ]
  );

  function rendererBackendStatus() {
    return Object.freeze({
      preference: rendererBackendPreference,
      active: activeRendererBackend,
      webGpuAvailable: Boolean(
        webGpuRuntime.device
      ),
      webGpuInitializationError:
        webGpuRuntime.error || null
    });
  }

  function setRendererBackend(
    value,
    reload = true
  ) {
    const normalized =
      normalizeRendererBackend(value);
    if (!normalized) {
      throw new TypeError(
        "Unknown graph renderer backend. Use auto, wgsl, glsl, canvas2d or svg."
      );
    }
    rendererBackendPreference = normalized;
    persistRendererBackend(normalized);
    console.info(
      `[RML Graph] Renderer backend set to ${normalized}.`
    );
    if (
      reload !== false &&
      typeof window.location?.reload ===
        "function"
    ) {
      window.location.reload();
    }
    return rendererBackendStatus();
  }

  Object.defineProperty(
    window,
    "RMLGraphHybridRenderer",
    {
      value: Object.freeze({
        version: VERSION,
        ready: webGpuRuntime.ready,
        getBackend: rendererBackendStatus,
        setBackend: setRendererBackend,
        create(options) {
          if (
            rendererBackendPreference ===
              "canvas2d"
          ) {
            const renderer =
              new GraphCanvas2DRenderer(options);
            activeRendererBackend =
              renderer.available
                ? "canvas2d"
                : "svg-fallback";
            return renderer;
          }
          if (
            rendererBackendPreference !== "glsl" &&
            rendererBackendPreference !== "canvas2d" &&
            rendererBackendPreference !== "svg" &&
            !rendererBackendTemporarilyUnavailable("webgpu-wgsl") &&
            webGpuRuntime.device
          ) {
            const renderer =
              new GraphWebGpuRenderer(
                options,
                webGpuRuntime
              );
            if (renderer.available) {
              activeRendererBackend =
                "webgpu-wgsl";
              return renderer;
            }
            renderer.dispose();
          }
          let renderer =
            new GraphHybridRenderer(
              rendererBackendPreference === "svg" ||
                rendererBackendTemporarilyUnavailable("webgl2-glsl")
                ? {
                    ...options,
                    deferGraphics: true,
                    confirmedFallback: true,
                    backendKind: "svg-fallback"
                  }
                : {
                    ...options,
                    backendKind: "webgl2-glsl"
                }
            );
          if (
            renderer.available !== true &&
            rendererBackendPreference !== "svg"
          ) {
            renderer.dispose();
            renderer =
              new GraphCanvas2DRenderer(options);
          }
          activeRendererBackend =
            renderer.available
              ? renderer.backendKind
              : "svg-fallback";
          return renderer;
        }
      }),
      writable: false,
      enumerable: true,
      configurable: true
    }
  );
})();
