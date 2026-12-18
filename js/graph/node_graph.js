(() => {
  "use strict";

  const NODE_GRAPH_RELEASE_ID =
    "1.25.00-canonical-type-reconciliation-startup-recovery";

  if (
    window.RMLTypedNodeGraphGenerator?.moduleId ===
      NODE_GRAPH_RELEASE_ID &&
    typeof window.RMLTypedNodeGraphGenerator?.build === "function" &&
    (
      typeof document === "undefined" ||
      (
        window.RMLDynamicGraphHost?.moduleId ===
          NODE_GRAPH_RELEASE_ID &&
        window.RMLDynamicGraphHost?.version >= 73 &&
        typeof window.RMLDynamicGraphHost?.isReady === "function"
      )
    )
  ) {
    return;
  }

  const workerFiles = [
    "../core/code_templates.js?v=797-readable-visual-functions-node-index&outline-optional=1",
    "../core/guidance.js?v=793&outline-optional=1",
    "../core/csharp_contracts.js?v=1.25.00-canonical-type-reconciliation-startup-recovery",
    "node_graph_registry.js?v=1.25.00-canonical-type-reconciliation-startup-recovery",
    "../catalog/csharp_nodes.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&i18n-rev=1&wired-generic-types=1",
    "node_graph_type_migration.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&type-migration=3&portable-types=2",
    "node_graph_codegen.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&outline-optional=1&wired-generic-types=1&composite-generic-wires=2&wire-point-refresh=1&generic-type-guidance=1&roslyn-token-edit=1"
  ];

  if (
    typeof importScripts === "function"
  ) {
    importScripts(...workerFiles);
    return;
  }

  const loader = window.RMLScriptLoader;
  if (typeof loader?.ensure === "function") {
    const ready = (
      window.RMLStyleLoader
        ?.ensure?.("runtime-graph") ||
      Promise.resolve(true)
    ).then(() => loader.ensure("runtime-core"));
    Object.defineProperty(window, "RMLLegacyNodeGraphReady", {
      value: ready,
      writable: false,
      enumerable: true,
      configurable: true
    });
    return;
  }

  const scriptUrl =
    document.currentScript?.src ||
    window.location.href;
  const styleReady = new Promise((resolve, reject) => {
    const existing = document.querySelector(
      'link[data-rml-style-bundle="runtime-graph"], ' +
      'style[data-rml-style-bundle="runtime-graph"]'
    );
    if (existing) {
      if (
        existing.tagName === "STYLE" ||
        existing.sheet
      ) {
        resolve(true);
        return;
      }
      existing.addEventListener("load", resolve, {
        once: true
      });
      existing.addEventListener(
        "error",
        () => reject(
          new Error("Could not load Runtime Graph styles.")
        ),
        { once: true }
      );
      return;
    }
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL(
      "../../styles/features/styles.runtime-graph.css?v=1.25.00-canonical-type-reconciliation-startup-recovery&generic-type-guidance=1&roslyn-syntax-kind=1&roslyn-token-edit=1&syntax-value=1",
      scriptUrl
    ).href;
    link.dataset.rmlStyleBundle = "runtime-graph";
    link.addEventListener("load", resolve, { once: true });
    link.addEventListener(
      "error",
      () => reject(
        new Error("Could not load Runtime Graph styles.")
      ),
      { once: true }
    );
    document.head.appendChild(link);
  });
  const files = [
    ...(window.RMLCodeTemplates ? [] : ["../core/code_templates.js?v=797-readable-visual-functions-node-index&outline-optional=1"]),
    ...(window.RMLGuidance ? [] : ["../core/guidance.js?v=793&outline-optional=1"]),
    ...(window.RMLCSharpContracts ? [] : ["../core/csharp_contracts.js?v=1.25.00-canonical-type-reconciliation-startup-recovery"]),
    ...(
      window.RMLClassStyles
        ? []
        : [
            "../loaders/style_loader.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&generic-type-guidance=1&roslyn-syntax-kind=1&roslyn-token-edit=1&syntax-value=1"
          ]
    ),
    "node_graph_registry.js?v=1.25.00-canonical-type-reconciliation-startup-recovery",
    "../catalog/csharp_nodes.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&i18n-rev=1&wired-generic-types=1",
    "node_graph_type_migration.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&type-migration=3&portable-types=2",
    "node_graph_codegen.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&outline-optional=1&wired-generic-types=1&composite-generic-wires=2&wire-point-refresh=1&generic-type-guidance=1&roslyn-token-edit=1",
    "runtime_bridge.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&status-runtime=4",
    "../workers/saved_api_composite_compare_worker.js?v=1.25.00-canonical-type-reconciliation-startup-recovery",
    "node_graph_composites.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&i18n-rev=2&composite-generic-wires=2&composite-wire-point-refresh=1",
    "node_graph_custom_csharp.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&worker-null-fallback=3&i18n-rev=2&wired-generic-types=1&dynamic-type-publication=2&composite-generic-wires=2&wire-point-refresh=1&generic-type-guidance=1&roslyn-inspector=1&roslyn-syntax-kind=1&roslyn-token-edit=1&syntax-value=1",
    "node_graph_guided.js?v=1-physical-modules-v748",
    "node_graph_view.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&status-readiness=5&schema=4&i18n-rev=2&outline-optional=1&wired-generic-types=1&type-suggestions=2&type-suggestion-toggle=1&generic-type-metadata=1&dynamic-type-publication=2&composite-generic-wires=2&wire-point-refresh=1&generic-type-guidance=1&roslyn-syntax-kind=1&roslyn-token-edit=1&syntax-value=1",
    "graph_gpu_renderer.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&graph-wire-color=1",
    "node_graph_bootstrap.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&type-migration=1&portable-types=1&specializations=1"
  ];

  const ready = files.reduce(
    (previous, file) => previous.then(() =>
      new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = new URL(file, scriptUrl).href;
        script.async = false;
        script.addEventListener("load", resolve, { once: true });
        script.addEventListener(
          "error",
          () => reject(new Error(`Could not load ${file}.`)),
          { once: true }
        );
        (document.body || document.head).appendChild(script);
      })
    ),
    styleReady
  );

  Object.defineProperty(window, "RMLLegacyNodeGraphReady", {
    value: ready,
    writable: false,
    enumerable: true,
    configurable: true
  });
})();
