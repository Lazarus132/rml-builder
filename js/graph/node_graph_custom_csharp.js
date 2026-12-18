"use strict";

const customCSharpSourceSyncPending = new Set();
const customCSharpLiveDiagnosticRevisions = new Map();
const customCSharpLiveDiagnosticJobs = new Map();
const customCSharpLiveValidatedValues = new Map();
const customCSharpLivePendingNodes = new Set();
let customCSharpLiveDiagnosticRunning = null;
let customCSharpEditorPersistenceDirty = false;
const customCSharpDetachedEditors = new Map();
const customCSharpEditorDraftValues = new Map();
const customCSharpRoslynTokenEdits = new Map();

let customCSharpInlineEditorKey = "";
let customCSharpActiveEditorKey = "";
let customCSharpEditorOverlayZ = 2147482200;
let customCSharpDetachedEditorModulePromise = null;
const CUSTOM_CSHARP_SHORTCUT_BOOTSTRAP_VERSION = 18;
const CUSTOM_CSHARP_CATALOG_SOURCE_CHUNK = 16 * 1024;

function localizedCSharpContractEditorText(
    key,
    fallback
  ) {
    const translated = String(
      window.RMLI18n?.t?.(key) ?? ""
    );
    return translated && translated !== key
      ? translated
      : fallback;
  }

function customCSharpUiText(key, fallback = "") {
  const translated = String(window.RMLI18n?.t?.(key) ?? "");
  return translated && translated !== key ? translated : fallback;
}

function customCSharpUiFormat(key, values, fallback = "") {
  const translated = String(window.RMLI18n?.format?.(key, values) ?? "");
  return translated && translated !== key ? translated : fallback;
}

const customCSharpBuildWorkers = new Map();
const customCSharpSynchronizations = new Set();
const customCSharpSynchronizationStatus = new Map();
const customCSharpSynchronizationControllers = new Map();
const customCSharpSynchronizationTasks = new Map();
const customCSharpForegroundSynchronizationTokens = new Map();
const customCSharpDiagnostics = new Map();
const customCSharpDebugOutput = new Map();
const customCSharpPresentedNodeSets = new WeakSet();
const customCSharpInitialViewportPendingNodeSets =
  new WeakSet();
const customCSharpReopenIdentityByNodes =
  new WeakMap();
const customCSharpValidatedSourceNodeSets =
  new WeakSet();
const customCSharpPendingOpenPreparations =
  new Map();

function customCSharpOpenPreparationKey(
    fileNodeId,
    ownerPath =
      typeof apiCompositeEditorOwnerPath ===
        "function"
        ? apiCompositeEditorOwnerPath()
        : []
  ) {
    return [
      ...(Array.isArray(ownerPath)
        ? ownerPath
        : []),
      String(fileNodeId || "")
    ].map(value => {
      const text = String(value || "");
      return `${text.length}:${text}`;
    }).join("|");
  }

let customCSharpBuildRequestSequence = 0;

let customCSharpProjectEpoch = 0;
let customCSharpDiagnosticClockEpoch = 0;
const customCSharpDiagnosticClockFormatter = new Intl.DateTimeFormat([], {
  hour: "2-digit", minute: "2-digit", second: "2-digit", fractionalSecondDigits: 3
});

function createEmptyCustomCSharpFileGraph(fileNode) {
    const outputNodeId = makeId("custom-csharp-output");
    return {
      version: 1,
      fileName: String(fileNode?.parameters?.fileName || "VisualProgram.cs"),
      projectId: String(fileNode?.parameters?.projectId || "main"),
      parser: "Visual C#",
      languageVersion: "14.0",
      optimizerVersion: 0,
      importedSource: false,
      sourceEditedInInspector: false,
      coordinateSpaceVersion:
        CUSTOM_CSHARP_COORDINATE_SPACE_VERSION,
      sourceHash: "",
      outputNodeId,
      rootSyntaxNodeId: "",
      nodes: [
        {
          id: outputNodeId,
          kind: "operator",
          operatorId: "csharp.customFileOutput",
          x: 720,
          y: 260,
          width: null,
          height: null,
          label: customCSharpUiFormat(
            "custom_csharp.node.output",
            { file: String(fileNode?.parameters?.fileName || customCSharpUiText("custom_csharp.file.default_label", "Custom C# File")) },
            `Output · ${String(fileNode?.parameters?.fileName || "Custom C# File")}`
          ),
          parameters: {}
        }
      ],
      connections: [],
      viewport: { x: 56, y: 54, scale: 0.9 },
      selectedNodeId: outputNodeId,
      selectedConnectionId: null,
      selectedWirePoint: null,
      nextSequence: 2
    };
  }

function customCSharpContentMutationIdentity() {
    try {
      return typeof graphContentMutationSequence === "number"
        ? graphContentMutationSequence
        : null;
    } catch {
      return null;
    }
  }

function customCSharpEditorOwner(
    editor = customCSharpEditor
  ) {
    return editor?.mainView?.nodes?.find(
      node => node.id === editor.fileNodeId
    ) || null;
  }

function customCSharpCatalogStampMatches(
    first,
    second
  ) {
    return Boolean(
      first &&
      second &&
      first.fingerprint === second.fingerprint &&
      first.engineVersion === second.engineVersion &&
      first.definitionRevision ===
        second.definitionRevision
    );
  }

function customCSharpCatalogContentStampMatches(
    first,
    second
  ) {
    return Boolean(
      first &&
      second &&
      String(first.fingerprint || "") ===
        String(second.fingerprint || "") &&
      String(first.engineVersion || "") ===
        String(second.engineVersion || "")
    );
  }

function customCSharpEmptyCatalogStamp() {
    return {
      fingerprint: "",
      engineVersion: "",
      source: "",
      definitionRevision: 0
    };
  }

function customCSharpStoredGraphCatalogStamp(
    stored
  ) {
    return {
      fingerprint: String(
        stored?.catalogFingerprint || ""
      ),
      engineVersion: String(
        stored?.catalogEngineVersion || ""
      ),
      source: String(
        stored?.catalogSource || ""
      ),
      definitionRevision: Number(
        stored?.catalogDefinitionRevision || 0
      )
    };
  }

function customCSharpCatalogRetryError() {
    const error = new Error(
      window.RMLI18n.t(
        "ui.literal.173710401c7b"
      )
    );
    error.name = "RMLCustomCSharpCatalogRetry";
    error.code =
      "RML_CUSTOM_CSHARP_CATALOG_RETRY";
    return error;
  }

function customCSharpIsCatalogRetryError(
    error
  ) {
    return Boolean(
      error?.code ===
        "RML_CUSTOM_CSHARP_CATALOG_RETRY"
    );
  }

function customCSharpCatalogCommitStamp(
    buildStamp,
    catalogBypass = false,
    currentStamp =
      currentCustomCSharpCatalogStamp()
  ) {
    if (catalogBypass) return currentStamp;
    if (
      !customCSharpCatalogContentStampMatches(
        buildStamp,
        currentStamp
      )
    ) {
      throw customCSharpCatalogRetryError();
    }
    return buildStamp;
  }

function createCustomCSharpReopenIdentity(
    owner,
    stored,
    nodes,
    connections
  ) {
    const contentMutationIdentity =
      customCSharpContentMutationIdentity();
    if (
      !owner ||
      !stored ||
      !Array.isArray(nodes) ||
      !Array.isArray(connections) ||
      stored.nodes !== nodes ||
      stored.connections !== connections ||
      contentMutationIdentity === null
    ) {
      return null;
    }
    return {
      customProjectEpoch: customCSharpProjectEpoch,
      builderProjectEpoch,
      fileNodeId: String(owner.id || ""),
      nodes,
      connections,
      contentMutationIdentity,
      source: String(owner.parameters?.source || ""),
      sourceHash: String(stored.sourceHash || ""),
      optimizerVersion: Number(
        stored.optimizerVersion || 0
      ),
      importedSource:
        stored.importedSource === true,
      sourceEditedInInspector:
        stored.sourceEditedInInspector === true,
      outputNodeId: String(
        stored.outputNodeId || ""
      ),
      rootSyntaxNodeId: String(
        stored.rootSyntaxNodeId || ""
      ),
      directSourceNodeId: String(
        stored.directSourceNodeId || ""
      ),
      sourceValidated:
        stored.importedSource !== true ||
        customCSharpValidatedSourceNodeSets.has(
          nodes
        ),
      catalog:
        customCSharpStoredGraphCatalogStamp(
          stored
        )
    };
  }

function customCSharpReopenIdentityMatchesStoredGraph(
    identity,
    fileNodeId,
    stored,
    nodes,
    connections,
    {
      requireSourceValidation = false
    } = {}
  ) {
    const contentMutationIdentity =
      customCSharpContentMutationIdentity();
    const storedCatalogStamp =
      customCSharpStoredGraphCatalogStamp(
        stored
      );
    const currentCatalogStamp =
      currentCustomCSharpCatalogStamp();
    return Boolean(
      identity &&
      stored &&
      Array.isArray(nodes) &&
      Array.isArray(connections) &&
      stored.nodes === nodes &&
      stored.connections === connections &&
      contentMutationIdentity !== null &&
      identity.customProjectEpoch ===
        customCSharpProjectEpoch &&
      identity.builderProjectEpoch ===
        builderProjectEpoch &&
      identity.fileNodeId ===
        String(fileNodeId || "") &&
      identity.nodes === nodes &&
      identity.connections === connections &&
      identity.contentMutationIdentity ===
        contentMutationIdentity &&
      identity.sourceHash ===
        String(stored.sourceHash || "") &&
      identity.optimizerVersion ===
        Number(stored.optimizerVersion || 0) &&
      identity.importedSource ===
        (stored.importedSource === true) &&
      identity.sourceEditedInInspector ===
        (stored.sourceEditedInInspector === true) &&
      identity.outputNodeId ===
        String(stored.outputNodeId || "") &&
      identity.rootSyntaxNodeId ===
        String(stored.rootSyntaxNodeId || "") &&
      identity.directSourceNodeId ===
        String(stored.directSourceNodeId || "") &&
      customCSharpCatalogStampMatches(
        identity.catalog,
        storedCatalogStamp
      ) &&
      (
        !String(
          currentCatalogStamp.fingerprint || ""
        ) ||
        customCSharpCatalogStampMatches(
          identity.catalog,
          currentCatalogStamp
        )
      ) &&
      (
        !requireSourceValidation ||
        identity.sourceValidated === true
      )
    );
  }

function transportCustomCSharpReopenIdentity(
    fileNodeId,
    sourceGraph,
    clonedGraph,
    capability
  ) {
    let capabilityMatches = false;
    try {
      capabilityMatches =
        typeof customCSharpReopenCloneCapability !==
          "undefined" &&
        capability ===
          customCSharpReopenCloneCapability;
    } catch {}
    if (
      !capabilityMatches ||
      !sourceGraph ||
      !clonedGraph ||
      sourceGraph === clonedGraph ||
      !Array.isArray(sourceGraph.nodes) ||
      !Array.isArray(sourceGraph.connections) ||
      !Array.isArray(clonedGraph.nodes) ||
      !Array.isArray(clonedGraph.connections) ||
      sourceGraph.nodes === clonedGraph.nodes ||
      sourceGraph.connections ===
        clonedGraph.connections
    ) {
      return false;
    }
    const transportInitialViewport =
      customCSharpInitialViewportPendingNodeSets
        .has(sourceGraph.nodes);
    if (transportInitialViewport) {
      customCSharpInitialViewportPendingNodeSets
        .add(clonedGraph.nodes);
    }
    const identity =
      customCSharpReopenIdentityByNodes.get(
        sourceGraph.nodes
      );
    if (!customCSharpReopenIdentityMatchesStoredGraph(
      identity,
      fileNodeId,
      sourceGraph,
      sourceGraph.nodes,
      sourceGraph.connections,
      { requireSourceValidation: true }
    )) {
      return transportInitialViewport;
    }
    for (const key of [
      "sourceHash",
      "optimizerVersion",
      "importedSource",
      "sourceEditedInInspector",
      "outputNodeId",
      "rootSyntaxNodeId",
      "directSourceNodeId"
    ]) {
      if (
        String(clonedGraph[key] ?? "") !==
          String(sourceGraph[key] ?? "")
      ) {
        return false;
      }
    }
    const transported = {
      ...identity,
      nodes: clonedGraph.nodes,
      connections: clonedGraph.connections
    };
    customCSharpValidatedSourceNodeSets.add(
      clonedGraph.nodes
    );
    customCSharpReopenIdentityByNodes.set(
      clonedGraph.nodes,
      transported
    );
    return true;
  }

function customCSharpReopenIdentityMatchesGraph(
    identity,
    owner,
    stored,
    nodes,
    connections,
    {
      requireSourceValidation = false
    } = {}
  ) {
    return Boolean(
      identity?.source ===
        String(owner?.parameters?.source || "") &&
      identity &&
      owner &&
      stored &&
      customCSharpReopenIdentityMatchesStoredGraph(
        identity,
        owner.id,
        stored,
        nodes,
        connections,
        { requireSourceValidation }
      )
    );
  }

function rememberStoredCustomCSharpReopenIdentity(
    fileNodeId,
    owner = null,
    {
      sourceValidated = false
    } = {}
  ) {
    const normalizedFileNodeId =
      String(fileNodeId || "");
    const resolvedOwner = owner ||
      findGraphNode(normalizedFileNodeId);
    const stored =
      activeGraphCustomCSharpFileRegistry()[
        normalizedFileNodeId
      ];
    if (
      sourceValidated &&
      Array.isArray(stored?.nodes)
    ) {
      customCSharpValidatedSourceNodeSets.add(
        stored.nodes
      );
    }
    const identity =
      createCustomCSharpReopenIdentity(
        resolvedOwner,
        stored,
        stored?.nodes,
        stored?.connections
      );
    if (!identity) return false;
    customCSharpReopenIdentityByNodes.set(
      identity.nodes,
      identity
    );
    return true;
  }

function customCSharpStoredGraphReopenIdentityMatches(
    fileNodeOrId
  ) {
    const owner =
      fileNodeOrId &&
      typeof fileNodeOrId === "object"
        ? fileNodeOrId
        : findGraphNode(String(fileNodeOrId || ""));
    const stored =
      activeGraphCustomCSharpFileRegistry()[
        owner?.id
      ];
    if (!Array.isArray(stored?.nodes)) {
      return false;
    }
    const directIdentity =
      customCSharpReopenIdentityByNodes.get(
        stored.nodes
      );
    if (customCSharpReopenIdentityMatchesGraph(
      directIdentity,
      owner,
      stored,
      stored.nodes,
      stored.connections,
      { requireSourceValidation: true }
    )) {
      return true;
    }
    return false;
  }

function rememberCustomCSharpReopenIdentity(
    editor = customCSharpEditor
  ) {
    const owner = customCSharpEditorOwner(editor);
    const stored =
      activeGraphCustomCSharpFileRegistry()[
        editor?.fileNodeId
      ];
    const identity = createCustomCSharpReopenIdentity(
      owner,
      stored,
      graph?.nodes,
      graph?.connections
    );
    if (!editor || !identity) {
      if (editor) {
        editor.reopenIdentity = null;
        editor.reopenIdentityReady = false;
      }
      return false;
    }
    editor.reopenIdentity = identity;
    editor.reopenIdentityReady = true;
    customCSharpReopenIdentityByNodes.set(
      identity.nodes,
      identity
    );
    return true;
  }

function customCSharpReopenIdentityMatches(
    editor = customCSharpEditor
  ) {
    const identity = editor?.reopenIdentity;
    const owner = customCSharpEditorOwner(editor);
    const stored =
      activeGraphCustomCSharpFileRegistry()[
        editor?.fileNodeId
      ];
    return Boolean(
      editor?.reopenIdentityReady === true &&
      editor.topologyChangedDuringPreparation !== true &&
      customCSharpReopenIdentityMatchesGraph(
        identity,
        owner,
        stored,
        graph?.nodes,
        graph?.connections
      )
    );
  }

function customCSharpOpenPreparationViewState() {
    return {
      viewport: {
        x: graph?.viewport?.x,
        y: graph?.viewport?.y,
        scale: graph?.viewport?.scale
      },
      selectedNodeId:
        graph?.selectedNodeId || null,
      selectedNodeIds:
        Array.isArray(graph?.selectedNodeIds)
          ? [...graph.selectedNodeIds]
          : [],
      selectedConnectionId:
        graph?.selectedConnectionId || null,
      selectedWirePoint:
        graph?.selectedWirePoint
          ? {
              connectionId:
                graph.selectedWirePoint
                  .connectionId,
              pointId:
                graph.selectedWirePoint
                  .pointId
            }
          : null,
      nextSequence: graph?.nextSequence
    };
  }

function customCSharpOpenPreparationViewMatches(
    expected
  ) {
    const actual =
      customCSharpOpenPreparationViewState();
    return Boolean(
      expected &&
      actual.viewport.x ===
        expected.viewport.x &&
      actual.viewport.y ===
        expected.viewport.y &&
      actual.viewport.scale ===
        expected.viewport.scale &&
      actual.selectedNodeId ===
        expected.selectedNodeId &&
      actual.selectedNodeIds.length ===
        expected.selectedNodeIds.length &&
      actual.selectedNodeIds.every(
        (value, index) =>
          value ===
            expected.selectedNodeIds[index]
      ) &&
      actual.selectedConnectionId ===
        expected.selectedConnectionId &&
      actual.selectedWirePoint?.connectionId ===
        expected.selectedWirePoint?.connectionId &&
      actual.selectedWirePoint?.pointId ===
        expected.selectedWirePoint?.pointId &&
      actual.nextSequence ===
        expected.nextSequence
    );
  }

function customCSharpEditorContentUnchangedSinceOpen(
    editor = customCSharpEditor
  ) {
    const ownerPath =
      typeof apiCompositeEditorOwnerPath ===
        "function"
        ? apiCompositeEditorOwnerPath()
        : [];
    const owner =
      customCSharpEditorOwner(editor);
    const ownerDocument =
      ownerPath.length > 0 &&
      typeof apiCompositeEditorDocument ===
        "function"
        ? apiCompositeEditorDocument(
            apiCompositeEditor
          )
        : graph;
    return Boolean(
      editor &&
      owner === editor.openOwner &&
      String(owner?.parameters?.source || "") ===
        editor.openOwnerSource &&
      ownerPath.length ===
        editor.openOwnerPath.length &&
      ownerPath.every(
        (value, index) =>
          value ===
            editor.openOwnerPath[index]
      ) &&
      ownerDocument ===
        editor.openOwnerDocument &&
      (
        ownerPath.length === 0 ||
        ownerDocument?.nodes?.find(node =>
          node?.id === editor.fileNodeId
        ) === owner
      ) &&
      activeGraphCustomCSharpFileRegistry()[
        editor.fileNodeId
      ] === editor.openStoredGraph &&
      graph?.nodes === editor.openNodes &&
      graph?.connections ===
        editor.openConnections &&
      typeof graphViewContentRevision ===
        "function" &&
      graphViewContentRevision(
        graph.nodes
      ) === editor.openContentRevision
    );
  }

function customCSharpEditorCompleteStateUnchangedSinceOpen(
    editor = customCSharpEditor
  ) {
    return Boolean(
      customCSharpEditorContentUnchangedSinceOpen(
        editor
      ) &&
      customCSharpOpenPreparationViewMatches(
        editor?.openViewState
      )
    );
  }

function acknowledgeCustomCSharpGraphDocumentCommit({
    nodes = null,
    ownerPath = []
  } = {}) {
    const editor = customCSharpEditor;
    if (
      !editor ||
      nodes !== graph?.nodes
    ) {
      return false;
    }
    const committedPath =
      (Array.isArray(ownerPath)
        ? ownerPath
        : []).map(value =>
        String(value || "")
      ).filter(Boolean);
    const openPath =
      (Array.isArray(editor.openOwnerPath)
        ? editor.openOwnerPath
        : []).map(value =>
        String(value || "")
      ).filter(Boolean);
    if (
      committedPath.length !==
        openPath.length ||
      committedPath.some(
        (value, index) =>
          value !== openPath[index]
      )
    ) {
      return false;
    }
    const owner =
      customCSharpEditorOwner(editor);
    const registry =
      activeGraphCustomCSharpFileRegistry();
    const stored =
      registry?.[editor.fileNodeId];
    if (
      !owner ||
      !stored ||
      typeof stored !== "object"
    ) {
      return false;
    }
    editor.openOwner = owner;
    editor.openOwnerSource = String(
      owner.parameters?.source || ""
    );
    editor.openOwnerDocument =
      committedPath.length > 0 &&
      typeof apiCompositeEditorDocument ===
        "function"
        ? apiCompositeEditorDocument(
            apiCompositeEditor
          )
        : graph;
    editor.openStoredGraph = stored;
    editor.openNodes = graph.nodes;
    editor.openConnections =
      graph.connections;
    editor.openContentRevision =
      typeof graphViewContentRevision ===
        "function"
        ? graphViewContentRevision(
            graph.nodes
          )
        : null;
    editor.openViewState =
      customCSharpOpenPreparationViewState();
    return true;
  }

function customCSharpOpenPreparationCatalogCurrent(
    preparation
  ) {
    return Boolean(
      preparation &&
      (
        preparation.catalogBypass === true ||
        customCSharpCatalogContentStampMatches(
          preparation.catalogStamp,
          currentCustomCSharpCatalogStamp()
        )
      )
    );
  }

function restoreCustomCSharpOpenPreparation(
    preparation
  ) {
    const registryStillOriginal = registry =>
      Boolean(
        registry &&
        typeof registry === "object" &&
        !Array.isArray(registry) &&
        Object.hasOwn(
          registry,
          preparation?.fileNodeId
        ) ===
          Boolean(
            preparation?.hadOriginalGraph
          ) &&
        (
          !preparation?.hadOriginalGraph ||
          registry[preparation.fileNodeId] ===
            preparation.originalGraph
        )
      );
    const ownerRegistryStillOriginal =
      registry =>
        Boolean(
          registry &&
          typeof registry === "object" &&
          !Array.isArray(registry) &&
          Object.hasOwn(
            registry,
            preparation?.fileNodeId
          ) ===
            Boolean(
              preparation
                ?.hadOriginalOwnerGraph
            ) &&
          (
            !preparation
              ?.hadOriginalOwnerGraph ||
            registry[
              preparation.fileNodeId
            ] ===
              preparation.originalOwnerGraph
          )
        );
    const currentOwnerPath =
      typeof apiCompositeEditorOwnerPath ===
        "function"
        ? apiCompositeEditorOwnerPath()
        : [];
    const currentOwnerDocument =
      currentOwnerPath.length > 0 &&
      typeof apiCompositeEditorDocument ===
        "function"
        ? apiCompositeEditorDocument(
            apiCompositeEditor
          )
        : graph;
    if (
      !preparation ||
      preparation.customProjectEpoch !==
        customCSharpProjectEpoch ||
      preparation.builderProjectEpoch !==
        builderProjectEpoch ||
      !registryStillOriginal(
        preparation.registry
      ) ||
      String(
        preparation.owner?.parameters
          ?.source || ""
      ) !== preparation.ownerSource ||
      currentOwnerDocument !==
        preparation.ownerDocument ||
      currentOwnerPath.length !==
        preparation.ownerPath.length ||
      currentOwnerPath.some(
        (value, index) =>
          value !==
            preparation.ownerPath[index]
      ) ||
      preparation.ownerNodes
        ?.find(node =>
          node?.id === preparation.fileNodeId
        ) !== preparation.owner
    ) {
      return false;
    }
    const ownerRegistry =
      preparation.ownerRegistry;
    if (
      ownerRegistry &&
      ownerRegistry !== preparation.registry &&
      !ownerRegistryStillOriginal(
        ownerRegistry
      )
    ) {
      return false;
    }
    return true;
  }

function commitApiCompositeEditorBeforeCustomOpen() {
    if (!apiCompositeEditor) {
      return true;
    }
    if (
      typeof flushActiveGraphDocumentPersistenceBeforeTransition ===
        "function"
    ) {
      flushActiveGraphDocumentPersistenceBeforeTransition();
    }
    const editor = apiCompositeEditor;
    const contentUnchanged =
      typeof apiCompositeEditorContentUnchangedSinceOpen ===
        "function" &&
      apiCompositeEditorContentUnchangedSinceOpen(
        editor
      );
    const completeStateUnchanged =
      contentUnchanged &&
      typeof apiCompositeEditorViewUnchangedSinceOpen ===
        "function" &&
      apiCompositeEditorViewUnchangedSinceOpen(
        editor,
        graph
      );
    if (completeStateUnchanged) return true;
    const captured =
      captureApiCompositeEditorView(
        contentUnchanged
          ? {
              synchronizeBoundaries: false
            }
          : undefined
      );
    if (!captured) return false;
    if (
      typeof markCommittedGraphMutation ===
        "function"
    ) {
      markCommittedGraphMutation({
        nodes: captured.nodes,
        document: captured,
        ownerPath:
          apiCompositeEditorOwnerPath(
            editor
          ),
        mutationClass: contentUnchanged
          ? "view"
          : "topology"
      });
    }
    if (
      typeof apiCompositeEditorViewState ===
        "function"
    ) {
      apiCompositeEditor.openViewState =
        apiCompositeEditorViewState(graph);
    }
    const revision = Number(
      apiCompositeEditor
        .contentMutationRevision
    );
    if (Number.isFinite(revision)) {
      apiCompositeEditor
        .contentMutationRevisionAtOpen =
        revision;
    }
    apiCompositeEditor.boundaryUpdate = {
      added: 0,
      removed: 0
    };
    return true;
  }

function requestCustomCSharpInitialViewport(
    customGraph,
    fileNodeId
  ) {
    const projectEpoch = builderProjectEpoch;
    requestInitialGraphViewport(() => {
      if (
        projectEpoch !== builderProjectEpoch ||
        customCSharpEditor?.fileNodeId !== fileNodeId ||
        graph.nodes !== customGraph?.nodes
      ) {
        return;
      }
      if (graph.nodes.length <= 40) {
        centerGraph();
        renderGraphWires();
        return;
      }
      const output = graph.nodes.find(
        node => node.id === customGraph.outputNodeId
      );
      const rectangle =
        dom.viewport?.getBoundingClientRect();
      if (!output || !rectangle) return;
      const geometry =
        estimatedGraphNodeGeometry(output);
      graph.viewport.scale = nodeGraphClamp(
        0.62,
        GRAPH_MIN_ZOOM,
        GRAPH_MAX_ZOOM
      );
      graph.viewport.x =
        rectangle.width * 0.72 -
        (output.x + geometry.width / 2) *
          graph.viewport.scale;
      graph.viewport.y =
        rectangle.height / 2 -
        (output.y + geometry.height / 2) *
          graph.viewport.scale;
      applyViewportTransform();
      persistGraphView();
      renderGraphWires();
    });
  }

function openCustomCSharpFileGraph(fileNodeId) {
    if (!graph || customCSharpEditor) {
      return false;
    }
    if (!commitApiCompositeEditorBeforeCustomOpen()) {
      return false;
    }
    const fileNode = findGraphNode(fileNodeId);
    const definition = fileNode ? nodeDefinition(fileNode) : null;
    if (!fileNode || definition?.customCSharpFile !== true) return false;
    const previousPresentation =
      closeEmbeddedEditorForGraphReplacement();
    const openOwnerPath =
      typeof apiCompositeEditorOwnerPath ===
        "function"
        ? apiCompositeEditorOwnerPath()
        : [];
    const openOwnerDocument =
      openOwnerPath.length > 0 &&
      typeof apiCompositeEditorDocument ===
        "function"
        ? apiCompositeEditorDocument(
            apiCompositeEditor
          )
        : graph;
    const activeRegistry =
      activeGraphCustomCSharpFileRegistry({
        create: true
      });
    const pendingPreparationKey =
      customCSharpOpenPreparationKey(
        fileNodeId,
        openOwnerPath
      );
    const pendingPreparation =
      customCSharpPendingOpenPreparations.get(
        pendingPreparationKey
      );
    customCSharpPendingOpenPreparations.delete(
      pendingPreparationKey
    );
    const pendingPreparationValid = Boolean(
      pendingPreparation?.preparedGraph &&
      pendingPreparation.registry ===
        activeRegistry &&
      pendingPreparation.owner === fileNode &&
      pendingPreparation.ownerDocument ===
        openOwnerDocument &&
      customCSharpOpenPreparationCatalogCurrent(
        pendingPreparation
      ) &&
      restoreCustomCSharpOpenPreparation(
        pendingPreparation
      )
    );
    if (
      pendingPreparation &&
      !pendingPreparationValid
    ) {
      restoreCustomCSharpOpenPreparation(
        pendingPreparation
      );
      restorePreviousEmbeddedEditor(
        previousPresentation
      );
      return false;
    }
    let customGraph = pendingPreparationValid
      ? pendingPreparation.preparedGraph
      : activeRegistry[fileNodeId];
    const createdGraph = !customGraph;
    if (!customGraph) {
      customGraph = createEmptyCustomCSharpFileGraph(fileNode);
      activeRegistry[fileNodeId] = customGraph;
    }
    const previouslyPresented =
      Array.isArray(customGraph.nodes) &&
      customCSharpPresentedNodeSets.has(
        customGraph.nodes
      );
    const initialViewportPending = Boolean(
      createdGraph ||
      pendingPreparationValid ||
      (
        Array.isArray(customGraph.nodes) &&
        customCSharpInitialViewportPendingNodeSets
          .has(customGraph.nodes)
      )
    );
    if (
      typeof rememberCurrentGraphAnalysis ===
        "function"
    ) {
      rememberCurrentGraphAnalysis();
    }
    customCSharpEditor = {
      fileNodeId,
      fileName: String(fileNode.parameters?.fileName || "Custom C# File"),
      openOwner: fileNode,
      openOwnerSource: String(
        fileNode.parameters?.source || ""
      ),
      openOwnerPath: Object.freeze([
        ...openOwnerPath
      ]),
      openOwnerDocument,
      previousPresentation,
      mainView: graphViewFrom(graph),
      reopenIdentityReady: false,
      topologyChangedDuringPreparation: false,
      openPreparation:
        pendingPreparationValid
          ? pendingPreparation
          : null
    };
    try {
      applyGraphView(graphViewFrom(customGraph));
    } catch (error) {
      throw error;
    }
    resetGraphRenderCaches();
    const reusedAnalysis =
      typeof restoreCurrentGraphAnalysis ===
        "function" &&
      restoreCurrentGraphAnalysis();
    if (!reusedAnalysis) {
      currentAnalysis = null;
    }
    try {
      activateGraphMode();
    } catch (error) {
      throw error;
    }
    const provisionalOpen = Boolean(
      customCSharpEditor.openPreparation
    );
    if (!provisionalOpen && createdGraph) {
      persistGraphView(true);
    }
    if (
      !provisionalOpen &&
      createdGraph
    ) {
      scheduleAcceptedGraphPersistenceAfterPaint({
        refreshGeneratedOutput: true,
        refreshCompositeActions: true,
        mutationClass: "topology"
      });
    }
    if (Array.isArray(graph.nodes)) {
      customCSharpPresentedNodeSets.add(
        graph.nodes
      );
    }
    if (
      initialViewportPending &&
      !previouslyPresented
    ) {
      if (Array.isArray(customGraph.nodes)) {
        customCSharpInitialViewportPendingNodeSets
          .delete(customGraph.nodes);
      }
      requestCustomCSharpInitialViewport(
        customGraph,
        fileNodeId
      );
    }
    if (customCSharpEditor?.openPreparation) {
      customCSharpEditor
        .openPreparationContentRevision =
        typeof graphViewContentRevision ===
          "function"
          ? graphViewContentRevision(
              graph.nodes
            )
          : null;
      customCSharpEditor
        .openPreparationViewState =
        customCSharpOpenPreparationViewState();
    }
    customCSharpEditor.openStoredGraph =
      activeRegistry[fileNodeId];
    customCSharpEditor.openNodes =
      graph.nodes;
    customCSharpEditor.openConnections =
      graph.connections;
    customCSharpEditor.openContentRevision =
      typeof graphViewContentRevision ===
        "function"
        ? graphViewContentRevision(
            graph.nodes
          )
        : null;
    customCSharpEditor.openViewState =
      customCSharpOpenPreparationViewState();
    return true;
  }

async function openCustomCSharpFileGraphReady(
    fileNodeId,
    signal = null
  ) {
    const normalizedFileNodeId =
      String(fileNodeId || "");
    const expectedProjectEpoch =
      builderProjectEpoch;
    if (signal?.aborted) {
      throw signal.reason ||
        new DOMException(
          window.RMLI18n.t("ui.literal.8e9f63c64593"),
          "AbortError"
        );
    }
    let settled = false;
    let cancelPresentationWait = () => {};

    const presentation = new Promise(
      (resolve, reject) => {
        const cleanup = () => {
          document.removeEventListener(
            "rml-graph:presentation-complete",
            handlePresented
          );
          signal?.removeEventListener?.(
            "abort",
            handleAbort
          );
        };
        const finish = (callback, value) => {
          if (settled) return;
          settled = true;
          cleanup();
          callback(value);
        };
        const handlePresented = event => {
          const detail = event?.detail || {};
          if (
            detail.scope !==
              "custom-csharp-file" ||
            String(detail.fileNodeId || "") !==
              normalizedFileNodeId ||
            Number(detail.projectEpoch || 0) !==
              Number(expectedProjectEpoch || 0)
          ) {
            return;
          }
          finish(resolve, true);
        };
        const handleAbort = () =>
          finish(
            reject,
            signal?.reason ||
              new DOMException(
                window.RMLI18n.t("ui.literal.8e9f63c64593"),
                "AbortError"
              )
          );
        cancelPresentationWait = () =>
          finish(resolve, false);

        document.addEventListener(
          "rml-graph:presentation-complete",
          handlePresented
        );
        signal?.addEventListener?.(
          "abort",
          handleAbort,
          { once: true }
        );
      }
    );
    setCustomCSharpSynchronizationStatus(
      normalizedFileNodeId,
      window.RMLI18n.t("ui.literal.d26a14d1e2a1")
    );
    let opened = false;
    try {
      opened = openCustomCSharpFileGraph(
        normalizedFileNodeId
      );
    } catch (error) {
      cancelPresentationWait();
      throw error;
    }
    if (!opened) {
      cancelPresentationWait();
      await presentation;
      return false;
    }
    await presentation;
    rememberCustomCSharpReopenIdentity();
    return true;
  }

function closeCustomCSharpFileGraph({
    restorePreviousPresentation = true,
    commit = true
  } = {}) {
    if (!customCSharpEditor || !graph) return false;
    const closingEditor =
      customCSharpEditor;
    if (commit && [...customCSharpRoslynTokenEdits.values()].some(job => job.editor === closingEditor)) {
      showGraphMessage(window.RMLI18n.t("visual_csharp.token.wait_before_closing"), "warning");
      return false;
    }
    closeEmbeddedEditorForGraphReplacement();
    if (
      typeof flushActiveGraphDocumentPersistenceBeforeTransition ===
        "function"
    ) {
      flushActiveGraphDocumentPersistenceBeforeTransition();
    }
    const contentUnchanged =
      customCSharpEditorContentUnchangedSinceOpen(
        closingEditor
      );
    const viewUnchanged =
      customCSharpOpenPreparationViewMatches(
        closingEditor.openViewState
      );
    const openPreparation =
      closingEditor.openPreparation ||
      null;
    const preparationUnedited = Boolean(
      openPreparation &&
      contentUnchanged &&
        customCSharpOpenPreparationViewMatches(
        closingEditor
          .openPreparationViewState
      )
    );
    const previousPresentation =
      closingEditor.previousPresentation ||
      null;
    if (
      typeof rememberCurrentGraphAnalysis ===
        "function"
    ) {
      rememberCurrentGraphAnalysis();
    }
    const preparationRestored =
      preparationUnedited &&
      restoreCustomCSharpOpenPreparation(
        openPreparation
      );
    const exactUnchanged =
      preparationRestored ||
      (
        !openPreparation &&
        contentUnchanged &&
        viewUnchanged
      );
    const analysisUnchanged =
      contentUnchanged ||
      preparationRestored;
    let captured = null;
    if (!exactUnchanged) {
      captured = captureCustomCSharpEditorView(
        contentUnchanged
          ? { synchronizeSource: false }
          : undefined
      );
      if (
        captured &&
        typeof markCommittedGraphMutation ===
          "function"
      ) {
        markCommittedGraphMutation({
          nodes: captured.nodes,
          document: captured,
          ownerPath:
            closingEditor.openOwnerPath,
          mutationClass: contentUnchanged
            ? "view"
            : "topology"
        });
      }
    }
    const mainView = closingEditor.mainView;
    const workSession = commit
      ? beginGraphTransitionWork({
          kicker: apiCompositeEditor
            ? customCSharpUiText("custom_csharp.context.api_composite", "API Composite")
            : customCSharpUiText("custom_csharp.context.runtime_graph", "Runtime Graph"),
          title: apiCompositeEditor
            ? window.RMLI18n.t("ui.literal.c619cdf95be9")
            : window.RMLI18n.t("ui.literal.cbc56b0ebb34"),
          message:
            window.RMLI18n.t("ui.auto.4b1a8444d281"),
          detail:
            window.RMLI18n.t("ui.literal.75341d022e9c"),
          progress: 46
        })
      : 0;
    customCSharpEditor = null;
    try {
      applyGraphView(mainView);
    } catch (error) {
      finishGraphTransitionWork(workSession);
      throw error;
    }
    if (commit) {
      resetGraphRenderCaches();
      const restoredAnalysis =
        analysisUnchanged &&
        typeof restoreCurrentGraphAnalysis ===
          "function" &&
        restoreCurrentGraphAnalysis();
      if (!restoredAnalysis) {
        pruneConnections();
      }
      try {
        activateGraphMode();
      } catch (error) {
        finishGraphTransitionWork(workSession);
        throw error;
      }
      if (!exactUnchanged) {
        scheduleGraphPersistenceAfterPaint({
          refreshGeneratedOutput:
            !contentUnchanged ||
            Boolean(openPreparation),
          refreshCompositeActions: true,

          mutationClass: "view",
          acceptedMutation:
            currentAcceptedGraphDocumentMutation(
              "view"
            )
        });
      }
    }
    if (restorePreviousPresentation) {
      restorePreviousEmbeddedEditor(
        previousPresentation
      );
    }
    return true;
  }

function customCSharpOutputSource(
    message,
    fallback = "Builder"
  ) {
    const prefix = String(message || "")
      .split(":", 1)[0]
      .trim();
    return /^(?:Roslyn|Worker|Catalog|Codegen)$/i.test(
      prefix
    )
      ? prefix
      : fallback;
  }

function appendCustomCSharpDebugOutput(
    nodeId,
    message,
    {
      tone = "info",
      source = "",
      notify = true
    } = {}
  ) {
    const id = String(nodeId || "");
    const normalizedMessage = String(
      message?.message ||
        message ||
        ""
    ).trim();
    if (!id || !normalizedMessage) return;
    customCSharpDiagnosticClockEpoch =
      Math.max(
        Date.now(),
        customCSharpDiagnosticClockEpoch + 1
      );
    const entry = Object.freeze({
      time: customCSharpDiagnosticClockFormatter.format(customCSharpDiagnosticClockEpoch),
      source:
        String(source || "").trim() ||
        customCSharpOutputSource(
          normalizedMessage
        ),
      message: normalizedMessage,
      tone: String(tone || "info")
    });
    const entries =
      customCSharpDebugOutput.get(id) || [];
    const repeatedIndex =
      entries.findLastIndex(previous =>
        previous?.message === entry.message &&
        previous?.source === entry.source &&
        previous?.tone === entry.tone
      );
    if (repeatedIndex >= 0) {
      entries.splice(repeatedIndex, 1);
    }
    entries.push(entry);
    if (entries.length > 500) {
      entries.splice(0, entries.length - 500);
    }
    customCSharpDebugOutput.set(id, entries);
    if (!notify) return entry;
    for (const editor of
      customCSharpDetachedEditors.values()) {
      if (
        editor?.nodeId === id &&
        customCSharpEditorRecordActive(editor) &&
        typeof editor.appendOutput === "function"
      ) {
        editor.appendOutput(entry);
      }
    }
  }

function customCSharpDiagnosticSourceGroup(
    source
  ) {
    return /roslyn/i.test(String(source || ""))
      ? "Roslyn"
      : "Builder";
  }

function normalizedCustomCSharpDiagnostics(
    diagnostics
  ) {
    return [
      ...new Set(
        (Array.isArray(diagnostics)
          ? diagnostics
          : diagnostics
            ? [diagnostics]
            : [])
          .map(diagnostic =>
            String(
              diagnostic?.message ||
                diagnostic ||
                ""
            ).trim()
          )
          .filter(Boolean)
      )
    ];
  }

function commitCustomCSharpDiagnostics(
    nodeId,
    groupedDiagnostics,
    { output = [] } = {}
  ) {
    const id = String(nodeId || "");
    if (!id) return;
    const grouped = Object.freeze({
      Builder: Object.freeze([
        ...(Array.isArray(groupedDiagnostics?.Builder)
          ? groupedDiagnostics.Builder
          : [])
      ]),
      Roslyn: Object.freeze([
        ...(Array.isArray(groupedDiagnostics?.Roslyn)
          ? groupedDiagnostics.Roslyn
          : [])
      ])
    });
    if (
      grouped.Builder.length > 0 ||
      grouped.Roslyn.length > 0
    ) {
      customCSharpDiagnostics.set(id, grouped);
    } else {
      customCSharpDiagnostics.delete(id);
    }
    const tokenStatus = dom.inspectorContent?.querySelector(
      `[data-rml-validated-token-status="${CSS.escape(id)}"]`
    );
    if (tokenStatus) {
      tokenStatus.textContent = grouped.Builder[0] || "";
      tokenStatus.hidden = !tokenStatus.textContent;
    }
    const appended = output.map(entry => appendCustomCSharpDebugOutput(
      id, entry.message, { ...entry, notify: false }
    )).filter(Boolean);
    for (const editor of customCSharpDetachedEditors.values()) {
      if (editor?.nodeId !== id || !customCSharpEditorRecordActive(editor)) continue;
      if (typeof editor.applySnapshot === "function") {
        editor.applySnapshot({
          diagnostics: grouped,
          ...(appended.length ? { output: customCSharpDebugOutput.get(id) || [] } : {})
        });
      } else {
        editor.setDiagnostics?.(grouped);
        for (const entry of appended) editor.appendOutput?.(entry);
      }
    }
  }

function setCustomCSharpDiagnostics(
    nodeId,
    diagnostics,
    options = {}
  ) {
    const id = String(nodeId || "");
    if (!id) return;
    const normalized =
      normalizedCustomCSharpDiagnostics(diagnostics);
    const previous =
      customCSharpDiagnostics.get(id);
    const grouped = Array.isArray(previous)
      ? {
          Builder: [],
          Roslyn: [...previous]
        }
      : {
          Builder: Array.isArray(previous?.Builder)
            ? [...previous.Builder]
            : [],
          Roslyn: Array.isArray(previous?.Roslyn)
            ? [...previous.Roslyn]
            : []
        };
    const hasExplicitSource =
      Object.prototype.hasOwnProperty.call(
        options,
        "source"
      );
    if (!hasExplicitSource && normalized.length === 0) {
      grouped.Builder = [];
      grouped.Roslyn = [];
    } else {
      grouped[
        customCSharpDiagnosticSourceGroup(
          options.source
        )
      ] = normalized;
    }
    commitCustomCSharpDiagnostics(id, grouped);
  }

function setCustomCSharpLiveDiagnosticSnapshot(
    nodeId,
    diagnostics,
    { logOutput = false } = {}
  ) {
    const normalized =
      normalizedCustomCSharpDiagnostics(diagnostics);
    const output = !logOutput ? [] : normalized.length
      ? [
          ...normalized.map(message => ({ source: "Roslyn", tone: "error", message })),
          { source: "Builder", tone: "error", message: normalized[0] }
        ]
      : [{ source: "Roslyn", tone: "success", message: window.RMLI18n.t("ui.auto.5722d4c193db") }];
    commitCustomCSharpDiagnostics(nodeId, {
      Builder: normalized.slice(0, 1),
      Roslyn: normalized
    }, { output });
  }

function customCSharpSupportsLiveDiagnostics(parameterKey) {
    return ["source", "actionCode", "expressionCode", "memberCode"].includes(parameterKey);
  }

async function validateCustomCSharpValueLive(parameterKey, value) {
    if (!customCSharpSupportsLiveDiagnostics(parameterKey)) return null;
    const roslyn = window.RMLCSharp14Roslyn;
    if (typeof roslyn?.validateEditor !== "function") {
      throw new Error(customCSharpUiText(
        "custom_csharp.error.live_diagnostics_unavailable",
        "The isolated Roslyn live-diagnostics worker is unavailable. Reload the Builder."
      ));
    }
    return roslyn.validateEditor(parameterKey, value);
  }

function setCustomCSharpLiveValidationPending(nodeId, pending) {
    const id = String(nodeId || "");
    if (pending) customCSharpLivePendingNodes.add(id);
    else customCSharpLivePendingNodes.delete(id);
    for (const editor of customCSharpDetachedEditors.values()) {
      if (editor?.nodeId === id && customCSharpEditorRecordActive(editor)) {
        editor.setValidationPending?.(pending);
      }
    }
  }

function customCSharpLiveJobCurrent(job) {
    return customCSharpProjectEpoch === job.projectEpoch &&
      customCSharpLiveDiagnosticRevisions.get(job.key) === job.revision &&
      String(customCSharpEditorNode(job.nodeId)?.parameters?.[job.parameterKey] ?? "") === job.source;
  }

function drainCustomCSharpLiveDiagnostics() {
    if (customCSharpLiveDiagnosticRunning) return;
    const job = [...customCSharpLiveDiagnosticJobs.values()].find(candidate => candidate.ready);
    if (!job) return;
    customCSharpLiveDiagnosticJobs.delete(job.key);
    if (!customCSharpLiveJobCurrent(job)) {
      drainCustomCSharpLiveDiagnostics();
      return;
    }
    customCSharpLiveDiagnosticRunning = job;
    void validateCustomCSharpValueLive(job.parameterKey, job.source)
      .then(diagnostics => {
        if (diagnostics === null || !customCSharpLiveJobCurrent(job)) return;
        customCSharpLiveValidatedValues.set(job.key, job.source);
        setCustomCSharpLiveDiagnosticSnapshot(job.nodeId, diagnostics, { logOutput: true });
        setCustomCSharpLiveValidationPending(job.nodeId, false);
      })
      .catch(error => {
        if (!customCSharpLiveJobCurrent(job)) return;
        setCustomCSharpLiveDiagnosticSnapshot(job.nodeId, [
          customCSharpUiFormat(
            "custom_csharp.error.live_diagnostics_failed",
            { error: error instanceof Error ? error.message : String(error) },
            `Roslyn live diagnostics failed: ${error instanceof Error ? error.message : String(error)}`
          )
        ], { logOutput: true });
        setCustomCSharpLiveValidationPending(job.nodeId, false);
      })
      .finally(() => {
        if (customCSharpLiveDiagnosticRunning === job) customCSharpLiveDiagnosticRunning = null;
        drainCustomCSharpLiveDiagnostics();
      });
  }

function cancelCustomCSharpLiveDiagnostics(nodeId, parameterKey) {
    const key = customCSharpDetachedEditorKey(nodeId, parameterKey);
    customCSharpLiveDiagnosticJobs.delete(key);
    customCSharpLiveDiagnosticRevisions.set(key,
      (customCSharpLiveDiagnosticRevisions.get(key) || 0) + 1);
    setCustomCSharpLiveValidationPending(nodeId, false);
  }

function scheduleCustomCSharpLiveDiagnostics(
    node, specification, value
  ) {
    const parameterKey = String(specification?.key || "code");
    if (!customCSharpSupportsLiveDiagnostics(parameterKey)) return false;
    const nodeId = String(node?.id || "");
    const key = customCSharpDetachedEditorKey(nodeId, parameterKey);
    const revision = (customCSharpLiveDiagnosticRevisions.get(key) || 0) + 1;
    customCSharpLiveDiagnosticRevisions.set(key, revision);
    const previous = customCSharpLiveDiagnosticJobs.get(key);
    customCSharpLiveDiagnosticJobs.set(key, {
      key, nodeId, parameterKey, revision, source: String(value ?? ""),
      projectEpoch: customCSharpProjectEpoch, ready: true
    });
    setCustomCSharpLiveValidationPending(nodeId, true);
    window.RMLScheduleTask(drainCustomCSharpLiveDiagnostics);
    return true;
  }

function cancelCustomCSharpEditorPersistence() {
    const wasDirty = customCSharpEditorPersistenceDirty;
    customCSharpEditorPersistenceDirty = false;
    return wasDirty;
  }

function flushCustomCSharpEditorPersistence() {
    if (!customCSharpEditorPersistenceDirty) return false;
    cancelCustomCSharpEditorPersistence();
    refreshDisplayValueNodes();
    scheduleGraphPersistenceAfterPaint({
      refreshGeneratedOutput: true,
      refreshCompositeActions: true,
      mutationClass: "parameter",
      acceptedMutation:
        currentAcceptedGraphDocumentMutation(
          "parameter"
        )
    });
    return true;
  }

function markCustomCSharpEditorPersistenceDirty() {
    if (typeof markGraphContentMutation === "function") {
      markGraphContentMutation();
    } else if (typeof graphContentMutationSequence === "number") {
      graphContentMutationSequence += 1;
    }
    if (!customCSharpEditorPersistenceDirty) {
      persistSchedule += 1;
      customCSharpEditorPersistenceDirty = true;
      bridge.markGeneratedOutputPending?.();
    }
  }

function queueCustomCSharpEditorPersistence() {
    if (!customCSharpEditorPersistenceDirty) {
      return false;
    }
    const epoch = customCSharpProjectEpoch;
    window.RMLScheduleTask(() => {
      if (epoch === customCSharpProjectEpoch) flushCustomCSharpEditorPersistence();
    });
    return true;
  }

function scheduleCustomCSharpEditorPersistence() {
    markCustomCSharpEditorPersistenceDirty();
    return queueCustomCSharpEditorPersistence();
  }

function setCustomCSharpSynchronizationStatus(
    nodeId,
    status,
    options = {}
  ) {
    const id = String(nodeId || "");
    if (!id) return;
    if (status) {
      customCSharpSynchronizationStatus.set(
        id,
        String(status)
      );
      appendCustomCSharpDebugOutput(
        id,
        status,
        options
      );
    } else {
      customCSharpSynchronizationStatus.delete(id);
    }
    if (graphTransitionWorkSession) {
      const progress = Number(
        options.progress
      );
      window.RMLBuilderWork?.update?.(
        graphTransitionWorkSession,
        {
          detail: status
            ? String(status)
            : window.RMLI18n.t("ui.literal.356c9e23044a"),
          ...(
            Number.isFinite(progress)
              ? { progress }
              : {}
          )
        }
      );
      updateCustomCSharpSynchronizationToast(
        id,
        ""
      );
    } else {
      updateCustomCSharpSynchronizationToast(
        id,
        status
      );
    }
    for (const editor of
      customCSharpDetachedEditors.values()) {
      if (
        editor?.nodeId === id &&
        customCSharpEditorRecordActive(editor) &&
        typeof editor.setStatus === "function"
      ) {
        editor.setStatus({
          message: status
            ? customCSharpUiFormat(
                "custom_csharp.status.with_detail",
                { status: String(status) },
                `Custom C# · ${String(status)}`
              )
            : customCSharpUiText(
                "custom_csharp.status.synchronized",
                "Synchronized with Builder"
              ),
          tone: options.tone || "info"
        });
      }
    }
    updateCustomCSharpSynchronizationControl(id);
    updatePackButton();
  }

function updateCustomCSharpSynchronizationControl(
    nodeId
  ) {
    const id = String(nodeId || "");
    if (!id || !dom.inspectorContent) {
      return;
    }

    const buttons =
      dom.inspectorContent.querySelectorAll(
        `[${CUSTOM_CSHARP_ACTION_NODE_ATTRIBUTE}="${CSS.escape(id)}"]`
      );
    if (buttons.length === 0) {
      return;
    }

    const node =
      customCSharpEditorNodeCandidates(
        id
      )[0] || null;
    if (!node) {
      return;
    }

    for (const button of buttons) {
      if (
        button instanceof
          HTMLButtonElement
      ) {
        applyCustomCSharpSynchronizationControl(
          button,
          node
        );
      }
    }
  }

function applyCustomCSharpSynchronizationControl(
    button,
    node
  ) {
    if (
      !(button instanceof HTMLButtonElement) ||
      !node
    ) {
      return false;
    }

    const synchronizing =
      customCSharpSynchronizations.has(
        String(node.id || "")
      );
    const openingAfterSynchronization =
      synchronizing &&
      customCSharpForegroundSynchronizationTokens.has(
        String(node.id || "")
      );
    const needsOptimization =
      customCSharpFileNeedsOptimization(
        node
      );
    const state = synchronizing
      ? openingAfterSynchronization
        ? "opening"
        : "synchronizing"
      : needsOptimization
        ? "dirty"
        : "synchronized";
    const label = synchronizing
      ? openingAfterSynchronization
        ? window.RMLI18n.t("js.presentation.2b495039d30e")
        : window.RMLI18n.t("ui.literal.0e07427689f6")
      : needsOptimization
        ? window.RMLI18n.t("ui.literal.392d681e8615")
        : window.RMLI18n.t("ui.literal.3bd6b1342ed6");
    const actionId = synchronizing
      ? "synchronizing-node-graph"
      : needsOptimization
        ? "optimize-open-node-graph"
        : "open-node-graph";
    if (button.getAttribute("aria-label") !== label || button.dataset.actionId !== actionId) {
      setInspectorButtonContent(button, label, actionId);
    }
    button.setAttribute(
      "aria-label",
      label
    );
    button.setAttribute(
      "aria-busy",
      synchronizing ? "true" : "false"
    );
    button.dataset
      .customCSharpSynchronizationState =
      state;
    return true;
  }

function updateCustomCSharpSynchronizationToast(
    nodeId,
    status
  ) {
    if (
      !graph?.active ||
      !runtimeGraphViewActive
    ) {
      return;
    }

    const toast =
      ensureGraphViewportToast();
    const id = String(nodeId || "");
    if (status) {
      toast.dataset
        .rmlCustomCSharpOperation = id;
      toast.textContent =
        customCSharpUiFormat(
          "custom_csharp.status.with_detail",
          { status: String(status) },
          `Custom C# · ${String(status)}`
        );
      toast.className =
        "rml-graph-toast progress";
      toast.setAttribute(
        "role",
        "status"
      );
      toast.setAttribute(
        "aria-live",
        "polite"
      );
      toast.hidden = false;
      return;
    }

    if (
      toast.dataset
        .rmlCustomCSharpOperation === id
    ) {
      delete toast.dataset
        .rmlCustomCSharpOperation;
      toast.hidden = true;
    }
  }

function cancelCustomCSharpSynchronization(
    nodeId
  ) {
    const id = String(nodeId || "");
    const controller =
      customCSharpSynchronizationControllers.get(
        id
      );
    if (!controller) return false;

    const error = new DOMException(
      window.RMLI18n.t("ui.literal.90e2466e1463"),
      "AbortError"
    );
    customCSharpForegroundSynchronizationTokens.delete(
      id
    );
    setCustomCSharpSynchronizationStatus(
      id,
      customCSharpUiText(
        "custom_csharp.status.cancelling",
        "Cancelling…"
      ),
      {
        tone: "warning",
        source: "Builder"
      }
    );
    controller.abort(error);
    customCSharpBuildWorkers
      .get(id)
      ?.abort?.(error);

    return true;
  }

function customCSharpCancellable(
    promise,
    signal = null
  ) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (callback, value) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener?.(
          "abort",
          handleAbort
        );
        callback(value);
      };
      const handleAbort = () =>
        finish(
          reject,
          signal?.reason ||
            new DOMException(
              window.RMLI18n.t("ui.literal.90e2466e1463"),
              "AbortError"
            )
        );
      if (signal?.aborted) {
        handleAbort();
        return;
      }
      signal?.addEventListener?.(
        "abort",
        handleAbort,
        { once: true }
      );
      Promise.resolve(promise).then(
        value => finish(resolve, value),
        error => finish(reject, error)
      );
    });
  }

function customCSharpWorkerTransport() {
    const transport =
      window.RMLGraphCodegenTransport;
    if (
      transport?.version !== 1 ||
      typeof transport.stream !== "function" ||
      typeof transport.createDecoder !== "function" ||
      typeof transport.decode !== "function" ||
      typeof transport.finish !== "function" ||
      typeof transport.projectCatalog !== "function"
    ) {
      throw new Error(
        window.RMLI18n.t("ui.literal.cf57b88b0c7a")
      );
    }
    return transport;
  }

async function customCSharpSourceCatalogTokens(
    source,
    isCurrent
  ) {
    const text = String(source || "");
    const identifiers = new Set();
    let hasIndexer = false;
    for (
      let offset = 0;
      offset < text.length;
      offset +=
        CUSTOM_CSHARP_CATALOG_SOURCE_CHUNK
    ) {
      if (!isCurrent()) {
        throw new DOMException(
          window.RMLI18n.t("ui.literal.4f23eb11b20d"),
          "AbortError"
        );
      }
      const start = Math.max(0, offset - 256);
      const chunk = text.slice(
        start,
        offset +
          CUSTOM_CSHARP_CATALOG_SOURCE_CHUNK
      );
      hasIndexer = hasIndexer ||
        chunk.includes("[");
      for (const match of chunk.matchAll(
        /@?[\p{L}_][\p{L}\p{N}_]*/gu
      )) {
        identifiers.add(
          String(match[0] || "")
            .replace(/^@/, "")
        );
      }
      if ((offset / CUSTOM_CSHARP_CATALOG_SOURCE_CHUNK) % 8 === 0) {
        await yieldBuilderTask();
      }
    }
    return { identifiers, hasIndexer };
  }

function customCSharpCatalogProjectionSnapshot() {
    const catalog =
      window.RMLResoniteApiCatalog ||
      window.RMLFrooxComponentCatalog ||
      null;
    if (!catalog || typeof catalog !== "object") {
      return null;
    }
    const report =
      window.RMLApiNodeFactoryReport;
    const index =
      window.RMLApiCatalogProjectionIndex;
    const catalogFingerprint = String(
      catalog.catalogFingerprint ||
      catalog.assemblyFingerprint ||
      ""
    );
    const reportFingerprint = String(
      report?.catalogFingerprint || ""
    );
    const indexRevision = Number(
      report?.catalogProjectionRevision
    ) || 0;
    if (
      report?.verificationPassed !== true ||
      index?.version !== 1 ||
      !Object.isFrozen(index) ||
      index.catalog !== catalog ||
      index.report !== report ||
      !catalogFingerprint ||
      reportFingerprint !== catalogFingerprint ||
      String(index.catalogFingerprint || "") !==
        reportFingerprint ||
      String(index.engineVersion || "") !==
        String(report.engineVersion || "") ||
      indexRevision <= 0 ||
      Number(index.revision) !==
        indexRevision ||
      typeof index.customCSharpByIdentifier
        ?.select !== "function" ||
      !Object.isFrozen(
        index.customCSharpByIdentifier
      ) ||
      typeof index.typeByName?.has !== "function" ||
      typeof index.typeByName?.get !== "function" ||
      typeof index.enumByName?.has !== "function" ||
      typeof index.genericTypeByShape?.has !== "function"
    ) {
      return null;
    }
    return {
      catalog,
      report,
      index,
      catalogFingerprint,
      indexRevision
    };
  }

function customCSharpCatalogStampFromProjectionSnapshot(
    snapshot
  ) {
    if (!snapshot) {
      return customCSharpEmptyCatalogStamp();
    }
    return {
      fingerprint: String(
        snapshot.catalogFingerprint || ""
      ),
      engineVersion: String(
        snapshot.report?.engineVersion || ""
      ),
      source: String(
        snapshot.report?.catalogSource || ""
      ),
      definitionRevision: Number(
        snapshot.index?.definitionRevision || 0
      )
    };
  }

async function customCSharpWorkerSupport(
    source,
    options,
    isCurrent
  ) {
    if (options?.disableCatalogNodes === true) {
      return {
        catalog: null,
        requirements: [],
        catalogStamp:
          currentCustomCSharpCatalogStamp(),
        catalogBypass: true
      };
    }
    const transport =
      customCSharpWorkerTransport();
    const activeCatalog =
      window.RMLResoniteApiCatalog ||
      window.RMLFrooxComponentCatalog ||
      null;
    if (!activeCatalog) {
      return {
        catalog: null,
        requirements: [],
        catalogStamp:
          customCSharpEmptyCatalogStamp(),
        catalogBypass: false
      };
    }

    const sourceTokens =
      await customCSharpSourceCatalogTokens(
        source,
        isCurrent
      );
    if (!isCurrent()) {
      throw new DOMException(
        window.RMLI18n.t("ui.literal.4f23eb11b20d"),
        "AbortError"
      );
    }

    let snapshot =
      customCSharpCatalogProjectionSnapshot();
    if (!snapshot) {
      await yieldBuilderTask();
      if (!isCurrent()) {
        throw new DOMException(
          window.RMLI18n.t("ui.literal.4f23eb11b20d"),
          "AbortError"
        );
      }
      snapshot =
        customCSharpCatalogProjectionSnapshot();
    }
    if (!snapshot) {
      return {
        catalog: null,
        requirements: [],
        catalogStamp:
          customCSharpEmptyCatalogStamp(),
        catalogBypass: false
      };
    }

    const catalogStamp =
      customCSharpCatalogStampFromProjectionSnapshot(
        snapshot
      );

    let requirementList;
    try {
      requirementList =
        snapshot.index
          .customCSharpByIdentifier
          .select(
            sourceTokens.identifiers,
            sourceTokens.hasIndexer
          );
      if (
        !Array.isArray(requirementList) ||
        !Object.isFrozen(requirementList)
      ) {
        throw new Error(
          window.RMLI18n.t("ui.literal.3a7d98ffd045")
        );
      }
    } catch (error) {
      if (!isCurrent()) throw error;
      return {
        catalog: null,
        requirements: [],
        catalogStamp,
        catalogBypass: false
      };
    }
    if (!isCurrent()) {
      throw new DOMException(
        window.RMLI18n.t("ui.literal.4f23eb11b20d"),
        "AbortError"
      );
    }
    if (requirementList.length === 0) {
      return {
        catalog: null,
        requirements: [],
        catalogStamp,
        catalogBypass: false
      };
    }

    if (!isCurrent()) {
      throw new DOMException(
        window.RMLI18n.t("ui.literal.4f23eb11b20d"),
        "AbortError"
      );
    }
    let projection;
    try {
      projection =
        await transport.projectCatalog(
          snapshot.catalog,
          requirementList,
          snapshot.index
        );
    } catch (error) {
      if (!isCurrent()) throw error;
      return {
        catalog: null,
        requirements: [],
        catalogStamp,
        catalogBypass: false
      };
    }
    if (!isCurrent()) {
      throw new DOMException(
        window.RMLI18n.t("ui.literal.4f23eb11b20d"),
        "AbortError"
      );
    }
    return {
      catalog: projection,
      requirements: requirementList,
      catalogStamp,
      catalogBypass: false
    };
  }

function buildCustomCSharpFragmentInWorker(nodeId, source, parseResult, options) {
    if (typeof Worker !== "function") {
      return Promise.reject(
        new Error(
          window.RMLI18n.t("ui.literal.d678e23544d6")
        )
      );
    }
    let transport;
    try {
      transport = customCSharpWorkerTransport();
    } catch (error) {
      return Promise.reject(error);
    }
    const previous = customCSharpBuildWorkers.get(nodeId);
    if (previous) {
      previous.abort(
        new DOMException(
          window.RMLI18n.t("ui.literal.7da0651ee800"),
          "AbortError"
        )
      );
    }
    const worker = new Worker(
      new URL(
        "js/workers/graph_codegen_worker.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&outline-optional=1&factory=43&wired-generic-types=1&dynamic-type-publication=2&composite-generic-wires=2&wire-point-refresh=1&generic-type-guidance=1&roslyn-inspector=1&roslyn-syntax-kind=1&roslyn-token-edit=1&syntax-value=1",
        document.baseURI
      ),
      { name: "rml-custom-csharp-builder" }
    );
    const requestId = `custom-csharp-${++customCSharpBuildRequestSequence}`;
    return new Promise((resolve, reject) => {
      let settled = false;
      let resultDecoder = null;
      let catalogStamp =
        customCSharpEmptyCatalogStamp();
      let catalogBypass = false;
      const settle = (callback, value) => {
        if (settled) return;
        settled = true;
        if (customCSharpBuildWorkers.get(nodeId) === record) {
          customCSharpBuildWorkers.delete(nodeId);
        }
        worker.terminate();
        callback(value);
      };
      const record = {
        worker,
        abort(error) {
          settle(reject, error);
        }
      };
      customCSharpBuildWorkers.set(nodeId, record);
      const isCurrent = () => Boolean(
        !settled &&
        customCSharpBuildWorkers.get(nodeId) ===
          record
      );
      const succeed = fragment => settle(
        resolve,
        {
          fragment,
          catalogStamp,
          catalogBypass
        }
      );
      const fail = (
        error,
        sourceLabel = "Worker"
      ) => {
        if (error?.name === "AbortError") {
          settle(reject, error);
          return;
        }
        const diagnostics = [
          ...(Array.isArray(
            error?.diagnostics
          )
            ? error.diagnostics
            : []),
          error?.message,
          error?.stack
        ]
          .map(diagnostic =>
            String(
              diagnostic?.message ||
                diagnostic ||
                ""
            ).trim()
          )
          .filter(Boolean);
        const message =
          diagnostics[0] ||
          window.RMLI18n.t("ui.literal.6cba60c04d9f");
        setCustomCSharpDiagnostics(
          nodeId,
          diagnostics.length > 0
            ? diagnostics
            : [message],
          { source: sourceLabel }
        );
        appendCustomCSharpDebugOutput(
          nodeId,
          message,
          {
            tone: "error",
            source: sourceLabel
          }
        );
        settle(reject, new Error(message));
      };
      worker.addEventListener("message", event => {
        const response = event.data || {};
        if (response.id !== requestId) return;
        if (response.progress === true) {
          const completed = Number(
            response.workCompleted
          );
          const total = Number(
            response.workTotal
          );
          const countedWork =
            Number.isFinite(completed) &&
            Number.isFinite(total) &&
            total > 0
              ? ` ${Math.min(
                  total,
                  Math.max(0, completed)
                ).toLocaleString(
                  window.RMLI18n?.language ||
                    undefined
                )} / ${total.toLocaleString(
                  window.RMLI18n?.language ||
                    undefined
                )}`
              : "";
          setCustomCSharpSynchronizationStatus(
            nodeId,
            `${String(
              response.message ||
                window.RMLI18n.t("ui.literal.7c498a969008")
            )}${countedWork}`,
            {
              source: "Worker",
              progress:
                Number(
                  response.graphProgress
                )
            }
          );
          return;
        }
        if (response.operation === "resultStart") {
          resultDecoder =
            transport.createDecoder();
          return;
        }
        if (response.operation === "resultChunk") {
          try {
            resultDecoder =
              resultDecoder ||
              transport.createDecoder();
            transport.decode(
              resultDecoder,
              response.tokens
            );
          } catch (error) {
            fail(error);
          }
          return;
        }
        if (response.operation === "resultEnd") {
          try {
            const fragment = transport.finish(
              resultDecoder
            );
            if (fragment?.ok === true) {
              succeed(fragment);
            } else {
              fail({
                message:
                  fragment?.diagnostics?.[0] ||
                  window.RMLI18n.t("ui.literal.6cba60c04d9f"),
                diagnostics:
                  fragment?.diagnostics || []
              });
            }
          } catch (error) {
            fail(error);
          }
          return;
        }
        if (
          response.ok === true &&
          response.result?.ok === true
        ) {
          succeed(response.result);
          return;
        }
        fail({
          message:
            response.error?.message ||
            response.result?.diagnostics?.[0] ||
            window.RMLI18n.t("ui.literal.6cba60c04d9f"),
          stack: response.error?.stack,
          diagnostics:
            response.result?.diagnostics || []
        });
      });
      worker.addEventListener("error", event => {
        const message =
          event.message ||
          window.RMLI18n.t("ui.literal.68fb750415a9");
        const location = [
          event.filename,
          Number.isFinite(event.lineno)
            ? `line ${event.lineno}`
            : "",
          Number.isFinite(event.colno)
            ? `column ${event.colno}`
            : ""
        ]
          .filter(Boolean)
          .join(": ");
        fail({
          message,
          diagnostics: location
            ? [message, location]
            : [message]
        });
      });
      worker.addEventListener(
        "messageerror",
        () => {
          fail({
            name: "DataCloneError",
            message:
              window.RMLI18n.t("ui.auto.a342a6402aad")
          });
        }
      );
      void (async () => {
        const [payloadTransport, support] =
          await Promise.all([
            transport.stream(
              worker,
              requestId,
              "payload",
              {
                source: String(source || ""),
                parseResult,
                options: options || {}
              },
              { isCurrent }
            ),
            customCSharpWorkerSupport(
              source,
              options || {},
              isCurrent
            )
          ]);
        if (!isCurrent()) {
          throw new DOMException(
            window.RMLI18n.t("ui.literal.7da0651ee800"),
            "AbortError"
          );
        }
        catalogStamp = support.catalogStamp ||
          customCSharpEmptyCatalogStamp();
        catalogBypass =
          support.catalogBypass === true;
        const supportTransport =
          await transport.stream(
            worker,
            requestId,
            "support",
            {
              catalog: support.catalog,
              requirements:
                support.requirements
            },
            { isCurrent }
          );
        if (!isCurrent()) {
          throw new DOMException(
            window.RMLI18n.t("ui.literal.7da0651ee800"),
            "AbortError"
          );
        }
        setCustomCSharpSynchronizationStatus(
          nodeId,
          customCSharpUiFormat(
            "custom_csharp.status.worker_input",
            {
              chunks: (payloadTransport.chunks + supportTransport.chunks).toLocaleString(window.RMLI18n?.language || undefined),
              contracts: support.requirements.length.toLocaleString(window.RMLI18n?.language || undefined)
            },
            `Worker: received bounded input (${payloadTransport.chunks + supportTransport.chunks} chunks, ${support.requirements.length.toLocaleString()} candidate API contracts)…`
          ),
          { source: "Worker" }
        );
        worker.postMessage({
          id: requestId,
          operation:
            "customCSharpStreamCommit"
        });
      })().catch(error => fail(error));
    });
  }

function currentCustomCSharpCatalogStamp() {
    return customCSharpCatalogStampFromProjectionSnapshot(
      customCSharpCatalogProjectionSnapshot()
    );
  }

  function customCSharpStoredGraphMetadataMatches(
    stored,
    sourceHash,
    optimizerVersion,
    catalogStamp = null
  ) {
    const hasImportedSyntax =
      Array.isArray(stored?.nodes) &&
      stored.nodes.some(
        node =>
          String(node?.operatorId || "") !==
          "csharp.customFileOutput"
      );
    return Boolean(
      stored &&
      hasImportedSyntax &&
      stored.importedSource === true &&
      stored.sourceEditedInInspector !== true &&
      String(stored.sourceHash || "") ===
        String(sourceHash || "") &&
      Number(stored.optimizerVersion || 0) ===
        Number(optimizerVersion || 0) &&
      (
        !String(catalogStamp?.fingerprint || "") ||
        customCSharpCatalogStampMatches(
          customCSharpStoredGraphCatalogStamp(
            stored
          ),
          catalogStamp
        )
      )
    );
  }

async function customCSharpRetryCatalogChanges(
    operation,
    signal = null
  ) {
    for (;;) {
      try {
        return await operation();
      } catch (error) {
        if (!customCSharpIsCatalogRetryError(error)) {
          throw error;
        }
        if (signal?.aborted) {
          throw signal.reason ||
            new DOMException(
              window.RMLI18n.t(
                "ui.literal.90e2466e1463"
              ),
              "AbortError"
            );
        }
        await yieldBuilderTask();
      }
    }
  }

function customCSharpFileNeedsOptimization(node) {
    if (
      !node ||
      node.operatorId !== "csharp.file" ||
      !["", "file"].includes(
        String(node.parameters?.mode || "")
      )
    ) {
      return false;
    }
    const source = String(node.parameters?.source || "");
    if (!source.trim()) return false;
    const existing =
      activeGraphCustomCSharpFileRegistry()[
        node.id
      ];
    if (
      existing &&
      existing.importedSource !== true &&
      existing.sourceEditedInInspector !== true
    ) {
      return false;
    }
    if (existing?.sourceEditedInInspector === true) return true;
    const visualCSharp = window.RMLVisualCSharp;
    if (!existing || !visualCSharp) return true;
    const sourceHash =
      visualCSharp.sourceHash?.(source) ||
      hashText(source);
    return !customCSharpStoredGraphMetadataMatches(
      existing,
      sourceHash,
      visualCSharp.version,
      currentCustomCSharpCatalogStamp()
    );
  }

async function openCustomCSharpFileGraphSynced(nodeId, options = {}) {
    const normalizedNodeId = String(nodeId || "");
    const openAfterSync =
      options.openAfterSync !== false;
    const workSession = openAfterSync
      ? beginGraphTransitionWork({
          kicker: window.RMLI18n.t("ui.text.ba090b5e07cf"),
          title: window.RMLI18n.t("ui.auto.56d201fa0b9c"),
          message:
            window.RMLI18n.t("ui.auto.6554e2ad75b4"),
          detail:
            window.RMLI18n.t("ui.literal.89c5836716cb"),
          progress: 18
        })
      : 0;
    try {
    if (workSession) {
      await window.RMLBuilderWork?.paint?.();
    }
    const previousTask =
      customCSharpSynchronizationTasks.get(
        normalizedNodeId
      );
    if (
      openAfterSync &&
      graph &&
      !customCSharpEditor
    ) {
      const owner = findGraphNode(
        normalizedNodeId
      );
      const definition = owner
        ? nodeDefinition(owner)
        : null;
      if (
        owner &&
        definition?.customCSharpFile === true
      ) {
        const source = String(
          owner.parameters?.source || ""
        );
        const synchronizeAfterOpening =
          customCSharpFileNeedsOptimization(
            owner
          );
        if (
          !synchronizeAfterOpening ||
          !source.trim()
        ) {
          const opened =
            await openCustomCSharpFileGraphReady(
              normalizedNodeId
            );
          if (opened) {
            rememberStoredCustomCSharpReopenIdentity(
              normalizedNodeId,
              owner,
              {
                sourceValidated:
                  owner.parameters?.source
                    ? true
                    : false
              }
            );
          }
          return opened;
        }
      }
    }
    if (previousTask) {
      if (openAfterSync) {
        const promotionToken = Symbol(
          "custom-csharp-open"
        );
        customCSharpForegroundSynchronizationTokens.set(
          normalizedNodeId,
          promotionToken
        );
        updateCustomCSharpSynchronizationControl(
          normalizedNodeId
        );
        try {
          await previousTask;
        } catch {}
        if (
          customCSharpForegroundSynchronizationTokens.get(
            normalizedNodeId
          ) !== promotionToken
        ) {
          return false;
        }
        customCSharpForegroundSynchronizationTokens.delete(
          normalizedNodeId
        );
        updateCustomCSharpSynchronizationControl(
          normalizedNodeId
        );
        if (
          !graph ||
          customCSharpEditor ||
          !findGraphNode(normalizedNodeId)
        ) {
          return false;
        }
        return await openCustomCSharpFileGraphSynced(
          normalizedNodeId,
          options
        );
      }
      if (options.quiet === true) {
        if (
          customCSharpForegroundSynchronizationTokens.has(
            normalizedNodeId
          )
        ) {
          return false;
        }
        cancelCustomCSharpSynchronization(
          normalizedNodeId
        );
        try {
          await previousTask;
        } catch {}
      } else {
        return false;
      }
    }

    if (
      graph &&
      !customCSharpEditor &&
      customCSharpStoredGraphReopenIdentityMatches(
        normalizedNodeId
      )
    ) {
      return openAfterSync
        ? await openCustomCSharpFileGraphReady(
            normalizedNodeId
          )
        : true;
    }

    const controller =
      new AbortController();
    const foregroundToken = openAfterSync
      ? Symbol("custom-csharp-open")
      : null;
    if (foregroundToken) {
      customCSharpForegroundSynchronizationTokens.set(
        normalizedNodeId,
        foregroundToken
      );
    }
    customCSharpSynchronizationControllers.set(
      normalizedNodeId,
      controller
    );
    customCSharpSynchronizations.add(
      normalizedNodeId
    );
    const synchronizationEpoch =
      customCSharpProjectEpoch;
    setCustomCSharpDiagnostics(
      normalizedNodeId,
      []
    );
    setCustomCSharpSynchronizationStatus(
      normalizedNodeId,
      window.RMLI18n.t("ui.literal.f2b91ab15b92"),
      {
        source: "Builder",
        progress: 3
      }
    );
    const task =
      customCSharpRetryCatalogChanges(
        () =>
          synchronizeCustomCSharpFileGraph(
            normalizedNodeId,
            options,
            synchronizationEpoch,
            controller.signal
          ),
        controller.signal
      );
    customCSharpSynchronizationTasks.set(
      normalizedNodeId,
      task
    );
    try {
      return await task;
    } finally {
      if (
        customCSharpSynchronizationTasks.get(
          normalizedNodeId
        ) === task
      ) {
        customCSharpSynchronizationTasks.delete(
          normalizedNodeId
        );
        customCSharpSynchronizationControllers.delete(
          normalizedNodeId
        );
        customCSharpSynchronizations.delete(
          normalizedNodeId
        );
        if (
          foregroundToken &&
          customCSharpForegroundSynchronizationTokens.get(
            normalizedNodeId
          ) === foregroundToken
        ) {
          customCSharpForegroundSynchronizationTokens.delete(
            normalizedNodeId
          );
        }
        setCustomCSharpSynchronizationStatus(
          normalizedNodeId,
          ""
        );
        if (
          customCSharpSynchronizations.size ===
          0
        ) {
          restoreSavedPresentationIfReady();
        }
      }
    }
    } finally {
      finishGraphTransitionWork(workSession);
    }
  }

async function synchronizeCustomCSharpFileGraph(
    nodeId,
    options = {},
    synchronizationEpoch = customCSharpProjectEpoch,
    signal = null
  ) {
    const assertCurrentProject = () => {
      if (signal?.aborted) {
        throw signal.reason ||
          new DOMException(
            window.RMLI18n.t("ui.literal.90e2466e1463"),
            "AbortError"
          );
      }
      if (
        synchronizationEpoch !==
        customCSharpProjectEpoch
      ) {
        throw new DOMException(
          window.RMLI18n.t("ui.literal.e33a5f6e3199"),
          "AbortError"
        );
      }
    };
    assertCurrentProject();
    if (!graph) return false;
    const openAfterSync =
      options.openAfterSync !== false;
    const requestedOwnerBinding =
      options.ownerBinding || null;
    const ownerLocation =
      requestedOwnerBinding &&
      customCSharpOwnerBindingAttached(
        requestedOwnerBinding
      )
        ? {
            node:
              requestedOwnerBinding.owner,
            document:
              requestedOwnerBinding.document
          }
        : typeof customCSharpEditorNodeLocations ===
            "function"
          ? customCSharpEditorNodeLocations(
              nodeId
            ).find(location =>
              !customCSharpEditor &&
              findGraphNode(nodeId) ===
                location.node
            )
          : !customCSharpEditor &&
              findGraphNode(nodeId)
            ? {
                node: findGraphNode(nodeId),
                document:
                  typeof apiCompositeEditorOwnerPath ===
                    "function" &&
                  apiCompositeEditorOwnerPath()
                    .length > 0 &&
                  typeof apiCompositeEditorDocument ===
                    "function"
                    ? apiCompositeEditorDocument(
                        apiCompositeEditor
                      )
                    : graph
              }
            : null;
    const owner = ownerLocation?.node || null;
    const synchronizationOwnerDocument =
      ownerLocation?.document || null;
    const activeOwnerCustomEditor = Boolean(
      customCSharpEditor &&
      customCSharpEditor.openOwner === owner &&
      customCSharpEditor.openOwnerDocument ===
        synchronizationOwnerDocument
    );
    if (
      !owner ||
      !synchronizationOwnerDocument ||
      customCSharpEditor &&
        !activeOwnerCustomEditor ||
      activeOwnerCustomEditor &&
        openAfterSync
    ) {
      return false;
    }
    if (
      openAfterSync &&
      !commitApiCompositeEditorBeforeCustomOpen()
    ) {
      return false;
    }
    const quiet = options.quiet === true;
    const definition = owner ? nodeDefinition(owner) : null;
    if (!owner || definition?.customCSharpFile !== true) return false;
    const ownerId = owner.id;
    const currentBoundOwner = () =>
      (
        activeOwnerCustomEditor
          ? customCSharpEditor?.mainView?.nodes
          : synchronizationOwnerDocument?.nodes
      )?.find(candidate =>
          candidate === owner
        ) || null;
    const synchronizationOwnerPath =
      requestedOwnerBinding
        ? Object.freeze([
            ...requestedOwnerBinding.ownerPath
          ])
        : typeof apiCompositeEditorOwnerPath ===
            "function"
        ? Object.freeze([
            ...apiCompositeEditorOwnerPath()
          ])
        : Object.freeze([]);
    const originalOwnerRegistryPropertyPresent =
      Object.hasOwn(
        synchronizationOwnerDocument,
        "customCSharpFiles"
      );
    const originalOwnerRegistryPropertyValue =
      synchronizationOwnerDocument
        ?.customCSharpFiles;
    let expectedOwnerRegistryPropertyPresent =
      originalOwnerRegistryPropertyPresent;
    let expectedOwnerRegistryPropertyValue =
      originalOwnerRegistryPropertyValue;
    let ownerRegistry =
      originalOwnerRegistryPropertyValue &&
      typeof originalOwnerRegistryPropertyValue ===
        "object" &&
      !Array.isArray(
        originalOwnerRegistryPropertyValue
      )
        ? originalOwnerRegistryPropertyValue
        : null;
    let ownerRegistryCreated = false;
    const synchronizationOwnerNodes =
      activeOwnerCustomEditor
        ? customCSharpEditor.mainView.nodes
        : synchronizationOwnerDocument.nodes;
    const synchronizationPreparationKey =
      customCSharpOpenPreparationKey(
        ownerId,
        synchronizationOwnerPath
      );
    const assertCurrentOwnerContext = () => {
      assertCurrentProject();
      const currentOwnerPath =
        requestedOwnerBinding
          ? requestedOwnerBinding.ownerPath
          : typeof apiCompositeEditorOwnerPath ===
              "function"
            ? apiCompositeEditorOwnerPath()
            : [];
      const currentOwnerDocument =
        requestedOwnerBinding
          ? requestedOwnerBinding.document
          : currentOwnerPath.length > 0 &&
              typeof apiCompositeEditorDocument ===
                "function"
            ? apiCompositeEditorDocument(
                apiCompositeEditor
              )
            : graph;
      const currentOwnerNodes =
        activeOwnerCustomEditor &&
        customCSharpEditor?.openOwner === owner &&
        customCSharpEditor?.openOwnerDocument ===
          currentOwnerDocument
          ? customCSharpEditor.mainView.nodes
          : currentOwnerDocument?.nodes;
      if (
        currentOwnerNodes !==
          synchronizationOwnerNodes ||
        currentOwnerNodes.find(
          candidate => candidate === owner
        ) !== owner ||
        currentOwnerDocument !==
          synchronizationOwnerDocument ||
        Object.hasOwn(
          synchronizationOwnerDocument,
          "customCSharpFiles"
        ) !==
          expectedOwnerRegistryPropertyPresent ||
        synchronizationOwnerDocument
          ?.customCSharpFiles !==
          expectedOwnerRegistryPropertyValue ||
        currentOwnerPath.length !==
          synchronizationOwnerPath.length ||
        currentOwnerPath.some(
          (value, index) =>
            value !==
              synchronizationOwnerPath[index]
        )
      ) {
        throw new DOMException(
          window.RMLI18n.t("ui.literal.e044f5fcd809"),
          "AbortError"
        );
      }
    };
    const createOwnerRegistry = () => {
      if (ownerRegistry) return ownerRegistry;
      ownerRegistry = {};
      synchronizationOwnerDocument
        .customCSharpFiles = ownerRegistry;
      ownerRegistryCreated = true;
      expectedOwnerRegistryPropertyPresent = true;
      expectedOwnerRegistryPropertyValue =
        ownerRegistry;
      return ownerRegistry;
    };
    const rollbackCreatedOwnerRegistry = () => {
      if (
        !ownerRegistryCreated ||
        synchronizationOwnerDocument
          ?.customCSharpFiles !== ownerRegistry ||
        Object.keys(ownerRegistry).length > 0
      ) {
        return false;
      }
      if (originalOwnerRegistryPropertyPresent) {
        synchronizationOwnerDocument
          .customCSharpFiles =
          originalOwnerRegistryPropertyValue;
      } else {
        delete synchronizationOwnerDocument
          .customCSharpFiles;
      }
      ownerRegistryCreated = false;
      ownerRegistry = null;
      expectedOwnerRegistryPropertyPresent =
        originalOwnerRegistryPropertyPresent;
      expectedOwnerRegistryPropertyValue =
        originalOwnerRegistryPropertyValue;
      return true;
    };
    const commitSynchronizedGraph =
      customGraph => {
        const registry = createOwnerRegistry();
        const initializeViewport = Boolean(
          Array.isArray(customGraph.nodes) &&
          !customCSharpPresentedNodeSets.has(
            customGraph.nodes
          )
        );
        if (Array.isArray(customGraph.nodes)) {
          customCSharpInitialViewportPendingNodeSets
            .add(customGraph.nodes);
        }
        registry[ownerId] = customGraph;
        if (activeOwnerCustomEditor) {
          applyGraphView(
            graphViewFrom(customGraph)
          );
          customCSharpEditor.openPreparation =
            null;
          customCSharpEditor.openStoredGraph =
            customGraph;
          customCSharpEditor.openOwnerSource =
            String(
              owner.parameters?.source || ""
            );
          customCSharpEditor.openNodes =
            graph.nodes;
          customCSharpEditor.openConnections =
            graph.connections;
          customCSharpEditor.openContentRevision =
            typeof graphViewContentRevision ===
              "function"
              ? graphViewContentRevision(
                  graph.nodes
                )
              : null;
          customCSharpEditor.openViewState =
            customCSharpOpenPreparationViewState();
          customCSharpEditor.reopenIdentity =
            null;
          customCSharpEditor.reopenIdentityReady =
            false;
          customCSharpPresentedNodeSets.add(
            graph.nodes
          );
          resetGraphRenderCaches();
          currentAnalysis = null;
          if (!customCSharpInlineEditorKey) {
            activateGraphMode();
          }
          if (initializeViewport) {
            customCSharpInitialViewportPendingNodeSets
              .delete(customGraph.nodes);
            requestCustomCSharpInitialViewport(
              customGraph,
              ownerId
            );
          }
        }
        return customGraph;
      };
    const source = String(owner.parameters?.source || "");
    if (!source.trim()) {
      const existingEmptyGraph =
        ownerRegistry?.[ownerId];
      const sourceReplacedExistingGraph =
        existingEmptyGraph
          ?.sourceEditedInInspector === true;
      const createdGraph =
        !existingEmptyGraph ||
        sourceReplacedExistingGraph;
      if (createdGraph) {
        const emptyGraph =
          createEmptyCustomCSharpFileGraph(
            owner
          );
        emptyGraph.importedSource = true;
        emptyGraph.sourceEditedInInspector =
          false;
        emptyGraph.sourceHash = hashText("");
        emptyGraph.optimizerVersion = Number(
          window.RMLVisualCSharp?.version || 0
        );
        const emptyCatalogStamp =
          currentCustomCSharpCatalogStamp();
        emptyGraph.catalogFingerprint =
          emptyCatalogStamp.fingerprint;
        emptyGraph.catalogEngineVersion =
          emptyCatalogStamp.engineVersion;
        emptyGraph.catalogSource =
          emptyCatalogStamp.source;
        emptyGraph.catalogDefinitionRevision =
          emptyCatalogStamp.definitionRevision;
        customCSharpValidatedSourceNodeSets.add(
          emptyGraph.nodes
        );
        commitSynchronizedGraph(emptyGraph);
      }
      if (createdGraph) {
        scheduleAcceptedGraphPersistenceAfterPaint({
          refreshGeneratedOutput: true,
          refreshCompositeActions: true,
          mutationClass: "topology"
        });
      }
      if (!openAfterSync) return true;
      const opened = await openCustomCSharpFileGraphReady(
        ownerId,
        signal
      );
      return opened;
    }

    const existingGraph =
      ownerRegistry?.[ownerId];
    if (
      existingGraph &&
      existingGraph.importedSource !== true &&
      existingGraph.sourceEditedInInspector !== true
    ) {
      if (!openAfterSync) return true;
      const opened = await openCustomCSharpFileGraphReady(
        ownerId,
        signal
      );
      return opened;
    }

    try {
      await window.RMLModNodesReady;
    } catch (error) {
      console.error(
        "Custom C# graph prerequisites failed to load.",
        error
      );
    }
    assertCurrentOwnerContext();

    const roslyn = window.RMLCSharp14Roslyn;
    const visualCSharp = window.RMLVisualCSharp;
    if (
      typeof roslyn?.parse !== "function" ||
      typeof visualCSharp?.createRoslynImportFragment !== "function" ||
      typeof visualCSharp?.createCustomCSharpFileGraphFromFragment !== "function"
    ) {
      console.error(
        "Custom C# graph prerequisites are unavailable after module readiness."
      );
      return false;
    }

      const initialCatalogStamp = currentCustomCSharpCatalogStamp();

    const sourceHash =
      visualCSharp.sourceHash?.(source) ||
      hashText(source);
    if (
      existingGraph &&
      customCSharpStoredGraphReopenIdentityMatches(
        owner
      ) &&
      customCSharpStoredGraphMetadataMatches(
        existingGraph,
        sourceHash,
        visualCSharp.version,
        initialCatalogStamp
      )
    ) {
      updateCustomCSharpSynchronizationControl(
        ownerId
      );
      return openAfterSync
        ? await openCustomCSharpFileGraphReady(
            ownerId,
            signal
          )
        : true;
    }

    setCustomCSharpSynchronizationStatus(
      ownerId,
      window.RMLI18n.t("ui.literal.c2c6ee4d187c"),
      { progress: 6 }
    );
    try {
      const parseResult = await customCSharpCancellable(
        roslyn.parse(source),
        signal
      );
      assertCurrentOwnerContext();
      const currentOwner = currentBoundOwner();
      if (String(currentOwner?.parameters?.source || "") !== source) {
        if (!quiet) showGraphMessage(window.RMLI18n.t("ui.literal.76085d9b0828"), "warning");
        return false;
      }
      if (parseResult?.ok !== true) {
        const messages = visualCSharp.formatRoslynDiagnostics?.(parseResult?.diagnostics) || [];
        setCustomCSharpLiveDiagnosticSnapshot(
          ownerId,
          messages.length > 0
            ? messages
            : parseResult?.diagnostics
        );
        for (const message of messages) {
          appendCustomCSharpDebugOutput(
            ownerId,
            message,
            {
              tone: "error",
              source: "Roslyn"
            }
          );
        }
        const syntaxError = new SyntaxError(
          messages[0] ||
          "Roslyn rejected the direct source as invalid C# 14 syntax."
        );
        syntaxError.code =
          "RML_CUSTOM_CSHARP_SYNTAX_INVALID";
        throw syntaxError;
      }
      if (
        existingGraph &&
        Array.isArray(existingGraph.nodes) &&
        Array.isArray(
          existingGraph.connections
        )
      ) {
        setCustomCSharpSynchronizationStatus(
          ownerId,
          window.RMLI18n.t("ui.literal.cb339d4c5095"),
          { progress: 12 }
        );
        const roundtripContentMutationIdentity =
          customCSharpContentMutationIdentity();
        const roundtripOwner = currentOwner;
        const roundtripNodes = existingGraph.nodes;
        const roundtripConnections =
          existingGraph.connections;
        const renderedExisting =
          visualCSharp.renderCustomCSharpGraph?.(
            existingGraph
          );
        if (
          renderedExisting?.ok === true &&
          typeof renderedExisting.source ===
            "string"
        ) {
          const renderedValidation =
            renderedExisting.source === source
              ? parseResult
              : await customCSharpCancellable(
                  roslyn.parse(
                    renderedExisting.source
                  ),
                  signal
                );
          assertCurrentOwnerContext();
          const signature =
            visualCSharp.roslynStructuralSignature;
          const roundtripInputStillCurrent =
            roundtripContentMutationIdentity !==
              null &&
            customCSharpContentMutationIdentity() ===
              roundtripContentMutationIdentity &&
            currentBoundOwner() ===
              roundtripOwner &&
            ownerRegistry?.[ownerId] ===
              existingGraph &&
            existingGraph.nodes ===
              roundtripNodes &&
            existingGraph.connections ===
              roundtripConnections;
          if (!roundtripInputStillCurrent) {
            if (!quiet) {
              showGraphMessage(
                window.RMLI18n.t("ui.literal.90e6bffa941c"),
                "warning"
              );
            }
            return false;
          }
          const sourceStillCurrent =
            String(
              currentBoundOwner()
                ?.parameters?.source || ""
            ) === source;
          const storedStillCurrent =
            ownerRegistry?.[ownerId] ===
              existingGraph;
          const roundtripMatches =
            renderedValidation?.ok === true &&
            (
              renderedExisting.source === source ||
              (
                typeof signature === "function" &&
                signature(parseResult.root) ===
                  signature(
                    renderedValidation.root
                )
              )
            );
          const roundtripCatalogReusable =
            !String(
              initialCatalogStamp.fingerprint || ""
            ) ||
            customCSharpCatalogContentStampMatches(
              customCSharpStoredGraphCatalogStamp(
                existingGraph
              ),
              initialCatalogStamp
            );
          if (
            sourceStillCurrent &&
            storedStillCurrent &&
            roundtripMatches &&
            roundtripCatalogReusable
          ) {
            const validatedCatalogStamp =
              customCSharpCatalogCommitStamp(
                initialCatalogStamp
              );
            const previousSourceHash =
              existingGraph.sourceHash;
            const previousSourceEdited =
              existingGraph.sourceEditedInInspector;
            const previousCatalogStamp =
              customCSharpStoredGraphCatalogStamp(
                existingGraph
              );
            existingGraph.sourceHash = sourceHash;
            existingGraph.sourceEditedInInspector = false;
            if (validatedCatalogStamp.fingerprint) {
              existingGraph.catalogFingerprint =
                validatedCatalogStamp.fingerprint;
              existingGraph.catalogEngineVersion =
                validatedCatalogStamp.engineVersion;
              existingGraph.catalogSource =
                validatedCatalogStamp.source;
              existingGraph.catalogDefinitionRevision =
                validatedCatalogStamp.definitionRevision;
            }
            const remembered =
              rememberStoredCustomCSharpReopenIdentity(
                ownerId,
                currentOwner,
                { sourceValidated: true }
              );
            if (!remembered) {
              existingGraph.sourceHash =
                previousSourceHash;
              existingGraph.sourceEditedInInspector =
                previousSourceEdited;
              existingGraph.catalogFingerprint =
                previousCatalogStamp.fingerprint;
              existingGraph.catalogEngineVersion =
                previousCatalogStamp.engineVersion;
              existingGraph.catalogSource =
                previousCatalogStamp.source;
              existingGraph.catalogDefinitionRevision =
                previousCatalogStamp.definitionRevision;
            }
            if (remembered) {
            updateCustomCSharpSynchronizationControl(
              ownerId
            );
            if (!openAfterSync) return true;
            setCustomCSharpSynchronizationStatus(
              ownerId,
              window.RMLI18n.t("ui.literal.330b8487594e"),
              { progress: 46 }
            );
            return await openCustomCSharpFileGraphReady(
              ownerId,
              signal
            );
            }
          }
        }
      }
      const fragmentOptions = {
        fileName: String(owner.parameters?.fileName || "VisualProgram.cs"),
        projectId: String(owner.parameters?.projectId || "main"),
        nullable: owner.parameters?.nullable || "inherit",
        autoGeneratedHeader: owner.parameters?.autoGeneratedHeader === true,
        prefix: `custom-csharp-sync-${hashText(`${ownerId}\0${source}`)}`,
        _rmlProgressStart: 18,
        _rmlProgressEnd: 35
      };
      setCustomCSharpSynchronizationStatus(
        ownerId,
        window.RMLI18n.t("ui.literal.1e39ffde6495"),
        { progress: 18 }
      );
      const initialBuild =
        await buildCustomCSharpFragmentInWorker(
          ownerId,
          source,
          parseResult,
          fragmentOptions
        );
      let activeBuild = initialBuild;
      let fragment = activeBuild.fragment;
      assertCurrentOwnerContext();
      if (!fragment?.ok) throw new Error(fragment?.diagnostics?.[0] || customCSharpUiText(
        "custom_csharp.error.synchronization_failed",
        "The Roslyn Node Graph synchronization failed."
      ));
      const selectedCatalogNodeIds = [...new Set(
        fragment.nodes
          .map(node => String(node?.operatorId || ""))
          .filter(operatorId => operatorId.startsWith("api."))
      )];
      if (selectedCatalogNodeIds.length > 0) {
        setCustomCSharpSynchronizationStatus(
          ownerId,
          customCSharpUiFormat(
            selectedCatalogNodeIds.length === 1
              ? "custom_csharp.status.catalog_nodes.one"
              : "custom_csharp.status.catalog_nodes.other",
            { count: selectedCatalogNodeIds.length.toLocaleString(window.RMLI18n?.language || undefined) },
            `Using ${selectedCatalogNodeIds.length.toLocaleString()} API node${selectedCatalogNodeIds.length === 1 ? "" : "s"} from the currently loaded catalog…`
          ),
          { progress: 35 }
        );
      }
      let prepared = visualCSharp.createCustomCSharpFileGraphFromFragment(fragment);
      if (!prepared?.ok) throw new Error(prepared?.diagnostics?.[0] || customCSharpUiText(
        "custom_csharp.error.graph_creation_failed",
        "The Custom C# File graph could not be created."
      ));

      let preparedGraphValidationFailure = "";
      const validatePreparedGraph = async candidate => {
        setCustomCSharpSynchronizationStatus(
          ownerId,
          window.RMLI18n.t("ui.literal.d9aeebf11c28"),
          { progress: 38 }
        );
        const rendered = visualCSharp.renderCustomCSharpGraph(candidate.customGraph);
        if (rendered?.ok !== true) {
          const messages =
            Array.isArray(rendered?.diagnostics) &&
            rendered.diagnostics.length > 0
              ? rendered.diagnostics
              : [window.RMLI18n.t("ui.literal.697236a2863e")];
          preparedGraphValidationFailure = String(
            messages[0]?.message ||
              messages[0]
          );
          setCustomCSharpDiagnostics(
            ownerId,
            messages,
            { source: "Builder" }
          );
          for (const message of messages) {
            appendCustomCSharpDebugOutput(
              ownerId,
              message,
              {
                tone: "warning",
                source: "Codegen"
              }
            );
          }
          return false;
        }
        const validation = await customCSharpCancellable(
          roslyn.parse(rendered.source),
          signal
        );
        assertCurrentOwnerContext();
        if (validation?.ok !== true) {
          const messages =
            visualCSharp.formatRoslynDiagnostics?.(
              validation?.diagnostics
            ) || [];
          preparedGraphValidationFailure =
            messages[0] ||
            window.RMLI18n.t("ui.literal.2a4eaa325753");
          setCustomCSharpDiagnostics(
            ownerId,
            messages.length > 0
              ? messages
              : [preparedGraphValidationFailure],
            { source: "Roslyn" }
          );
          for (const message of
            messages.length > 0
              ? messages
              : [preparedGraphValidationFailure]) {
            appendCustomCSharpDebugOutput(
              ownerId,
              message,
              {
                tone: "warning",
                source: "Roslyn"
              }
            );
          }
          return false;
        }
        const signature = visualCSharp.roslynStructuralSignature;
        const matches = typeof signature !== "function" ||
          signature(parseResult.root) === signature(validation.root);
        preparedGraphValidationFailure = matches
          ? ""
          : window.RMLI18n.t("ui.literal.490c7a84f221");
        if (!matches) {
          setCustomCSharpDiagnostics(
            ownerId,
            [preparedGraphValidationFailure],
            { source: "Roslyn" }
          );
          appendCustomCSharpDebugOutput(
            ownerId,
            preparedGraphValidationFailure,
            {
              tone: "warning",
              source: "Roslyn"
            }
          );
        }
        return matches;
      };
      if (!await validatePreparedGraph(prepared)) {
        const semanticBuild =
          await buildCustomCSharpFragmentInWorker(
            ownerId,
            source,
            parseResult,
            {
              ...fragmentOptions,
              prefix: `${fragmentOptions.prefix}-semantic`,
              disableCatalogNodes: true,
              _rmlProgressStart: 38,
              _rmlProgressEnd: 41
            }
          );
        activeBuild = semanticBuild;
        fragment = activeBuild.fragment;
        assertCurrentOwnerContext();
        if (!fragment?.ok) throw new Error(fragment?.diagnostics?.[0] || customCSharpUiText(
          "custom_csharp.error.semantic_graph_failed",
          "The catalog-independent semantic graph could not be created."
        ));
        prepared = visualCSharp.createCustomCSharpFileGraphFromFragment(fragment);
      }
      if (!prepared?.ok || !await validatePreparedGraph(prepared)) {
        setCustomCSharpSynchronizationStatus(
          ownerId,
          window.RMLI18n.t("ui.literal.4e53eaee4568"),
          { progress: 41 }
        );
        const exactBuild =
          await buildCustomCSharpFragmentInWorker(
          ownerId,
          source,
          parseResult,
            {
              ...fragmentOptions,
              prefix: `${fragmentOptions.prefix}-exact`,
              disableCatalogNodes: true,
              semanticOptimization: false,
              _rmlProgressStart: 41,
              _rmlProgressEnd: 46
          }
        );
        activeBuild = exactBuild;
        fragment = activeBuild.fragment;
        assertCurrentOwnerContext();
        if (!fragment?.ok) {
          throw new Error(
            fragment?.diagnostics?.[0] ||
              window.RMLI18n.t("ui.literal.a09cadf2c243")
          );
        }
        prepared =
          visualCSharp.createCustomCSharpFileGraphFromFragment(
            fragment
          );
      }
      if (!prepared?.ok || !await validatePreparedGraph(prepared)) {
        throw new Error(
          customCSharpUiFormat(
            "custom_csharp.error.lossless_reproduction_failed",
            { reason: preparedGraphValidationFailure || window.RMLI18n.t("ui.literal.a810e88a8993") },
            `Roslyn accepted this file as valid C# 14, but even the exact raw Roslyn graph could not reproduce it losslessly. ${preparedGraphValidationFailure || window.RMLI18n.t("ui.literal.a810e88a8993")} This is an internal visual-importer error. The previous valid graph and the original source were preserved.`
          )
        );
      }
      if (String(currentBoundOwner()?.parameters?.source || "") !== source) {
        return false;
      }

      prepared.customGraph.sourceHash = sourceHash;
      prepared.customGraph.optimizerVersion = Number(visualCSharp.version || 0);
      const finalCatalogStamp =
        customCSharpCatalogCommitStamp(
          activeBuild.catalogStamp,
          activeBuild.catalogBypass === true
        );
      prepared.customGraph.catalogFingerprint = finalCatalogStamp.fingerprint;
      prepared.customGraph.catalogEngineVersion = finalCatalogStamp.engineVersion;
      prepared.customGraph.catalogSource = finalCatalogStamp.source;
      prepared.customGraph.catalogDefinitionRevision = finalCatalogStamp.definitionRevision;
      prepared.customGraph.importedSource = true;
      prepared.customGraph.sourceEditedInInspector = false;
      const preparedRegistry =
        createOwnerRegistry();
      const preparationOwnerPath =
        synchronizationOwnerPath;
      const preparationOwnerDocument =
        synchronizationOwnerDocument;
      const preparationOwnerNodes =
        synchronizationOwnerNodes;
      const preparationOwnerRegistry =
        preparationOwnerDocument
          ?.customCSharpFiles &&
        typeof preparationOwnerDocument
          .customCSharpFiles === "object" &&
        !Array.isArray(
          preparationOwnerDocument
            .customCSharpFiles
        )
          ? preparationOwnerDocument
              .customCSharpFiles
          : preparedRegistry;
      const openPreparation = openAfterSync
        ? {
            fileNodeId: ownerId,
            owner,
            ownerSource: source,
            ownerPath: [
              ...preparationOwnerPath
            ],
            ownerDocument:
              preparationOwnerDocument,
            ownerNodes:
              preparationOwnerNodes,
            ownerRegistry:
              preparationOwnerRegistry,
            hadOriginalOwnerGraph:
              Object.hasOwn(
                preparationOwnerRegistry,
                ownerId
              ),
            originalOwnerGraph:
              preparationOwnerRegistry[
                ownerId
              ],
            registry: preparedRegistry,
            hadOriginalGraph:
              Object.hasOwn(
                preparedRegistry,
                ownerId
              ),
            originalGraph:
              preparedRegistry[ownerId],
            preparedGraph:
              prepared.customGraph,
            catalogStamp:
              finalCatalogStamp,
            catalogBypass:
              activeBuild.catalogBypass === true,
            customProjectEpoch:
              customCSharpProjectEpoch,
            builderProjectEpoch
          }
        : null;
      if (openPreparation) {
        openPreparation.key =
          synchronizationPreparationKey;
        customCSharpPendingOpenPreparations.set(
          openPreparation.key,
          openPreparation
        );
      }
      if (!openAfterSync) {
        commitSynchronizedGraph(
          prepared.customGraph
        );
      }
      updateCustomCSharpSynchronizationControl(
        ownerId
      );
      setCustomCSharpDiagnostics(
        ownerId,
        []
      );
      if (!openAfterSync) {
        scheduleAcceptedGraphPersistenceAfterPaint({
          refreshGeneratedOutput: true,
          refreshCompositeActions: true,
          mutationClass: "topology"
        });
      }
      if (!openAfterSync) {
        rememberStoredCustomCSharpReopenIdentity(
          ownerId,
          owner,
          { sourceValidated: true }
        );
        return true;
      }
      setCustomCSharpSynchronizationStatus(
        ownerId,
        window.RMLI18n.t("ui.literal.bd722de9de3f"),
        { progress: 46 }
      );
      const opened = await openCustomCSharpFileGraphReady(
        ownerId,
        signal
      );
      if (!opened) {
        const pending =
          customCSharpPendingOpenPreparations.get(
            openPreparation?.key
          );
        customCSharpPendingOpenPreparations.delete(
          openPreparation?.key
        );
        restoreCustomCSharpOpenPreparation(
          pending
        );
        rollbackCreatedOwnerRegistry();
        customCSharpCatalogCommitStamp(
          finalCatalogStamp,
          activeBuild.catalogBypass === true
        );
      }
      if (opened) {
        const synchronizedNodes = prepared.customGraph.nodes || [];
        const catalogCount = synchronizedNodes.filter(node => String(node.operatorId || "").startsWith("api.")).length;
        appendCustomCSharpDebugOutput(
          ownerId,
          customCSharpUiFormat(
            "custom_csharp.validation.completed",
            {
              nodes: prepared.importedSyntaxNodeCount.toLocaleString(window.RMLI18n?.language || undefined),
              apiNodes: catalogCount.toLocaleString(window.RMLI18n?.language || undefined)
            },
            `Validation completed with ${prepared.importedSyntaxNodeCount.toLocaleString()} editable C# nodes and ${catalogCount.toLocaleString()} verified scanner API nodes.`
          ),
          {
            tone: "success",
            source: "Roslyn"
          }
        );
      }
      return opened;
    } catch (error) {
      const pendingKey =
        synchronizationPreparationKey;
      const pending =
        customCSharpPendingOpenPreparations.get(
          pendingKey
        );
      if (pending) {
        customCSharpPendingOpenPreparations.delete(
          pendingKey
        );
        restoreCustomCSharpOpenPreparation(
          pending
        );
      }
      rollbackCreatedOwnerRegistry();
      if (customCSharpIsCatalogRetryError(error)) {
        throw error;
      }
      if (error?.name === "AbortError") return false;
      const message =
        error instanceof Error
          ? error.message
          : String(error);
      const syntaxInvalid =
        error instanceof SyntaxError ||
        error?.code ===
          "RML_CUSTOM_CSHARP_SYNTAX_INVALID";
      if (syntaxInvalid) {
        setCustomCSharpDiagnostics(
          ownerId,
          [message],
          { source: "Roslyn" }
        );
        appendCustomCSharpDebugOutput(
          ownerId,
          message,
          {
            tone: "error",
            source: "Roslyn"
          }
        );
        setCustomCSharpSynchronizationStatus(
          ownerId,
          message,
          {
            tone: "error",
            source: "Roslyn"
          }
        );
        if (!quiet) {
          showGraphMessage(message, "error");
        }
        return false;
      }

      console.error(
        "Custom C# graph synchronization failed; the source and previous graph were preserved.",
        error
      );
      setCustomCSharpDiagnostics(ownerId, []);
      setCustomCSharpSynchronizationStatus(
        ownerId,
        ""
      );
      if (
        openAfterSync &&
        existingGraph &&
        Array.isArray(existingGraph.nodes) &&
        Array.isArray(existingGraph.connections)
      ) {
        try {
          return await openCustomCSharpFileGraphReady(
            ownerId,
            signal
          );
        } catch (presentationError) {
          if (presentationError?.name !== "AbortError") {
            console.error(
              "The preserved Custom C# graph could not be presented.",
              presentationError
            );
          }
        }
      }
      return false;
    }
  }

function serializableCustomCSharpFiles(
    sourceFiles
  ) {
    const result = {};
    for (const [ownerId, customGraph] of
      Object.entries(sourceFiles || {})) {
      const serializedView =
        serializableGraphView(customGraph);
      result[ownerId] = {
        ...serializedView,
        version: 1,
        fileName: String(
          customGraph?.fileName ||
          "VisualProgram.cs"
        ),
        projectId: String(
          customGraph?.projectId || "main"
        ),
        parser: String(
          customGraph?.parser || "Visual C#"
        ),
        languageVersion: String(
          customGraph?.languageVersion ||
          "14.0"
        ),
        optimizerVersion: Math.max(
          0,
          Math.trunc(
            finiteNumber(
              customGraph?.optimizerVersion,
              0
            )
          )
        ),
        catalogFingerprint: String(
          customGraph?.catalogFingerprint ||
          ""
        ),
        catalogEngineVersion: String(
          customGraph
            ?.catalogEngineVersion || ""
        ),
        catalogSource: String(
          customGraph?.catalogSource || ""
        ),
        catalogDefinitionRevision:
          Math.max(
            0,
            Math.trunc(
              finiteNumber(
                customGraph
                  ?.catalogDefinitionRevision,
                0
              )
            )
          ),
        importedSource:
          customGraph?.importedSource ===
          true,
        sourceEditedInInspector:
          customGraph
            ?.sourceEditedInInspector ===
          true,
        coordinateSpaceVersion:
          CUSTOM_CSHARP_COORDINATE_SPACE_VERSION,
        sourceHash: String(
          customGraph?.sourceHash || ""
        ),
        outputNodeId: String(
          customGraph?.outputNodeId || ""
        ),
        rootSyntaxNodeId: String(
          customGraph?.rootSyntaxNodeId ||
          ""
        ),
        directSourceNodeId: String(
          customGraph?.directSourceNodeId ||
          ""
        )
      };
    }
    return result;
  }

function normalizedCustomCSharpEditorColor(
    value,
    fallback
  ) {
    const candidate = String(value || "")
      .trim();
    return /^#[0-9a-f]{6}$/i.test(candidate)
      ? candidate
      : fallback;
  }

const CUSTOM_CSHARP_EDITOR_APPEARANCE_PARAMETERS =
  Object.freeze([
    ["codeWorkbenchBackgroundColor", "workbench"],
    ["codeBoxBackgroundColor", "background"],
    ["codeGutterBackgroundColor", "gutter"],
    ["codePanelBackgroundColor", "panel"],
    ["codeOverlayBackgroundColor", "overlay"],
    ["codeStatusBackgroundColor", "status"],
    ["codeSelectionBackgroundColor", "selection"],
    ["codeBoxTextColor", "text"],
    ["codeInterfaceTextColor", "uiText"],
    ["codeGutterTextColor", "gutterText"],
    ["codeStatusTextColor", "statusText"],
    ["codeAccentColor", "accent"],
    ["codeBoxCaretColor", "caret"]
  ].map(entry => Object.freeze(entry)));

function normalizedCustomCSharpEditorAppearance(
    appearance
  ) {
    return Object.fromEntries(
      CUSTOM_CSHARP_EDITOR_APPEARANCE_PARAMETERS.map(
        ([parameterKey, appearanceKey]) => [
          parameterKey,
          normalizedCustomCSharpEditorColor(
            appearance?.[appearanceKey],
            CUSTOM_CSHARP_EDITOR_COLORS[
              appearanceKey
            ]
          )
        ]
      )
    );
  }

function commitCustomCSharpEditorAppearance(
    node,
    appearance
  ) {
    if (!node) return false;
    const normalized =
      normalizedCustomCSharpEditorAppearance(
        appearance
      );
    const parameters =
      node.parameters &&
      typeof node.parameters === "object" &&
      !Array.isArray(node.parameters)
        ? node.parameters
        : null;
    const unchanged =
      CUSTOM_CSHARP_EDITOR_APPEARANCE_PARAMETERS
        .every(([parameterKey, appearanceKey]) =>
          normalizedCustomCSharpEditorColor(
            parameters?.[parameterKey],
            CUSTOM_CSHARP_EDITOR_COLORS[
              appearanceKey
            ]
          ) === normalized[parameterKey]
        );
    if (unchanged) return false;

    if (!parameters) {
      node.parameters = {};
    }
    Object.assign(node.parameters, normalized);
    return true;
  }

function customCSharpEditorAppearance(node) {
    const appearanceNode =
      node?.parameters &&
      (
        node.parameters
          .codeWorkbenchBackgroundColor ||
        node.parameters
          .codeBoxBackgroundColor ||
        node.parameters.codeGutterBackgroundColor ||
        node.parameters.codePanelBackgroundColor ||
        node.parameters.codeOverlayBackgroundColor ||
        node.parameters.codeStatusBackgroundColor ||
        node.parameters.codeSelectionBackgroundColor ||
        node.parameters.codeBoxTextColor ||
        node.parameters.codeInterfaceTextColor ||
        node.parameters.codeGutterTextColor ||
        node.parameters.codeStatusTextColor ||
        node.parameters.codeAccentColor ||
        node.parameters.codeBoxCaretColor
      )
        ? node
        : customCSharpEditor
          ? customCSharpEditor.mainView
              .nodes.find(candidate =>
                candidate.id ===
                  customCSharpEditor.fileNodeId
              ) || node
          : node;
    return {
      workbench:
        normalizedCustomCSharpEditorColor(
          appearanceNode?.parameters
            ?.codeWorkbenchBackgroundColor,
          CUSTOM_CSHARP_EDITOR_COLORS
            .workbench
        ),
      background:
        normalizedCustomCSharpEditorColor(
          appearanceNode?.parameters
            ?.codeBoxBackgroundColor,
          CUSTOM_CSHARP_EDITOR_COLORS
            .background
        ),
      gutter:
        normalizedCustomCSharpEditorColor(
          appearanceNode?.parameters
            ?.codeGutterBackgroundColor,
          CUSTOM_CSHARP_EDITOR_COLORS.gutter
        ),
      panel:
        normalizedCustomCSharpEditorColor(
          appearanceNode?.parameters
            ?.codePanelBackgroundColor,
          CUSTOM_CSHARP_EDITOR_COLORS.panel
        ),
      overlay:
        normalizedCustomCSharpEditorColor(
          appearanceNode?.parameters
            ?.codeOverlayBackgroundColor,
          CUSTOM_CSHARP_EDITOR_COLORS.overlay
        ),
      status:
        normalizedCustomCSharpEditorColor(
          appearanceNode?.parameters
            ?.codeStatusBackgroundColor,
          CUSTOM_CSHARP_EDITOR_COLORS.status
        ),
      selection:
        normalizedCustomCSharpEditorColor(
          appearanceNode?.parameters
            ?.codeSelectionBackgroundColor,
          CUSTOM_CSHARP_EDITOR_COLORS.selection
        ),
      text:
        normalizedCustomCSharpEditorColor(
          appearanceNode?.parameters
            ?.codeBoxTextColor,
          CUSTOM_CSHARP_EDITOR_COLORS.text
        ),
      uiText:
        normalizedCustomCSharpEditorColor(
          appearanceNode?.parameters
            ?.codeInterfaceTextColor,
          CUSTOM_CSHARP_EDITOR_COLORS.uiText
        ),
      gutterText:
        normalizedCustomCSharpEditorColor(
          appearanceNode?.parameters
            ?.codeGutterTextColor,
          CUSTOM_CSHARP_EDITOR_COLORS.gutterText
        ),
      statusText:
        normalizedCustomCSharpEditorColor(
          appearanceNode?.parameters
            ?.codeStatusTextColor,
          CUSTOM_CSHARP_EDITOR_COLORS.statusText
        ),
      accent:
        normalizedCustomCSharpEditorColor(
          appearanceNode?.parameters
            ?.codeAccentColor,
          CUSTOM_CSHARP_EDITOR_COLORS.accent
        ),
      caret:
        normalizedCustomCSharpEditorColor(
          appearanceNode?.parameters
            ?.codeBoxCaretColor,
          CUSTOM_CSHARP_EDITOR_COLORS.caret
        )
    };
  }

function applyCustomCSharpEditorAppearance(
    control,
    node
  ) {
    if (!(control instanceof Element)) {
      return;
    }
    control.classList.add(
      "rml-custom-csharp-inspector-control"
    );
  }

function refreshCustomCSharpEditorAppearance(
    node
  ) {
    const selector =
      `[${CUSTOM_CSHARP_CODE_NODE_ATTRIBUTE}="${CSS.escape(node.id)}"]`;
    dom.inspectorContent
      ?.querySelectorAll(selector)
      .forEach(control =>
        applyCustomCSharpEditorAppearance(
          control,
          node
        )
      );
    for (const detached of
      customCSharpDetachedEditors.values()) {
      if (
        detached?.nodeId === node.id &&
        customCSharpEditorRecordActive(detached) &&
        typeof detached.setAppearance ===
          "function"
      ) {
        detached.setAppearance(
          customCSharpEditorAppearance(node)
        );
      }
    }
  }

function customCSharpDetachedEditorKey(
    nodeId,
    parameterKey
  ) {
    return `${String(nodeId || "")}\u0000${String(parameterKey || "code")}`;
  }

function customCSharpEditorRecordActive(
    editor
  ) {
    if (!editor) return false;
    if (
      editor.mode === "inline" ||
      editor.mode === "overlay"
    ) {
      return Boolean(
        editor.frame?.isConnected &&
        (editor.mode !== "overlay" ||
          editor.overlay?.isConnected) &&
        editor.popup?.closed !== true
      );
    }
    return editor.popup?.closed === false;
  }

function loadCustomCSharpDetachedEditorModule() {
    if (
      window.RMLCustomCSharpDetachedEditor?.version >= 37 &&
      typeof window.RMLCustomCSharpDetachedEditor?.mount === "function"
    ) {
      return Promise.resolve(
        window.RMLCustomCSharpDetachedEditor
      );
    }
    if (
      customCSharpDetachedEditorModulePromise
    ) {
      return customCSharpDetachedEditorModulePromise;
    }

    customCSharpDetachedEditorModulePromise =
      new Promise((resolve, reject) => {
        const script =
          document.createElement("script");
        script.src = new URL(
          "js/editor/custom_csharp_editor.js?v=1.25.00-canonical-type-reconciliation-startup-recovery&i18n-rev=2",
          document.baseURI
        ).href;
        script.async = true;
        script.addEventListener(
          "load",
          () => {
            const editor =
              window.RMLCustomCSharpDetachedEditor;
            if (
              editor?.version >= 37 &&
              typeof editor.mount === "function"
            ) {
              resolve(editor);
            } else {
              reject(
                new Error(
                  window.RMLI18n.t("ui.literal.157b4bf749a6")
                )
              );
            }
          },
          { once: true }
        );
        script.addEventListener(
          "error",
          () => {
            reject(
              new Error(
                window.RMLI18n.t("ui.literal.0b2760f8fe2c")
              )
            );
          },
          { once: true }
        );
        document.head.appendChild(script);
      }).catch(error => {
        customCSharpDetachedEditorModulePromise =
          null;
        throw error;
      });

    return customCSharpDetachedEditorModulePromise;
  }

function customCSharpEditorNode(
    nodeId
  ) {
    return (
      customCSharpEditorNodeCandidates(
        nodeId
      )[0] || null
    );
  }

function customCSharpEditorNodeLocations(
    nodeId
  ) {
    const id = String(nodeId || "");
    const locations = [];
    const seenNodes = new Set();
    const addLocation = (
      node,
      documentValue
    ) => {
      if (
        !node ||
        !documentValue ||
        seenNodes.has(node)
      ) {
        return;
      }
      seenNodes.add(node);
      locations.push({ node, document: documentValue });
    };
    const visitedDocuments = new WeakSet();
    const appendDocument = (
      documentValue,
      depth = 0
    ) => {
      if (
        !documentValue ||
        typeof documentValue !== "object" ||
        Array.isArray(documentValue) ||
        visitedDocuments.has(documentValue) ||
        depth > API_COMPOSITE_MAX_NESTING_DEPTH
      ) {
        return;
      }
      visitedDocuments.add(documentValue);
      const node = documentValue.nodes?.find(
        candidate => candidate?.id === id
      );
      addLocation(node, documentValue);
      for (const nested of Object.values(
        documentValue.apiCompositeGraphs || {}
      )) {
        appendDocument(nested, depth + 1);
      }
    };
    const customOwner =
      customCSharpEditor?.mainView?.nodes?.find(
        candidate => candidate?.id === id
      );
    addLocation(
      customOwner,
      customCSharpEditor?.openOwnerDocument ||
        graph
    );
    const visibleDocument =
      !customCSharpEditor &&
      apiCompositeEditor &&
      typeof apiCompositeEditorDocument ===
        "function"
        ? apiCompositeEditorDocument(
            apiCompositeEditor
          )
        : !customCSharpEditor
          ? graph
          : null;
    addLocation(
      visibleDocument?.nodes?.find(
        candidate => candidate?.id === id
      ),
      visibleDocument
    );
    appendDocument(visibleDocument);
    appendDocument(graph);
    for (const frame of apiCompositeEditorChain(
      apiCompositeEditor,
      { outermostFirst: true }
    )) {
      const frameOwner =
        frame?.mainView?.nodes?.find(
          candidate => candidate?.id === id
        );
      addLocation(
        frameOwner,
        typeof apiCompositeEditorDocument ===
          "function"
          ? apiCompositeEditorDocument(frame)
          : frame?.mainView
      );
      appendDocument(
        typeof apiCompositeEditorDocument ===
          "function"
          ? apiCompositeEditorDocument(frame)
          : frame?.mainView
      );
    }
    return locations;
  }

function customCSharpEditorNodeCandidates(
    nodeId
  ) {
    return customCSharpEditorNodeLocations(
      nodeId
    ).map(location => location.node);
  }

function markCustomCSharpSourceAuthoritative(
    locations,
    source
  ) {
    const value = String(source ?? "");
    const markedGraphs = new Set();
    let marked = false;
    for (const location of
      Array.isArray(locations) ? locations : []) {
      const node = location?.node;
      const documentValue = location?.document;
      if (
        !node ||
        !documentValue ||
        nodeDefinition(node)?.customCSharpFile !== true
      ) {
        continue;
      }
      let registry =
        documentValue.customCSharpFiles;
      if (
        !registry ||
        typeof registry !== "object" ||
        Array.isArray(registry)
      ) {
        registry = {};
        documentValue.customCSharpFiles = registry;
      }
      const customGraph =
        registry[node.id] ||
        createEmptyCustomCSharpFileGraph(node);
      if (!markedGraphs.has(customGraph)) {
        markedGraphs.add(customGraph);
        customGraph.sourceEditedInInspector = true;
        customGraph.sourceHash = "";
      }
      registry[node.id] = customGraph;
      marked = true;
    }
    if (marked) {
      updateCustomCSharpSynchronizationControl(
        locations[0]?.node?.id
      );
    }
    return marked;
  }

function markCustomCSharpGraphAuthoritative(
    mutationClass = "topology"
  ) {
    if (
      !customCSharpEditor ||
      !["parameter", "topology"].includes(
        String(mutationClass)
      )
    ) {
      return false;
    }

    const owner =
      customCSharpEditor.openOwner;
    const ownerDocument =
      customCSharpEditor.openOwnerDocument;

    const stored =
      customCSharpEditor.openPreparation
        ?.preparedGraph ||
      ownerDocument?.customCSharpFiles?.[
        owner?.id
      ] ||
      customCSharpEditor.openStoredGraph;

    if (
      !owner ||
      !stored ||
      typeof stored !== "object"
    ) {
      return false;
    }

    cancelCustomCSharpSourceGraphSynchronization(
      owner
    );

    const running =
      customCSharpSynchronizationControllers.get(
        String(owner.id || "")
      );

    if (
      running &&
      !running.signal.aborted
    ) {
      running.abort(
        new DOMException(
          window.RMLI18n.t("ui.literal.39bbbd9798ce"),
          "AbortError"
        )
      );
    }

    stored.sourceEditedInInspector = false;
    stored.sourceHash = "";

    if (customCSharpEditor.openPreparation) {
      customCSharpEditor
        .topologyChangedDuringPreparation = true;
    }

    updateCustomCSharpSynchronizationControl(
      owner.id
    );
    return true;
  }

function customCSharpVisibleOwnerBinding(
    locations,
    source
  ) {
    const values = Array.isArray(locations)
      ? locations
      : [];
    const activeCustomOwner =
      customCSharpEditor?.openOwner || null;
    const activeCustomDocument =
      customCSharpEditor?.openOwnerDocument ||
      null;
    let location = activeCustomOwner
      ? values.find(candidate =>
          candidate.node === activeCustomOwner &&
          candidate.document === activeCustomDocument
        )
      : null;
    if (!location && !customCSharpEditor) {
      const visibleDocument =
        apiCompositeEditor &&
        typeof apiCompositeEditorDocument ===
          "function"
          ? apiCompositeEditorDocument(
              apiCompositeEditor
            )
          : graph;
      location = values.find(candidate =>
        candidate.document === visibleDocument &&
        findGraphNode(candidate.node?.id) ===
          candidate.node
      );
    }
    if (!location) return null;
    return Object.freeze({
      owner: location.node,
      document: location.document,
      ownerPath: Object.freeze([
        ...(
          customCSharpEditor?.openOwner ===
            location.node
            ? customCSharpEditor
                .openOwnerPath || []
            : typeof apiCompositeEditorOwnerPath ===
                "function"
              ? apiCompositeEditorOwnerPath()
              : []
        )
      ]),
      source: String(source ?? ""),
      projectEpoch: customCSharpProjectEpoch,
      builderProjectEpoch
    });
  }

function customCSharpOwnerBindingCurrent(
    binding
  ) {
    if (
      !binding ||
      binding.projectEpoch !==
        customCSharpProjectEpoch ||
      binding.builderProjectEpoch !==
        builderProjectEpoch ||
      String(
        binding.owner?.parameters?.source ?? ""
      ) !== binding.source
    ) {
      return false;
    }
    const current =
      customCSharpEditorNodeLocations(
        binding.owner.id
      ).some(location =>
        location.node === binding.owner &&
        location.document === binding.document
      );
    if (!current) return false;
    if (customCSharpEditor) {
      return Boolean(
        customCSharpEditor.openOwner ===
          binding.owner &&
        customCSharpEditor.openOwnerDocument ===
          binding.document &&
        customCSharpEditor.openOwnerPath.length ===
          binding.ownerPath.length &&
        customCSharpEditor.openOwnerPath.every(
          (value, index) =>
            value === binding.ownerPath[index]
        )
      );
    }
    const visibleDocument =
      apiCompositeEditor &&
      typeof apiCompositeEditorDocument ===
        "function"
        ? apiCompositeEditorDocument(
            apiCompositeEditor
          )
        : graph;
    return Boolean(
      visibleDocument === binding.document &&
      findGraphNode(binding.owner.id) ===
        binding.owner
    );
  }

function customCSharpOwnerBindingAttached(
    binding
  ) {
    const ownerStillAttached =
      Array.isArray(binding?.document?.nodes) &&
      binding.document.nodes.includes(binding.owner) ||
      Boolean(
        customCSharpEditor?.openOwner === binding?.owner &&
        customCSharpEditor?.openOwnerDocument ===
          binding?.document &&
        customCSharpEditor?.mainView?.nodes?.includes(
          binding?.owner
        )
      );
    return Boolean(
      binding &&
      binding.projectEpoch === customCSharpProjectEpoch &&
      binding.builderProjectEpoch === builderProjectEpoch &&
      String(binding.owner?.parameters?.source ?? "") ===
        binding.source &&
      ownerStillAttached
    );
  }

function cancelCustomCSharpSourceGraphSynchronization(
    ownerOrId = null
  ) {
    let cancelled = false;
    for (const owner of customCSharpSourceSyncPending) {
      if (
        ownerOrId &&
        owner !== ownerOrId &&
        String(owner?.id || "") !==
          String(ownerOrId || "")
      ) {
        continue;
      }
      customCSharpSourceSyncPending.delete(owner);
      cancelled = true;
    }
    return cancelled;
  }

function startCustomCSharpSourceGraphSynchronization(
    binding
  ) {
    if (!customCSharpOwnerBindingAttached(binding)) {
      return Promise.resolve(false);
    }

    return openCustomCSharpFileGraphSynced(
      binding.owner.id,
      {
        openAfterSync: false,
        quiet: true,
        ownerBinding: binding
      }
    ).catch(error => {
      if (error?.name !== "AbortError") {
        setCustomCSharpDiagnostics(
          binding.owner.id,
          [
            error instanceof Error
              ? error.message
              : String(error)
          ],
          { source: "Builder" }
        );
      }
      return false;
    }).finally(() => {
      queueCustomCSharpEditorPersistence();
    });
  }

function scheduleCustomCSharpSourceGraphSynchronization(
    locations,
    source
  ) {
    const binding =
      customCSharpVisibleOwnerBinding(
        locations,
        source
      );
    if (!binding) return false;
    cancelCustomCSharpSourceGraphSynchronization(
      binding.owner
    );
    customCSharpSourceSyncPending.add(binding.owner);
    window.RMLScheduleTask(() => {
      if (customCSharpSourceSyncPending.has(binding.owner)) {
        void flushCustomCSharpSourceGraphSynchronization(binding.owner);
      }
    });
    return true;
  }

function flushCustomCSharpSourceGraphSynchronization(
    ownerOrId
  ) {
    const locations =
      customCSharpEditorNodeLocations(
        typeof ownerOrId === "object"
          ? ownerOrId?.id
          : ownerOrId
      ).filter(location =>
        typeof ownerOrId !== "object" ||
        location.node === ownerOrId
      );
    const owner = locations[0]?.node;
    const binding =
      customCSharpVisibleOwnerBinding(
        locations,
        owner?.parameters?.source || ""
      );
    if (!binding) return Promise.resolve(false);
    cancelCustomCSharpSourceGraphSynchronization(
      binding.owner
    );
    return startCustomCSharpSourceGraphSynchronization(
      binding
    );
  }

function rememberCustomCSharpEditorDraft(
    nodeId,
    parameterKey,
    value
  ) {
    const key = customCSharpDetachedEditorKey(
      nodeId,
      parameterKey
    );
    const next = String(value ?? "");
    customCSharpEditorDraftValues.set(
      key,
      next
    );
    return next;
  }

function resetCustomCSharpModeOwnedEditorState(nodeId) {
    const id = String(nodeId || "");
    if (!id) return;
    const modeKeys = ["source", "actionCode", "expressionCode", "memberCode"];
    for (const parameterKey of modeKeys) {
      const editorKey = customCSharpDetachedEditorKey(id, parameterKey);
      const record = customCSharpDetachedEditors.get(editorKey);
      if (record) {
        customCSharpDetachedEditors.delete(editorKey);
        try { record.dispose?.(); } catch {}
        if (customCSharpActiveEditorKey === editorKey) customCSharpActiveEditorKey = "";
        if (customCSharpInlineEditorKey === editorKey) customCSharpInlineEditorKey = "";
      }
      customCSharpEditorDraftValues.delete(editorKey);
      cancelCustomCSharpLiveDiagnostics(id, parameterKey);
    }
  }

function customCSharpEditorCurrentValue(
    nodeId,
    parameterKey,
    fallback = ""
  ) {
    const editorKey =
      customCSharpDetachedEditorKey(
        nodeId,
        parameterKey
      );
    if (
      customCSharpEditorDraftValues.has(
        editorKey
      )
    ) {
      return customCSharpEditorDraftValues.get(
        editorKey
      );
    }
    const node = customCSharpEditorNode(nodeId);
    const specification = node && nodeDefinition(node)?.parameters?.find(entry => entry.key === parameterKey);
    return String(
      specification?.readEditorValue?.(node) ??
        node?.parameters?.[parameterKey] ??
        fallback ??
        ""
    );
  }

function synchronizeCustomCSharpInspectorValue(
    nodeId,
    parameterKey,
    value
  ) {
    const id = String(nodeId || "");
    const key = String(parameterKey || "code");
    const next = String(value ?? "");
    const editorKey =
      customCSharpDetachedEditorKey(id, key);
    const record =
      customCSharpDetachedEditors.get(editorKey);

    if (
      customCSharpEditorDraftValues.has(editorKey) ||
      customCSharpEditorRecordActive(record)
    ) {
      rememberCustomCSharpEditorDraft(
        id,
        key,
        next
      );
    }

    if (
      customCSharpEditorRecordActive(record) &&
      record.getValue?.() !== next
    ) {
      record.setValue?.(next);
    }

    const previous =
      customCSharpEditor?.previousPresentation;
    if (
      previous?.nodeId === id &&
      String(previous.parameterKey || "code") === key
    ) {
      previous.value = next;
    }

    const controls =
      dom.inspectorContent?.querySelectorAll(
        `[${CUSTOM_CSHARP_CODE_NODE_ATTRIBUTE}="${CSS.escape(id)}"]` +
        `[${CUSTOM_CSHARP_CODE_PARAMETER_ATTRIBUTE}="${CSS.escape(key)}"]`
      ) || [];

    for (const control of controls) {
      if (
        !(control instanceof HTMLTextAreaElement) ||
        control.value === next
      ) {
        continue;
      }

      const active =
        document.activeElement === control;
      const start =
        active ? control.selectionStart : null;
      const end =
        active ? control.selectionEnd : null;
      const direction =
        active
          ? control.selectionDirection || "forward"
          : "forward";

      control.value = next;

      if (
        active &&
        Number.isFinite(start) &&
        Number.isFinite(end)
      ) {
        const maximum = control.value.length;
        control.setSelectionRange(
          Math.min(start, maximum),
          Math.min(end, maximum),
          direction
        );
      }
    }

    return next;
  }

function customCSharpPlaceholderInputIds(source) {
    const text = String(source || "");
    const result = [];
    const seen = new Set();
    const reserved = new Set(["NEXT", "MOD", "GRAPH", "NAMESPACE", "NODE"]);

    for (const match of text.matchAll(/\{\s*([^{}\r\n]+?)\s*\}/g)) {
      const id = String(match[1] || "").trim();
      if (!id || reserved.has(id.toUpperCase()) || seen.has(id)) continue;
      seen.add(id);
      result.push(id);
      if (result.length >= 64) break;
    }
    return result;
  }

function customCSharpDeclaredSystemTypesFromSource(source) {
    const text = String(source || "");
    const result = new Set();
    const namespaceMatch = /\bnamespace\s+([A-Za-z_][A-Za-z0-9_.]*)\s*(?:;|\{)/m.exec(text);
    const namespaceName = namespaceMatch ? String(namespaceMatch[1] || "").trim() : "";
    const declarationPattern = /\b(?:class|struct|interface|enum|record(?:\s+(?:class|struct))?|delegate\s+[^;{}()]+?)\s+([A-Za-z_][A-Za-z0-9_]*)\b/g;
    for (const match of text.matchAll(declarationPattern)) {
      const name = String(match[1] || "").trim();
      if (!name) continue;
      result.add(name);
      if (namespaceName) result.add(`${namespaceName}.${name}`);
    }
    return result;
  }

  function refreshCustomCSharpSystemTypeRegistry() {
    const types = new Set();
    const visited = new WeakSet();
    const appendDocument = (documentValue, depth = 0) => {
      if (!documentValue || typeof documentValue !== "object" || Array.isArray(documentValue) || visited.has(documentValue) || depth > API_COMPOSITE_MAX_NESTING_DEPTH) return;
      visited.add(documentValue);
      for (const node of documentValue.nodes || []) {
        if (!node?.parameters || typeof node.parameters !== "object") continue;
        const mode = String(node.parameters.mode || "");
        if (mode !== "file") continue;
        const source = String(node.parameters.source || node.parameters.code || "");
        for (const type of customCSharpDeclaredSystemTypesFromSource(source)) types.add(type);
      }
      for (const nested of Object.values(documentValue.apiCompositeGraphs || {})) appendDocument(nested, depth + 1);
    };
    appendDocument(graph);
    const visibleDocument = !customCSharpEditor && apiCompositeEditor && typeof apiCompositeEditorDocument === "function"
      ? apiCompositeEditorDocument(apiCompositeEditor) : null;
    appendDocument(visibleDocument);
    window.RMLCustomCSharpDeclaredSystemTypes = Object.freeze([...types].sort());
    window.dispatchEvent(new CustomEvent("rml-custom-csharp-system-types-change", { detail: { types: window.RMLCustomCSharpDeclaredSystemTypes } }));
    return window.RMLCustomCSharpDeclaredSystemTypes;
  }

  function customCSharpPlaceholderTypeHints(source) {
    const text = String(source || "");
    const result = {};
    const placeholder = String.raw`\{\s*([^{}\r\n]+?)\s*\}`;
    const patterns = [
      new RegExp(String.raw`\(\s*([^(){};]+?)\s*\)\s*${placeholder}`, "g"),
      new RegExp(String.raw`${placeholder}\s+as\s+([A-Za-z_][A-Za-z0-9_.]*(?:\s*<[^;{}]+?>)?(?:\[\])?\??)`, "g")
    ];
    const normalizeToken = raw => String(raw || "").trim();
    for (let patternIndex = 0; patternIndex < patterns.length; patternIndex += 1) {
      for (const match of text.matchAll(patterns[patternIndex])) {
        const token = normalizeToken(patternIndex === 0 ? match[2] : match[1]);
        const typeText = String(patternIndex === 0 ? match[1] : match[2]).trim();
        if (token && token.toUpperCase() !== "NEXT" && typeText) result[token] = typeText;
      }
    }
    return result;
  }

function reconcileCustomCSharpRuntimeValuePorts(
    nodeId,
    parameterKey,
    source,
    previousDefinition = null
  ) {
    if (parameterKey !== "actionCode" && parameterKey !== "expressionCode") return false;
    const locations = customCSharpEditorNodeLocations(nodeId);
    if (locations.length === 0) return false;
    const primary = locations[0].node;
    const mode = String(primary?.parameters?.mode || "file");
    if ((parameterKey === "actionCode" && mode !== "action") ||
        (parameterKey === "expressionCode" && mode !== "expression")) return false;

    refreshCustomCSharpSystemTypeRegistry();
    const referencedIds = customCSharpPlaceholderInputIds(source);
    const typeHints = customCSharpPlaceholderTypeHints(source);
    const nextIds = [...referencedIds];
    const previousIds = Array.isArray(primary?.parameters?.customCSharpValueInputIds)
      ? primary.parameters.customCSharpValueInputIds.map(value => String(value || "").trim()).filter(Boolean)
      : [];
    const nextCount = nextIds.length;
    const previousCount = previousIds.length;
    const previousHints = primary?.parameters?.customCSharpValueInputTypes && typeof primary.parameters.customCSharpValueInputTypes === "object"
      ? primary.parameters.customCSharpValueInputTypes : {};
    const nextHints = {};
    for (const id of nextIds) {
      if (typeHints[id]) nextHints[id] = typeHints[id];
      else if (!referencedIds.includes(id) && previousHints[id]) nextHints[id] = previousHints[id];
    }
    const idsChanged = JSON.stringify(previousIds) !== JSON.stringify(nextIds);
    const hintsChanged = JSON.stringify(previousHints) !== JSON.stringify(nextHints);

    const actionShapeMayHaveChanged = parameterKey === "actionCode";
    if (!idsChanged && !hintsChanged && !actionShapeMayHaveChanged) return false;

    const previousSelection = graphMutationSelectionSnapshot();
    const affectedConnectionIds = incidentGraphConnectionIds(nodeId);
    for (const connectionId of previousSelection?.connectionIds || []) affectedConnectionIds.add(connectionId);
    for (const location of locations) {
      location.node.parameters = location.node.parameters && typeof location.node.parameters === "object"
        ? location.node.parameters : {};
      location.node.parameters.variadicInputCount = nextCount;
      location.node.parameters.customCSharpValueInputIds = [...nextIds];
      location.node.parameters.customCSharpValueInputTypes = { ...nextHints };
    }
    graphNodeDefinitionCache = new WeakMap();
    currentAnalysis = null;
    const removedInputIds = new Set(
      previousIds.filter(id =>
        !nextIds.includes(id)
      )
    );
    if (
      removedInputIds.size > 0 &&
      typeof removeGraphConnectionsFromState ===
        "function"
    ) {
      removeGraphConnectionsFromState(
        (graph?.connections || [])
          .filter(connection =>
            String(connection?.toNode || "") ===
              String(nodeId) &&
            removedInputIds.has(
              String(connection?.toPort || "")
            )
          )
          .map(connection => connection.id)
      );
    }
    if (
      typeof synchronizeChangedApiCompositeNodePortContract ===
        "function"
    ) {
      synchronizeChangedApiCompositeNodePortContract(
        nodeId,
        previousDefinition,
        nodeDefinition(primary),
        { exposeCurrent: true }
      );
    }
    renderGraphMutationDelta({
      nodeIds: [...new Set([...(previousSelection?.nodeIds || []), String(nodeId)])],
      connectionIds: affectedConnectionIds,
      nodeContentIds: [String(nodeId)]
    });
    if (
      typeof synchronizeGraphInspectorTypeList ===
        "function"
    ) {
      synchronizeGraphInspectorTypeList(
        nodeId
      );
    }
    refreshDisplayValueNodes();
    scheduleAcceptedGraphPersistenceAfterPaint({
      refreshGeneratedOutput: true,
      refreshCompositeActions: true
    });
    return true;
  }

function roslynTokenEditStatus(nodeId) {
    const job = customCSharpRoslynTokenEdits.get(String(nodeId));
    if (job && job.editor === customCSharpEditor) {
      return window.RMLI18n.t("visual_csharp.token.pending");
    }
    return customCSharpDiagnostics.get(String(nodeId))?.Roslyn?.[0] || "";
}

function refreshRoslynTokenEditStatus(nodeId) {
    const status = dom.inspectorContent?.querySelector(
      `[data-rml-roslyn-token-status="${CSS.escape(String(nodeId))}"]`
    );
    if (!status) return;
    status.textContent = roslynTokenEditStatus(nodeId);
    status.hidden = !status.textContent;
}

function queueRoslynTokenEdit(nodeId, specification, next, node) {
    const id = String(nodeId);
    const editor = customCSharpEditor;
    if (!editor || !graph.nodes.includes(node)) return false;
    const currentJob = customCSharpRoslynTokenEdits.get(id);
    if (currentJob?.editor === editor && currentJob.node === node) {
      currentJob.text = next;
      return false;
    }
    const visual = window.RMLVisualCSharp;
    const parameters = node.parameters;
    if (typeof visual?.sourceHash === "function" &&
        parameters.value === next && parameters.signature === visual.sourceHash(
      `token\0${parameters.syntaxKind}\0${next}`
    )) {
      setCustomCSharpDiagnostics(id, [], { source: "Roslyn" });
      refreshRoslynTokenEditStatus(id);
      return true;
    }
    const job = { editor, node, text: next, epoch: builderProjectEpoch };
    customCSharpRoslynTokenEdits.set(id, job);
    refreshRoslynTokenEditStatus(id);
    const isCurrent = () =>
      customCSharpRoslynTokenEdits.get(id) === job &&
      builderProjectEpoch === job.epoch &&
      customCSharpEditor === job.editor &&
      graph.nodes.includes(job.node);
    window.RMLScheduleTask(async () => {
      try {
        while (isCurrent()) {
          const text = job.text;
          const revision = graphContentMutationSequence;
          const nodes = graph.nodes;
          const connections = graph.connections;
          const outputNodeId = nodes.find(candidate => candidate.operatorId === "csharp.customFileOutput")?.id;
          let result;
          try {
            result = await visual.validateRoslynTokenEdit(
              { nodes, connections, outputNodeId },
              id,
              text,
              source => window.RMLCSharp14Roslyn.parse(source)
            );
          } catch {
            result = { ok: false, reason: "unavailable" };
          }
          if (!isCurrent()) return;
          if (job.text !== text || graphContentMutationSequence !== revision ||
              graph.nodes !== nodes || graph.connections !== connections) {
            continue;
          }
          if (result?.ok !== true) {
            const reason = result?.reason || "unavailable";
            setCustomCSharpDiagnostics(id, [
              window.RMLI18n.t(`visual_csharp.token.${reason}`)
            ], { source: "Roslyn" });
            return;
          }
          setCustomCSharpDiagnostics(id, [], { source: "Roslyn" });
          const updates = result.parameterUpdates;
          const before = node.parameters;
          const tokenLabel = value => String(value).replace(/\s+/gu, " ").slice(0, 64);
          const automaticLabel = node.label &&
            (node.label === tokenLabel(before.value) ||
             node.label === tokenLabel(`${before.syntaxKind} ${before.value}`));
          if (automaticLabel) {
            node.label = tokenLabel(updates.value);
          }
          applyCustomCSharpEditorParameterUpdates(id, specification, text, customCSharpEditorNodeLocations(id), updates);
          if (automaticLabel) {
            renderGraphMutationDelta({ nodeIds: [id], nodeContentIds: [id] });
          }
          return;
        }
      } finally {
        if (customCSharpRoslynTokenEdits.get(id) === job) {
          customCSharpRoslynTokenEdits.delete(id);
          refreshRoslynTokenEditStatus(id);
        }
      }
    });
    return false;
}

function commitCustomCSharpEditorValue(
    nodeId,
    specification,
    value,
    { validateUnchanged = true } = {}
  ) {
    const parameterKey = String(
      specification?.key || "code"
    );
    const next = rememberCustomCSharpEditorDraft(
      nodeId,
      parameterKey,
      value
    );
    const locations =
      customCSharpEditorNodeLocations(nodeId);
    const nodes = locations.map(
      location => location.node
    );
    if (nodes.length === 0) return false;
    if (specification?.roslynTokenText === true) {
      const token = graph.nodes.find(candidate => candidate.id === nodeId && candidate.operatorId === "csharp.roslynToken");
      return token ? queueRoslynTokenEdit(nodeId, specification, next, token) : false;
    }
    if ((!validateUnchanged || specification?.validatedTokenEditor === true) && nodes.every(candidate =>
      String(specification?.readEditorValue?.(candidate) ?? candidate.parameters?.[parameterKey] ?? "") === next)) {
      if (specification?.validatedTokenEditor === true) {
        setCustomCSharpDiagnostics(nodeId, [], { source: "Builder" });
      }
      synchronizeCustomCSharpInspectorValue(nodeId, parameterKey, next);
      return true;
    }
    let validation = null;
    if (
      typeof specification?.validateEditorValue ===
        "function"
    ) {
      try {
        validation = specification.validateEditorValue(
          next,
          nodes[0]
        );
      } catch (error) {
        validation = {
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : String(error)
        };
      }
      if (validation?.ok !== true) {
        setCustomCSharpDiagnostics(
          nodeId,
          [
            String(
              validation?.error ||
                localizedCSharpContractEditorText(
                  "csharp.editor.error.invalid_value",
                  "The structured editor value is invalid."
                )
            )
          ],
          { source: "Builder" }
        );
        return false;
      }
      setCustomCSharpDiagnostics(
        nodeId,
        [],
        { source: "Builder" }
      );
    }
    const validationUpdates =
      validation?.parameterUpdates &&
      typeof validation.parameterUpdates === "object" &&
      !Array.isArray(validation.parameterUpdates)
        ? validation.parameterUpdates
        : {};
    const parameterUpdates = {
      [parameterKey]: next,
      ...validationUpdates
    };
    return applyCustomCSharpEditorParameterUpdates(nodeId, specification, next, locations, parameterUpdates);
  }

function applyCustomCSharpEditorParameterUpdates(nodeId, specification, next, locations, parameterUpdates) {
    const parameterKey = String(specification?.key || "code");
    const nodes = locations.map(location => location.node);
    if (nodes.length === 0) return false;
    const previousDefinition =
      nodeDefinition(nodes[0]);
    const genericStructuralEditor =
      (
        specification?.codeEditor === true ||
        specification?.structuredEditor === true
      ) &&
      previousDefinition?.customCSharpNode !== true &&
      (
        specification?.affectsPorts === true ||
        specification?.affectsNode === true
      );
    const previousSelection = genericStructuralEditor
      ? graphMutationSelectionSnapshot()
      : null;
    const affectedConnectionIds = genericStructuralEditor
      ? incidentGraphConnectionIds(nodeId)
      : null;
    if (genericStructuralEditor) {
      for (const connectionId of
        previousSelection?.connectionIds || []) {
        affectedConnectionIds.add(connectionId);
      }
    }
    if (nodes.every(candidate =>
      Object.entries(parameterUpdates).every(([key, updateValue]) =>
        Object.is(candidate.parameters?.[key], updateValue)
      ))) {
      synchronizeCustomCSharpInspectorValue(
        nodeId,
        parameterKey,
        specification?.readEditorValue?.(nodes[0]) ?? parameterUpdates[parameterKey]
      );
      return true;
    }
    const dependentDefinitions = new Map();
    if (
      genericStructuralEditor &&
      typeof previousDefinition?.apiCompileTimeTypeValue === "function"
    ) {
      for (const connectionId of incidentGraphConnectionIds(nodeId)) {
        const connection = graphConnectionById(connectionId);
        if (
          connection?.fromNode !== nodeId ||
          !previousDefinition.outputs?.some(port =>
            port.id === connection.fromPort && port.type === "type"
          )
        ) continue;
        const target = findGraphNode(connection.toNode);
        if (!target || dependentDefinitions.has(target.id)) continue;
        if (graphInputHasApiGenericBinding(target, connection.toPort)) {
          dependentDefinitions.set(target.id, nodeDefinition(target));
          for (const targetConnectionId of incidentGraphConnectionIds(target.id)) {
            affectedConnectionIds.add(targetConnectionId);
          }
        }
      }
    }
    for (const candidate of nodes) {
      candidate.parameters =
        candidate.parameters &&
        typeof candidate.parameters === "object"
          ? candidate.parameters
          : {};
      Object.assign(candidate.parameters, parameterUpdates);
    }
    const node = nodes[0];
    reconcileCustomCSharpRuntimeValuePorts(
      nodeId,
      parameterKey,
      parameterUpdates[parameterKey],
      previousDefinition
    );
    if (genericStructuralEditor) {
      graphNodeDefinitionCache = new WeakMap();
      currentAnalysis = null;
      if (typeof synchronizeChangedApiCompositeNodePortContract === "function") {
        for (const [dependentId, before] of dependentDefinitions) {
          const dependent = findGraphNode(dependentId);
          if (dependent) {
            synchronizeChangedApiCompositeNodePortContract(
              dependentId,
              before,
              nodeDefinition(dependent)
            );
          }
        }
      }
      const pruneResult = pruneConnections();
      if (
        typeof synchronizeChangedApiCompositeNodePortContract ===
          "function"
      ) {
        synchronizeChangedApiCompositeNodePortContract(
          nodeId,
          previousDefinition,
          nodeDefinition(node),
          { exposeCurrent: true }
        );
      }
      const nodeContentIds = [String(nodeId), ...dependentDefinitions.keys()];
      for (const affectedNodeId of nodeContentIds) {
        for (const connectionId of incidentGraphConnectionIds(affectedNodeId)) {
          affectedConnectionIds.add(connectionId);
        }
      }
      renderGraphMutationDelta({
        nodeIds: [...new Set([...(previousSelection?.nodeIds || []), ...nodeContentIds])],
        connectionIds: affectedConnectionIds,
        nodeContentIds
      });
      refreshDisplayValueNodes();
      scheduleAcceptedGraphPersistenceAfterPaint({
        refreshGeneratedOutput: true,
        refreshCompositeActions: true
      });
      if (pruneResult?.connectionsChanged === true) {
        showGraphMessage(
          localizedCSharpContractEditorText(
            "csharp.editor.warning.connections_removed",
            "Incompatible connections were removed because the validated C# contract changed the node's ports."
          ),
          "warning"
        );
      }
    }
    const synchronization = customCSharpSynchronizationControllers.get(String(nodeId));
    if (synchronization && !synchronization.signal.aborted) {
      synchronization.abort(new DOMException(window.RMLI18n.t("ui.literal.de598a3d6a15"), "AbortError"));
    }
    synchronizeCustomCSharpInspectorValue(
      node.id,
      parameterKey,
      specification?.readEditorValue?.(node) ?? parameterUpdates[parameterKey]
    );
    scheduleCustomCSharpLiveDiagnostics(
      node,
      specification,
      next
    );
    let sourceGraphSynchronizationScheduled =
      false;

    const editsOwnerSource =
      parameterKey === "source" &&
      nodeDefinition(node)?.customCSharpFile === true;

    if (editsOwnerSource) {
      markCustomCSharpSourceAuthoritative(
        locations,
        next
      );

      sourceGraphSynchronizationScheduled =
        scheduleCustomCSharpSourceGraphSynchronization(
          locations,
          next
        );
    } else if (
      customCSharpEditor &&
      graph.nodes?.includes(node)
    ) {
      markCustomCSharpGraphAuthoritative(
        "parameter"
      );
    }
    if (sourceGraphSynchronizationScheduled) {
      markCustomCSharpEditorPersistenceDirty();
    } else {
      scheduleCustomCSharpEditorPersistence();
    }
    return true;
  }

function clearGraphCanvasForCustomCSharpEditor() {
    cancelInteraction(false);
    if (graphNodeVirtualizationFrame) {
      cancelAnimationFrame(
        graphNodeVirtualizationFrame
      );
      graphNodeVirtualizationFrame = 0;
    }
    if (graphWireRenderFrame) {
      cancelAnimationFrame(
        graphWireRenderFrame
      );
      graphWireRenderFrame = 0;
    }
    graphWireFullRenderPending = false;
    graphWirePartialConnectionIds.clear();
    releaseGraphToolbarResizeTracking();
    detachGraphHybridRenderer();
    graphNodeVirtualizationSignature = "";
    dom.builderCanvas?.replaceChildren();
    dom.root = null;
    dom.navigationTrail = null;
    dom.toolbar = null;
    dom.viewport = null;
    dom.stage = null;
    dom.wires = null;
    dom.nodesHost = null;
    dom.gpuCanvas = null;
    dom.toast = null;
    dom.sourceBadge = null;
    dom.editModeButton = null;
  }

function createCustomCSharpInlineFrame(
    editorKey,
    title
  ) {
    customCSharpInlineEditorKey = editorKey;
    clearGraphCanvasForCustomCSharpEditor();
    const frame = document.createElement("iframe");
    frame.className =
      "rml-custom-csharp-inline-editor";
    frame.src = "about:blank";
    frame.title = String(
      title || customCSharpUiText("custom_csharp.editor.title", "Custom C# code editor")
    );
    frame.setAttribute(
      "aria-label",
      frame.title
    );
    frame.setAttribute("scrolling", "no");
    const shell =
      document.createElement("div");
    shell.className =
      "rml-custom-csharp-inline-shell";
    const navigationTrail =
      createGraphNavigationTrail({
        inlineEditorKey: editorKey,
        inlineEditorTitle: title
      });
    shell.append(
      navigationTrail,
      frame
    );
    dom.builderCanvas?.appendChild(shell);
    dom.navigationTrail =
      navigationTrail;
    if (dom.canvasTitle) {
      dom.canvasTitle.innerHTML =
        "<small>{{i18n:ui.text.ba090b5e07cf}}</small> {{i18n:ui.hardgate.embedded_code_editor}}";
    }
    if (dom.activeContainerName) {
      dom.activeContainerName.textContent =
        window.RMLI18n.t("{{i18n:js.presentation.f8d8a83a9d7b}}");
    }
    updatePackButton();
    return frame;
  }

function bringCustomCSharpOverlayToFront(
    overlay
  ) {
    if (!overlay?.isConnected) return;
    if (
      customCSharpEditorOverlayZ >=
      2147482950
    ) {
      customCSharpEditorOverlayZ =
        2147482200;
      const overlays = [
        ...document.querySelectorAll(
          ".rml-custom-csharp-editor-overlay"
        )
      ].sort(
        (left, right) =>
          (Number(left.dataset.rmlOverlayZ) || 0) -
          (Number(right.dataset.rmlOverlayZ) || 0)
      );
      for (const candidate of overlays) {
        customCSharpEditorOverlayZ += 1;
        candidate.dataset.rmlOverlayZ = String(
          customCSharpEditorOverlayZ
        );
      }
    }
    customCSharpEditorOverlayZ += 1;
    overlay.dataset.rmlOverlayZ = String(
      customCSharpEditorOverlayZ
    );
  }

function createCustomCSharpOverlayFrame(
    editorKey,
    title
  ) {
    const overlay =
      document.createElement("section");
    overlay.className =
      "rml-custom-csharp-editor-overlay";
    overlay.dataset.editorKey =
      hashText(editorKey);
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute(
      "aria-label",
      String(title || customCSharpUiText("custom_csharp.editor.title", "Custom C# code editor"))
    );
    const refreshScrollLayerVisual = () =>
      window.RMLUniversalScrollLayers
        ?.refresh?.();

    const titlebar =
      document.createElement("div");
    titlebar.className =
      "rml-custom-csharp-overlay-titlebar";
    const heading =
      document.createElement("strong");
    heading.textContent = String(
      title || customCSharpUiText("custom_csharp.editor.title", "Custom C# code editor")
    );
    const actions =
      document.createElement("div");
    actions.className =
      "rml-custom-csharp-overlay-window-actions";
    const windowIcon = name =>
      `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="assets/rml-icons.svg?v=1.25.00-canonical-type-reconciliation-startup-recovery#icon-${name}"></use></svg>`;
    const returnIcon = windowIcon("back");
    const minimizeIcon = windowIcon("minimize");
    const maximizeIcon = windowIcon("maximize");
    const restoreIcon = windowIcon("restore");
    const closeIcon = windowIcon("close");
    const windowButton = (
      label,
      icon,
      handler
    ) => {
      const button =
        document.createElement("button");
      button.type = "button";
      button.innerHTML = icon;
      button.title = label;
      button.setAttribute(
        "aria-label",
        label
      );
      button.addEventListener(
        "click",
        event => {
          event.stopPropagation();
          handler(button);
        }
      );
      return button;
    };
    const returnToEditor = windowButton(
      window.RMLI18n.t("ui.auto.6f52e3afd3c5"),
      returnIcon,
      () =>
        moveCustomCSharpEditorToInline(
          editorKey
        )
    );
    const minimize = windowButton(
      customCSharpUiText("custom_csharp.editor.minimize", "Minimize editor overlay"),
      minimizeIcon,
      button => {
        const minimized =
          overlay.classList.toggle(
            "minimized"
          );
        if (minimized) {
          overlay.classList.remove(
            "maximized"
          );
          maximize.innerHTML = maximizeIcon;
          maximize.setAttribute(
            "aria-label",
            window.RMLI18n.t("{{i18n:js.presentation.2cda3d1fddc5}}")
          );
          maximize.title =
            window.RMLI18n.t("{{i18n:js.presentation.2cda3d1fddc5}}");
        }
        button.setAttribute(
          "aria-label",
          minimized
            ? customCSharpUiText("custom_csharp.editor.restore", "Restore editor overlay")
            : customCSharpUiText("custom_csharp.editor.minimize", "Minimize editor overlay")
        );
        button.title =
          button.getAttribute("aria-label");
        bringCustomCSharpOverlayToFront(
          overlay
        );
        refreshScrollLayerVisual();
      }
    );
    const maximize = windowButton(
      customCSharpUiText("custom_csharp.editor.maximize", "Maximize editor overlay"),
      maximizeIcon,
      button => {
        overlay.classList.remove(
          "minimized"
        );
        minimize.setAttribute(
          "aria-label",
          window.RMLI18n.t("{{i18n:js.presentation.4a0f44da0881}}")
        );
        minimize.title =
          window.RMLI18n.t("{{i18n:js.presentation.4a0f44da0881}}");
        const maximized =
          overlay.classList.toggle(
            "maximized"
          );
        button.innerHTML =
          maximized ? restoreIcon : maximizeIcon;
        button.setAttribute(
          "aria-label",
          maximized
            ? customCSharpUiText("custom_csharp.editor.restore", "Restore editor overlay")
            : customCSharpUiText("custom_csharp.editor.maximize", "Maximize editor overlay")
        );
        button.title =
          button.getAttribute("aria-label");
        bringCustomCSharpOverlayToFront(
          overlay
        );
        refreshScrollLayerVisual();
      }
    );
    const close = windowButton(
      customCSharpUiText("custom_csharp.editor.close", "Close editor overlay"),
      closeIcon,
      () =>
        closeCustomCSharpEditorRecord(
          editorKey
        )
    );
    actions.append(
      returnToEditor,
      minimize,
      maximize,
      close
    );
    titlebar.append(
      heading,
      actions
    );

    const frame =
      document.createElement("iframe");
    frame.className =
      "rml-custom-csharp-overlay-frame";
    frame.src = "about:blank";
    frame.title = String(
      title || customCSharpUiText("custom_csharp.editor.title", "Custom C# code editor")
    );
    frame.setAttribute(
      "aria-label",
      frame.title
    );
    frame.setAttribute("scrolling", "no");
    overlay.append(
      titlebar,
      frame
    );
    document.body.appendChild(overlay);
    bringCustomCSharpOverlayToFront(
      overlay
    );

    let drag = null;
    titlebar.addEventListener(
      "pointerdown",
      event => {
        if (
          event.button !== 0 ||
          event.target?.closest?.("button") ||
          overlay.classList.contains(
            "maximized"
          )
        ) {
          return;
        }
        const rectangle =
          overlay.getBoundingClientRect();
        drag = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          left: rectangle.left,
          top: rectangle.top
        };
        bringCustomCSharpOverlayToFront(
          overlay
        );
        try {
          titlebar.setPointerCapture?.(
            event.pointerId
          );
        } catch {}
        event.preventDefault();
      }
    );
    titlebar.addEventListener(
      "pointermove",
      event => {
        if (
          !drag ||
          drag.pointerId !== event.pointerId
        ) {
          return;
        }
        const rectangle =
          overlay.getBoundingClientRect();
        const left = nodeGraphClamp(
          drag.left +
            event.clientX - drag.startX,
          0,
          Math.max(
            0,
            window.innerWidth -
              Math.min(80, rectangle.width)
          )
        );
        const top = nodeGraphClamp(
          drag.top +
            event.clientY - drag.startY,
          0,
          Math.max(
            0,
            window.innerHeight - 38
          )
        );
        overlay.dataset.rmlOverlayLeft =
          String(left);
        overlay.dataset.rmlOverlayTop =
          String(top);
        refreshScrollLayerVisual();
        event.preventDefault();
      }
    );
    const finishDrag = event => {
      if (
        !drag ||
        drag.pointerId !== event.pointerId
      ) {
        return;
      }
      drag = null;
      try {
        titlebar.releasePointerCapture?.(
          event.pointerId
        );
      } catch {}
      refreshScrollLayerVisual();
    };
    titlebar.addEventListener(
      "pointerup",
      finishDrag
    );
    titlebar.addEventListener(
      "pointercancel",
      finishDrag
    );
    titlebar.addEventListener(
      "dblclick",
      event => {
        if (!event.target?.closest?.("button")) {
          maximize.click();
        }
      }
    );
    overlay.addEventListener(
      "pointerdown",
      () =>
        bringCustomCSharpOverlayToFront(
          overlay
        ),
      true
    );

    return { overlay, frame };
  }

function restoreGraphAfterCustomCSharpInlineEditor(
    editorKey
  ) {
    if (customCSharpInlineEditorKey !== editorKey) {
      return;
    }
    customCSharpInlineEditorKey = "";
    const workSession =
      beginGraphTransitionWork({
        kicker: customCSharpEditor
          ? customCSharpUiText("custom_csharp.context.custom_csharp", "Custom C#")
          : apiCompositeEditor
            ? customCSharpUiText("custom_csharp.context.api_composite", "API Composite")
            : customCSharpUiText("custom_csharp.context.runtime_graph", "Runtime Graph"),
        title: window.RMLI18n.t("ui.auto.dd2ed6d98fd7"),
        message:
          window.RMLI18n.t("ui.auto.d660539cad69"),
        detail:
          window.RMLI18n.t("ui.literal.a7711a55a69b"),
        progress: 38
      });
    if (dom.canvasTitle) {
      dom.canvasTitle.innerHTML =
        customCSharpEditor
          ? "<small>{{i18n:ui.text.2cc1849f3259}}</small> {{i18n:ui.hardgate.custom_csharp_file}}"
          : apiCompositeEditor
            ? "<small>{{i18n:ui.text.8d603613c478}}</small> {{i18n:ui.hardgate.api_logic_structure}}"
            : "<small>{{i18n:index.text.3750977cd79e}}</small> {{i18n:ui.hardgate.typed_runtime_graph}}";
    }
    if (dom.activeContainerName) {
      dom.activeContainerName.textContent =
        customCSharpEditor
          ? customCSharpUiFormat("custom_csharp.context.isolated", { file: customCSharpEditor.fileName }, `Isolated · ${customCSharpEditor.fileName}`)
          : apiCompositeEditor
            ? customCSharpUiFormat("custom_csharp.context.composite", { title: apiCompositeEditor.title }, `Composite · ${apiCompositeEditor.title}`)
            : customCSharpUiText("custom_csharp.context.exact_type_matching", "Exact type matching");
    }
    if (
      graph?.active &&
      runtimeGraphViewActive &&
      dom.builderCanvas
    ) {
      try {
        bindGraphTransitionWorkTarget();
        renderGraphCanvas();
      } catch (error) {
        finishGraphTransitionWork(
          workSession
        );
        throw error;
      }
    } else {
      window.RMLBuilderWork?.finish?.(
        workSession
      );
    }
    updatePackButton();
  }

function closeCustomCSharpEditorRecord(
    editorKey,
    { restoreGraph = true } = {}
  ) {
    const record =
      customCSharpDetachedEditors.get(editorKey);
    if (!record) return;
    customCSharpDetachedEditors.delete(editorKey);
    record.dispose?.();
    if (
      customCSharpActiveEditorKey === editorKey
    ) {
      customCSharpActiveEditorKey = "";
    }
    customCSharpEditorDraftValues.delete(
      editorKey
    );
    cancelCustomCSharpLiveDiagnostics(
      record.nodeId,
      record.parameterKey
    );
    if (record.mode === "inline") {
      record.frame?.remove();
      if (restoreGraph) {
        restoreGraphAfterCustomCSharpInlineEditor(
          editorKey
        );
      } else if (
        customCSharpInlineEditorKey === editorKey
      ) {
        customCSharpInlineEditorKey = "";
      }
      return;
    }
    if (record.mode === "overlay") {
      record.overlay?.remove();
      return;
    }
    if (record.popup?.closed === false) {
      record.popup.close();
    }
  }

function customCSharpFindNavigationDirection(
    event
  ) {
    const key = String(event?.key || "").toLowerCase();
    const code = String(event?.code || "").toLowerCase();
    const legacy = Number(event?.keyCode) || 0;
    const f3 = key === "f3" || code === "f3" || legacy === 114;
    const g = key === "g" || code === "keyg" || legacy === 71;
    if (
      f3 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      return event.shiftKey ? -1 : 1;
    }
    if (
      g &&
      (event.ctrlKey || event.metaKey) &&
      !event.altKey
    ) {
      return event.shiftKey ? -1 : 1;
    }
    return 0;
  }

function installCustomCSharpShortcutBootstrap(
    hostWindow
  ) {
    const property =
      "RMLCustomCSharpSearchShortcutBootstrap";
    const previous = hostWindow?.[property];
    previous?.dispose?.();

    const claimedKeys = new Set();
    const pendingDirections = [];
    let delegate = null;
    let disposed = false;
    let broker = null;

    const shortcutKey = event =>
      String(
        event.code ||
        event.key ||
        event.keyCode ||
        ""
      ).toLowerCase();
    const claim = event => {
      if (event.cancelable) {
        event.preventDefault();
      }
      try {
        event.returnValue = false;
      } catch {}
      event.stopImmediatePropagation();
    };
    const enqueue = (
      direction,
      event = null
    ) => {
      const normalized = direction < 0 ? -1 : 1;
      if (typeof delegate === "function") {
        delegate(normalized, event);
        return true;
      }
      if (
        event?.repeat !== true &&
        event?.isComposing !== true
      ) {
        pendingDirections.push(normalized);
        if (pendingDirections.length > 8) {
          pendingDirections.shift();
        }
      }
      return true;
    };
    const handleKeyDown = event => {
      const direction =
        customCSharpFindNavigationDirection(event);
      if (direction === 0) return;
      claim(event);
      claimedKeys.add(shortcutKey(event));
      if (!event.isComposing) {
        enqueue(direction, event);
      }
    };
    const handleKeyUp = event => {
      if (!claimedKeys.delete(shortcutKey(event))) {
        return;
      }
      claim(event);
    };
    const clearClaims = () => claimedKeys.clear();
    const listenerOptions = {
      capture: true,
      passive: false
    };

    hostWindow.addEventListener(
      "keydown",
      handleKeyDown,
      listenerOptions
    );
    hostWindow.addEventListener(
      "keyup",
      handleKeyUp,
      listenerOptions
    );
    hostWindow.addEventListener(
      "blur",
      clearClaims
    );

    broker = Object.freeze({
      version:
        CUSTOM_CSHARP_SHORTCUT_BOOTSTRAP_VERSION,
      enqueue,
      activate(callback) {
        if (disposed) return false;
        delegate =
          typeof callback === "function"
            ? callback
            : null;
        if (!delegate) return false;
        const queued = pendingDirections.splice(0);
        for (const direction of queued) {
          delegate(direction, null);
        }
        return true;
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        delegate = null;
        pendingDirections.length = 0;
        claimedKeys.clear();
        hostWindow.removeEventListener(
          "keydown",
          handleKeyDown,
          true
        );
        hostWindow.removeEventListener(
          "keyup",
          handleKeyUp,
          true
        );
        hostWindow.removeEventListener(
          "blur",
          clearClaims
        );
        if (hostWindow[property] === broker) {
          try {
            delete hostWindow[property];
          } catch {}
        }
      }
    });

    Object.defineProperty(
      hostWindow,
      property,
      {
        value: broker,
        writable: false,
        enumerable: false,
        configurable: true
      }
    );
    return broker;
  }

function prepareCustomCSharpEditorHost(
    hostWindow,
    title
  ) {
    const shortcutBootstrap =
      installCustomCSharpShortcutBootstrap(
        hostWindow
      );
    hostWindow.document.title = title;
    hostWindow.document.body.replaceChildren();
    window.RMLClassStyles?.observe(
      hostWindow.document
    );
    const stylesheet =
      hostWindow.document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = new URL(
      "styles/features/styles.runtime-graph.css?v=1.25.00-canonical-type-reconciliation-startup-recovery&generic-type-guidance=1&roslyn-syntax-kind=1&roslyn-token-edit=1&syntax-value=1",
      window.location.href
    ).href;
    hostWindow.document.head.appendChild(
      stylesheet
    );
    const loading =
      hostWindow.document.createElement("p");
    loading.className =
      "rml-custom-csharp-loading";
    loading.textContent =
      window.RMLI18n.t("{{i18n:js.presentation.528235088292}}");
    hostWindow.document.body.appendChild(loading);
    return shortcutBootstrap;
  }

async function createCustomCSharpExternalHost(
    editorKey,
    title
  ) {
    const sourceScreen = window.screen || {};
    const availableLeft =
      Number(sourceScreen.availLeft) || 0;
    const availableTop =
      Number(sourceScreen.availTop) || 0;
    const availableWidth = Math.max(
      640,
      Number(sourceScreen.availWidth) || 1440
    );
    const availableHeight = Math.max(
      480,
      Number(sourceScreen.availHeight) || 900
    );
    const popupWidth =
      Math.min(1040, availableWidth);
    const popupHeight =
      Math.min(760, availableHeight);
    const popupLeft =
      availableLeft +
      Math.max(0, (availableWidth - popupWidth) / 2);
    const popupTop =
      availableTop +
      Math.max(0, (availableHeight - popupHeight) / 2);
    const popupFeatures = [
      "popup=yes",
      `left=${Math.round(popupLeft)}`,
      `top=${Math.round(popupTop)}`,
      `width=${Math.round(popupWidth)}`,
      `height=${Math.round(popupHeight)}`,
      "resizable=yes",
      "scrollbars=no",
      "toolbar=no",
      "location=no",
      "menubar=no",
      "status=no"
    ].join(",");
    const popupName =
      `rml-custom-csharp-${hashText(editorKey)}`;
    let hostWindow = null;
    try {
      hostWindow = window.open(
        "",
        popupName,
        popupFeatures
      );
    } catch {}
    if (!hostWindow) {
      showGraphMessage(
        window.RMLI18n.t("ui.literal.a5694eeaa1f5"),
        "error"
      );
      return null;
    }
    hostWindow.document.title = String(
      title || customCSharpUiText("custom_csharp.editor.title", "Custom C# code editor")
    );
    hostWindow.focus?.();
    return { hostWindow };
  }

function customCSharpNodeDropType(
    value,
    fallback = "object"
  ) {
    const type = String(
      value || fallback
    )
      .trim()
      .replace(/^global::/, "")
      .replace(/&$/, "")
      .replace(/\+/g, ".");
    if (!type || /[`!]/.test(type)) {
      return fallback;
    }
    return type;
  }

function customCSharpNodeDropQualifiedType(
    value,
    fallback = "object"
  ) {
    const type = customCSharpNodeDropType(
      value,
      fallback
    );
    if (
      type === "object" ||
      type === "void" ||
      /^[a-z][A-Za-z0-9_?]*$/.test(type)
    ) {
      return type;
    }
    return `global::${type}`;
  }

function customCSharpNodeDropDefault(
    value
  ) {
    const type = customCSharpNodeDropQualifiedType(
      value
    );
    return `default(${type})`;
  }

function customCSharpApiNodeDropRepresentation(
    definition
  ) {
    const contract =
      definition?.apiVerification;
    if (
      definition?.catalogGenerated !== true ||
      !contract ||
      typeof contract !== "object"
    ) {
      return null;
    }
    const kind = String(
      contract.kind ||
      definition.apiMemberKind ||
      "method"
    );
    const owner =
      customCSharpNodeDropQualifiedType(
        contract.ownerType ||
          definition.catalogType,
        "object"
      );
    const member = String(
      contract.memberName ||
        definition.catalogMember ||
        "Member"
    );
    const parameters = Array.isArray(
      contract.parameters
    )
      ? contract.parameters
      : [];
    const argumentsList = parameters.map(
      (parameter, index) => {
        const name = graphCsIdentifier(
          parameter?.name ||
            `argument${index + 1}`,
          `Argument${index + 1}`
        );
        if (parameter?.isOut === true) {
          return `/* ${name} */ out _`;
        }
        const value = customCSharpNodeDropDefault(
          parameter?.elementType ||
            parameter?.type ||
            "object"
        );
        if (parameter?.isByRef === true) {
          const type =
            customCSharpNodeDropQualifiedType(
              parameter?.elementType ||
                parameter?.type ||
                "object"
            );
          return `/* ref ${name} */ ref global::System.Runtime.CompilerServices.Unsafe.NullRef<${type}>()`;
        }
        return `/* ${name} */ ${value}`;
      }
    );
    const target = contract.isStatic === true
      ? owner
      : `default(${owner})!`;
    const returnType =
      customCSharpNodeDropQualifiedType(
        contract.returnType ||
          (kind === "constructor"
            ? contract.ownerType
            : "void"),
        kind === "constructor"
          ? owner
          : "void"
      );
    const callArguments =
      argumentsList.join(", ");
    let expression = "";
    let statement = "";

    if (kind === "type") {
      expression = `typeof(${owner})`;
    } else if (kind === "constructor") {
      expression =
        `new ${owner}(${callArguments})`;
    } else if (kind === "property-get") {
      expression = parameters.length
        ? `${target}[${callArguments}]`
        : `${target}.${member}`;
    } else if (kind === "property-set") {
      const value = argumentsList.at(-1) ||
        customCSharpNodeDropDefault("object");
      const indexes = argumentsList.slice(
        0,
        -1
      );
      statement = indexes.length
        ? `${target}[${indexes.join(", ")}] = ${value};`
        : `${target}.${member} = ${value};`;
    } else if (kind === "field-get") {
      expression = `${target}.${member}`;
    } else if (kind === "field-set") {
      statement =
        `${target}.${member} = ${argumentsList[0] || customCSharpNodeDropDefault(contract.returnType)};`;
    } else if (kind === "event") {
      statement =
        `${target}.${member} += ${customCSharpNodeDropDefault(contract.returnType)}!;`;
    } else {
      expression =
        `${target}.${member}(${callArguments})`;
      if (
        returnType === "void" ||
        returnType === "global::System.Void"
      ) {
        statement = `${expression};`;
        expression = "";
      }
    }

    return {
      expression,
      statement,
      returnType,
      signature:
        `${customCSharpNodeDropType(contract.ownerType)}.${member}`
    };
  }

function customCSharpNodeDropPortType(
    definition,
    node,
    direction,
    portId,
    fallback = "object"
  ) {
    const ports = direction === "input"
      ? definition?.inputs
      : definition?.outputs;
    const specification =
      (Array.isArray(ports) ? ports : [])
        .find(port => port?.id === portId) ||
      (Array.isArray(ports) ? ports : [])
        .find(port => port?.type !== "impulse");
    const configured = String(
      node?.parameters?.valueType || ""
    );
    const type =
      specification?.type ||
      (
        specification?.typeVar &&
        configured &&
        configured !== "auto"
          ? configured
          : fallback
      );
    return customCSharpNodeDropQualifiedType(
      type,
      fallback
    );
  }

function customCSharpSyntaxNodeDropRepresentation(
    definition,
    node
  ) {
    if (
      typeof definition?.syntaxRender !==
      "function"
    ) {
      return null;
    }
    const renderNode = node || {
      id: "dropped-csharp-node",
      operatorId: "",
      parameters: {}
    };
    const input = id => {
      const specification =
        definition.inputs?.find(
          port => port?.id === id
        );
      if (
        specification?.type ===
          "csharpSyntax"
      ) {
        return "";
      }
      const type =
        customCSharpNodeDropPortType(
          definition,
          renderNode,
          "input",
          id
        );
      return `/* ${graphCsIdentifier(specification?.label || id, "Value")} */ default(${type})`;
    };
    const context = {
      node: renderNode,
      title:
        definition.title ||
        renderNode.operatorId ||
        "C# node",
      input,
      graphValue: input,
      variadic: () =>
        (definition.inputs || []).map(
          port => input(port.id)
        ),
      diagnostic() {},
      requireUnsafe() {}
    };
    try {
      const rendered = String(
        definition.syntaxRender(context) || ""
      ).trim();
      return rendered
        ? {
            expression: rendered,
            statement: "",
            returnType: "object",
            exactSyntax: true
          }
        : null;
    } catch {
      return null;
    }
  }

function customCSharpBuiltInNodeDropRepresentation(
    operatorId,
    definition,
    node
  ) {
    const renderNode = node || {
      id: "dropped-builder-node",
      operatorId,
      parameters: {}
    };
    const valueType =
      customCSharpNodeDropPortType(
        definition,
        renderNode,
        "output",
        "",
        /^(?:math\.|cast\.)/.test(operatorId)
          ? "double"
          : "object"
      );
    const input = (
      id,
      fallback = valueType
    ) => {
      const type =
        customCSharpNodeDropPortType(
          definition,
          renderNode,
          "input",
          id,
          fallback
        );
      const label =
        definition.inputs?.find(
          port => port?.id === id
        )?.label || id;
      return `/* ${graphCsIdentifier(label, "Value")} */ default(${type})`;
    };
    const variadic = () => {
      const ids =
        definition?.variadicInputs
          ? variadicInputIds(renderNode)
          : (definition?.inputs || [])
              .filter(port =>
                port?.type !== "impulse"
              )
              .map(port => port.id);
      return ids.map(id => input(id));
    };
    let expression = "";
    let statement = "";
    let returnType = valueType;

    switch (operatorId) {
      case "constant.number": {
        const type = String(
          renderNode.parameters?.valueType ||
            "float"
        );
        const concreteType =
          type === "auto" ? "float" : type;
        returnType =
          customCSharpNodeDropQualifiedType(
            graphCsType(concreteType)
          );
        expression = graphCsNumberLiteral(
          renderNode.parameters?.value ?? 0,
          concreteType
        );
        break;
      }
      case "constant.bool":
        returnType = "bool";
        expression =
          renderNode.parameters?.value === true
            ? "true"
            : "false";
        break;
      case "constant.string":
        returnType = "string";
        expression =
          `"${graphCsEscapeString(renderNode.parameters?.value || "")}"`;
        break;
      case "constant.color":
        returnType = "colorX";
        expression = graphCsColorLiteral(
          renderNode.parameters?.value,
          renderNode.parameters?.colorProfile,
          renderNode.parameters?.colorStrength
        );
        break;
      case "constant.typedDefault":
        returnType =
          customCSharpNodeDropQualifiedType(
            renderNode.parameters?.valueType ||
              valueType
          );
        expression = `default(${returnType})`;
        break;
      case "math.add":
        expression = `(${variadic().join(" + ")})`;
        break;
      case "math.subtract":
        expression =
          `(${input("a")} - ${input("b")})`;
        break;
      case "math.multiply":
        expression = `(${variadic().join(" * ")})`;
        break;
      case "math.divide":
        expression =
          `(${input("a")} / ${input("b")})`;
        break;
      case "math.minimum":
      case "math.maximum": {
        const method =
          operatorId === "math.minimum"
            ? "Min"
            : "Max";
        expression = variadic().reduce(
          (left, right) =>
            left
              ? `global::System.Math.${method}(${left}, ${right})`
              : right,
          ""
        );
        break;
      }
      case "math.clamp":
        expression =
          `global::System.Math.Clamp(${input("value")}, ${input("min")}, ${input("max")})`;
        break;
      case "math.negate":
        expression = `(-${input("value")})`;
        break;
      case "math.absolute":
        expression =
          `global::System.Math.Abs(${input("value")})`;
        break;
      case "math.lerp":
        expression =
          `(${input("a")} + (${input("b")} - ${input("a")}) * ${input("t", "float")})`;
        break;
      case "logic.and":
        returnType = "bool";
        expression = `(${variadic().join(" && ")})`;
        break;
      case "logic.or":
        returnType = "bool";
        expression = `(${variadic().join(" || ")})`;
        break;
      case "logic.not":
        returnType = "bool";
        expression =
          `(!${input("value", "bool")})`;
        break;
      case "logic.equal":
        returnType = "bool";
        expression =
          `global::System.Collections.Generic.EqualityComparer<object>.Default.Equals(${input("a", "object")}, ${input("b", "object")})`;
        break;
      case "logic.greater":
      case "logic.less":
        returnType = "bool";
        expression =
          `(${input("a", "double")} ${operatorId === "logic.greater" ? ">" : "<"} ${input("b", "double")})`;
        break;
      case "logic.select":
        expression =
          `(${input("condition", "bool")} ? ${input("true")} : ${input("false")})`;
        break;
      case "cast.doubleToFloat":
        returnType = "float";
        expression =
          `((float)${input("value", "double")})`;
        break;
      case "cast.floatToInt":
        returnType = "int";
        expression =
          `((int)${input("value", "float")})`;
        break;
      case "cast.toString":
        returnType = "string";
        expression =
          `global::System.Convert.ToString(${input("value", "object")}) ?? string.Empty`;
        break;
      case "resonite.valueRelay":
      case "resonite.displayValue":
        expression = input("value");
        break;
      case "flow.branch":
        returnType = "void";
        statement =
          `if (${input("condition", "bool")})\n{\n    // True path\n}\nelse\n{\n    // False path\n}`;
        break;
      case "flow.gate":
        returnType = "void";
        statement =
          `if (${input("open", "bool")})\n{\n    // Passed path\n}`;
        break;
      default: {
        const simpleApi = {
          node: renderNode,
          definition,
          type: valueType,
          className: "GeneratedMod",
          graphClassName: "GeneratedNodeGraph",
          namespaceName: "GeneratedNamespace",
          input: id => ({
            code: input(id),
            type: valueType
          }),
          emit: () => "",
          token: graphCsMethodToken,
          identifier: graphCsIdentifier,
          escapeString: graphCsEscapeString,
          csType: graphCsType,
          csDefault: graphCsDefault,
          addField() {},
          addMember() {},
          addUsing() {},
          require() {},
          diagnostic() {}
        };
        try {
          if (
            typeof definition?.codegenExpression ===
              "function"
          ) {
            expression = String(
              definition.codegenExpression(
                simpleApi
              ) || ""
            );
          } else if (
            typeof definition?.codegenAction ===
              "function"
          ) {
            returnType = "void";
            statement = String(
              definition.codegenAction(
                simpleApi
              ) || ""
            );
          }
        } catch {
          expression = "";
          statement = "";
        }
        break;
      }
    }

    if (!expression && !statement) {
      const valueOutput =
        definition?.outputs?.find(
          port => port?.type !== "impulse"
        );
      if (valueOutput) {
        returnType =
          customCSharpNodeDropPortType(
            definition,
            renderNode,
            "output",
            valueOutput.id
          );
        expression = `default(${returnType})`;
      } else {
        returnType = "void";
        statement =
          "// TODO: connect the Builder node inputs and continuation here.";
      }
    }
    return {
      expression,
      statement,
      returnType,
      exactSyntax: false
    };
  }

function customCSharpNodeDropSnippet(
    payload,
    specification,
    resolvedDefinition = null,
    resolvedNode = null
  ) {
    const operatorId = String(
      payload?.operatorId || ""
    );
    if (!operatorId) return null;
    const definition =
      resolvedDefinition ||
      OPERATOR_DEFINITIONS[operatorId];
    if (!definition) return null;
    const title = String(
      definition.title ||
        payload?.title ||
        operatorId
    );
    const methodName =
      `Node_${graphCsIdentifier(title, "Node")}`;
    const parameterKey = String(
      specification?.key || "code"
    );
    const api =
      customCSharpApiNodeDropRepresentation(
        definition
      );
    const syntax = !api
      ? customCSharpSyntaxNodeDropRepresentation(
          definition,
          resolvedNode
        )
      : null;
    const builtIn = !api && !syntax
      ? customCSharpBuiltInNodeDropRepresentation(
          operatorId,
          definition,
          resolvedNode
        )
      : null;
    const representation =
      api || syntax || builtIn;
    const comment =
      `// Builder node: ${title}`;
    let snippet;

    if (representation) {
      if (representation.exactSyntax) {
        snippet =
          `${comment}\n${representation.expression}`;
      } else if (parameterKey === "expressionCode") {
        snippet = representation.expression ||
          `default(object) /* ${graphCsEscapeString(title)} is an action node */`;
      } else if (parameterKey === "actionCode") {
        const action = representation.statement ||
          `_ = ${representation.expression};`;
        snippet = `${comment}\n${action}`;
      } else {
        const returnsVoid =
          representation.returnType === "void" ||
          representation.returnType ===
            "global::System.Void" ||
          Boolean(representation.statement);
        snippet = returnsVoid
          ? `${comment}\nprivate static void ${methodName}()\n{\n${String(representation.statement || `${representation.expression};`).split("\n").map(line => `    ${line}`).join("\n")}\n}`
          : `${comment}\nprivate static ${representation.returnType} ${methodName}()\n{\n    return ${representation.expression};\n}`;
      }
    } else {
      if (parameterKey === "expressionCode") {
        snippet = `default(object) /* TODO: map ${graphCsEscapeString(title)} */`;
      } else if (parameterKey === "actionCode") {
        snippet =
          `${comment}\n// TODO: map this node action.\n{NEXT}`;
      } else {
        snippet =
          `${comment}\nprivate static object? ${methodName}()\n{\n    // TODO: map this node's runtime inputs.\n    return default;\n}`;
      }
    }

    return {
      snippet,
      status:
        customCSharpUiFormat(
          "custom_csharp.editor.inserted",
          { title },
          `${title} was inserted as C# at the cursor.`
        )
    };
  }

function mountCustomCSharpEditorPresentation({
    nodeId,
    specification,
    mode,
    hostWindow,
    frame = null,
    overlay = null,
    editorState = null,
    initialValue = ""
  }) {
    const parameterKey = String(
      specification?.key || "code"
    );
    const editorKey =
      customCSharpDetachedEditorKey(
        nodeId,
        parameterKey
      );
    rememberCustomCSharpEditorDraft(
      nodeId,
      parameterKey,
      initialValue
    );
    const title =
      customCSharpUiFormat(
        "custom_csharp.editor.window_title",
        { label: String(specification?.label || "Custom C#") },
        `${String(specification?.label || "Custom C#")} · Code editor`
      );
    const shortcutBootstrap = prepareCustomCSharpEditorHost(
      hostWindow,
      title
    );
    const pendingRecord = {
      editorKey,
      popup: hostWindow,
      frame,
      overlay,
      mode,
      nodeId,
      parameterKey,
      specification,
      getValue() {
        return customCSharpEditorCurrentValue(
          nodeId,
          parameterKey,
          initialValue
        );
      },
      setValue() {},
      setAppearance() {},
      setStatus() {},
      appendOutput() {},
      setDiagnostics() {},
      setPageAreasHidden() {},
      runSearchShortcut(direction) {
        shortcutBootstrap?.enqueue?.(direction);
        hostWindow.focus?.();
        return true;
      },
      insertNodeSnippet() {
        return false;
      },
      focus() {
        customCSharpActiveEditorKey =
          editorKey;
        bringCustomCSharpOverlayToFront(
          overlay
        );
        hostWindow.focus?.();
      },
      close(options) {
        closeCustomCSharpEditorRecord(
          editorKey,
          options
        );
      },
      dispose() {
        shortcutBootstrap?.dispose?.();
      }
    };
    customCSharpDetachedEditors.set(
      editorKey,
      pendingRecord
    );

    const mountTask =
      loadCustomCSharpDetachedEditorModule()
      .then(async editorModule => {
        if (
          hostWindow.closed ||
          (mode === "inline" ||
            mode === "overlay") &&
            !frame?.isConnected ||
          customCSharpDetachedEditors.get(
            editorKey
          ) !== pendingRecord
        ) {
          shortcutBootstrap?.dispose?.();
          return;
        }
        const node = customCSharpEditorNode(nodeId);
        if (!node) {
          throw new Error(
            window.RMLI18n.t("ui.literal.747c640efbeb")
          );
        }
        let record;
        const mounted = await editorModule.mount({
          popup: hostWindow,
          hostElement: frame,
          presentationMode: mode,
          initialSelection:
            editorState?.selection || null,
          initialScroll:
            editorState?.scroll || null,
          pageAreasHidden:
            graphEditModeActive(),
          language:
            document.documentElement.lang || "en",
          documentTitle: title,
          tabTitle:
            customCSharpUiFormat(
              "custom_csharp.editor.tab_title",
              {
                node: node.label || nodeDefinition(node)?.title || "Custom C#",
                label: String(specification?.label || parameterKey)
              },
              `${node.label || nodeDefinition(node)?.title || "Custom C#"} · ${String(specification?.label || parameterKey)}`
            ),
          ariaLabel: String(
            specification?.label || window.RMLI18n.t("ui.auto.ec4bfc434347")
          ),
          scrollLayerKey:
            `custom-csharp:${editorKey}`,
          scrollLayerLabel:
            customCSharpUiFormat(
              "custom_csharp.editor.code_and_lines",
              { label: String(specification?.label || "Custom C#") },
              `${String(specification?.label || "Custom C#")} code and line numbers`
            ),
          value: customCSharpEditorCurrentValue(
            nodeId,
            parameterKey,
            initialValue
          ),
          appearance:
            window.RMLBuilderEditorPersonalSettings?.appearance || customCSharpEditorAppearance(node),
          styleUrls: Array.from(
            document.querySelectorAll(
              'link[rel="stylesheet"][href]'
            ),
            link => link.href
          ),
          createAppearanceColorEditor({
            label,
            value,
            onChange
          } = {}) {
            if (
              typeof bridge?.createColorXEditor !==
              "function"
            ) {
              return null;
            }
            let colorEditor = null;
            colorEditor = bridge.createColorXEditor({
              label: String(label || customCSharpUiText("custom_csharp.editor.color", "Editor color")),
              expression: normalizedCustomCSharpEditorColor(
                value,
                "#7f7f7f"
              ),
              profile: "srgb",
              strength: 1,
              onChange: () => {
                const pickerHex =
                  colorEditor?.querySelector(
                    "[data-color-hex]"
                  )?.value;
                onChange?.(
                  normalizedCustomCSharpEditorColor(
                    pickerHex,
                    normalizedCustomCSharpEditorColor(
                      value,
                      "#7f7f7f"
                    )
                  )
                );
              }
            });
            if (!(colorEditor instanceof HTMLElement)) {
              return null;
            }
            colorEditor.classList.add(
              "rml-detached-editor-color-picker"
            );
            for (const selector of [
              ".custom-color-profile-tabs",
              ".alpha-control",
              ".strength-control"
            ]) {
              const element =
                colorEditor.querySelector(selector);
              if (element) {
                element.hidden = true;
                element.style.setProperty(
                  "display",
                  "none",
                  "important"
                );
              }
            }
            const expressionInput =
              colorEditor.querySelector(
                "[data-color-expression]"
              );
            const expressionLabel =
              expressionInput?.closest("label");
            if (expressionLabel) {
              expressionLabel.hidden = true;
            }
            return colorEditor;
          },
          diagnosticSource:
            specification?.editorMode === "json"
              ? "Builder"
              : window.RMLBuilderEditorPersonalSettings?.diagnosticSource || "Roslyn",
          lockDiagnosticSource:
            specification?.editorMode === "json",
          codeLanguageLabel:
            specification?.editorMode === "json"
              ? "JSON"
              : "C#",
          status:
            specification?.editorMode === "json"
              ? localizedCSharpContractEditorText(
                  "csharp.editor.status.validated_contract",
                  "Validated structured C# contract"
                )
              : customCSharpSynchronizationStatus.get(
                  nodeId
                ) || customCSharpUiText("custom_csharp.status.synchronized", "Synchronized with Builder"),
          output:
            customCSharpDebugOutput.get(nodeId) || [],
          diagnostics:
            customCSharpDiagnostics.get(nodeId) || [],
          enableNodeDrop:
            specification?.enableNodeDrop !== false,
          onNodeDrop(payload) {
            if (specification?.enableNodeDrop === false) {
              return null;
            }
            return customCSharpNodeDropSnippet(
              payload,
              specification
            );
          },
          onRequestForeground() {
            customCSharpActiveEditorKey =
              editorKey;
            bringCustomCSharpOverlayToFront(
              overlay
            );
            if (mode === "external") {
              hostWindow.focus?.();
            }
          },
          onDiagnosticSourceChange(source) {
            const controller = window.RMLBuilderEditorPersonalSettingsController;
            if (controller?.setDiagnosticSource) {
              controller.setDiagnosticSource(source);
            }
          },
          onAppearanceChange(appearance) {
            const controller = window.RMLBuilderEditorPersonalSettingsController;
            if (controller?.setAppearanceValue) {
              const current = controller.getSettings?.().appearance || {};
              for (const [key, value] of Object.entries(appearance || {})) {
                if (current[key] !== value) controller.setAppearanceValue(key, value);
              }
              return;
            }
            const liveNode = customCSharpEditorNode(nodeId);
            if (!commitCustomCSharpEditorAppearance(liveNode, appearance)) return;
            refreshCustomCSharpEditorAppearance(liveNode);
          },
          onInput(value) {
            commitCustomCSharpEditorValue(
              nodeId,
              specification,
              value
            );
          },
          onBlur() {
            if (record?.presentationTransition ||
                customCSharpDetachedEditors.get(editorKey) !== record) return;
            const liveNode =
              customCSharpEditorNode(nodeId);
            if (
              !liveNode ||
              specification?.key !== "source" ||
              nodeDefinition(liveNode)
                ?.customCSharpFile !== true
            ) {
              return;
            }
            queueMicrotask(() => {
              if (record?.presentationTransition ||
                  customCSharpDetachedEditors.get(editorKey) !== record ||
                  !customCSharpEditorRecordActive(record)) return;
              void flushCustomCSharpSourceGraphSynchronization(
                liveNode
              );
            });
          },
          onRequestPresentation(
            requestedMode
          ) {
            return moveCustomCSharpEditorToMode(
              editorKey,
              requestedMode
            );
          },
          onTogglePageAreas(hidden) {
            return setGraphEditMode(hidden);
          },
          onClosed() {
            const current =
              customCSharpDetachedEditors.get(
                editorKey
              );
            if (
              !current ||
              (current !== pendingRecord && current !== record)
            ) {
              return;
            }
            const closingNode =
              customCSharpEditorNode(nodeId);
            if (
              specification?.key === "source" &&
              nodeDefinition(closingNode)
                ?.customCSharpFile === true
            ) {
              void flushCustomCSharpSourceGraphSynchronization(
                closingNode
              );
            }
            customCSharpDetachedEditors.delete(
              editorKey
            );
            if (
              customCSharpActiveEditorKey ===
              editorKey
            ) {
              customCSharpActiveEditorKey = "";
            }
            customCSharpEditorDraftValues.delete(
              editorKey
            );
            cancelCustomCSharpLiveDiagnostics(
              nodeId,
              parameterKey
            );
            if (mode === "inline") {
              restoreGraphAfterCustomCSharpInlineEditor(
                editorKey
              );
            } else if (mode === "overlay") {
              overlay?.remove();
            }
            if (
              specification?.codeEditor === true &&
              nodeDefinition(closingNode)?.customCSharpNode !== true &&
              String(graph.selectedNodeId || "") === String(nodeId)
            ) {
              renderGraphInspector();
            }
          }
        });
        if (customCSharpDetachedEditors.get(editorKey) !== pendingRecord ||
            hostWindow.closed || ((mode === "inline" || mode === "overlay") && !frame?.isConnected)) {
          mounted?.dispose?.();
          return;
        }
        if (!mounted) {
          throw new Error(
            window.RMLI18n.t("ui.literal.64916f967909")
          );
        }

        const latestNode = customCSharpEditorNode(nodeId);
        mounted.applySnapshot?.({
          value: customCSharpEditorCurrentValue(nodeId, parameterKey, initialValue),
          appearance: customCSharpEditorAppearance(latestNode || node),
          status: customCSharpSynchronizationStatus.get(nodeId) || customCSharpUiText("custom_csharp.status.synchronized", "Synchronized with Builder"),
          output: customCSharpDebugOutput.get(nodeId) || [],
          diagnostics: customCSharpDiagnostics.get(nodeId) || []
        });
        record = {
          ...mounted,
          editorKey,
          popup: hostWindow,
          frame,
          overlay,
          mode,
          nodeId,
          parameterKey,
          specification,
          focus() {
            customCSharpActiveEditorKey =
              editorKey;
            bringCustomCSharpOverlayToFront(
              overlay
            );
            mounted.focus?.();
          },
          close(options) {
            closeCustomCSharpEditorRecord(
              editorKey,
              options
            );
          }
        };
        customCSharpDetachedEditors.set(
          editorKey,
          record
        );
        commitCustomCSharpEditorValue(
          nodeId,
          specification,
          record.getValue(),
          { validateUnchanged: false }
        );
        record.setValidationPending?.(customCSharpLivePendingNodes.has(nodeId));
        if (customCSharpLiveValidatedValues.get(editorKey) !== record.getValue() &&
            !customCSharpLiveDiagnosticJobs.has(editorKey)) {
          scheduleCustomCSharpLiveDiagnostics(
            customCSharpEditorNode(nodeId), specification, record.getValue()
          );
        }
        return record;
      })
      .catch(error => {
        shortcutBootstrap?.dispose?.();
        const current = customCSharpDetachedEditors.get(editorKey);
        if (current !== pendingRecord && current?.popup !== hostWindow) return;
        if (
          current === pendingRecord
        ) {
          customCSharpDetachedEditors.delete(
            editorKey
          );
          customCSharpEditorDraftValues.delete(
            editorKey
          );
        }
        if (mode === "inline") {
          frame?.remove();
          restoreGraphAfterCustomCSharpInlineEditor(
            editorKey
          );
        } else if (mode === "overlay") {
          overlay?.remove();
        } else if (!hostWindow.closed) {
          hostWindow.close();
        }
        showGraphMessage(
          error instanceof Error
            ? error.message
            : String(error),
          "error"
        );
        return null;
      });
    return mountTask;
  }

function disposeCustomCSharpPresentation(
    record,
    editorKey
  ) {
    record?.dispose?.();
    if (record?.mode === "inline") {
      record.frame?.remove();
      restoreGraphAfterCustomCSharpInlineEditor(
        editorKey
      );
      return;
    }
    if (record?.mode === "overlay") {
      record.overlay?.remove();
      return;
    }
    if (record?.popup?.closed === false) {
      record.popup.close();
    }
  }

function customCSharpEditorViewState(record) {
    const textarea = record?.textarea;
    if (!textarea) return null;
    return {
      selection: {
        start:
          Number(textarea.selectionStart) || 0,
        end:
          Number(textarea.selectionEnd) || 0,
        direction:
          String(textarea.selectionDirection || "forward")
      },
      scroll: {
        top: Number(textarea.scrollTop) || 0,
        left: Number(textarea.scrollLeft) || 0
      }
    };
  }

async function moveCustomCSharpEditorToMode(
    editorKey,
    requestedMode
  ) {
    const targetMode = String(
      requestedMode || ""
    );
    if (
      !["inline", "overlay", "external"].includes(
        targetMode
      )
    ) {
      return false;
    }
    const existing =
      customCSharpDetachedEditors.get(editorKey);
    if (
      !customCSharpEditorRecordActive(existing)
    ) {
      return false;
    }
    if (existing.mode === targetMode) {
      existing.focus?.();
      return true;
    }
    if (
      targetMode === "inline" &&
      !dom.builderCanvas
    ) {
      return false;
    }
    const targetModeLabel = customCSharpUiText(
      `custom_csharp.editor.mode.${targetMode}`,
      targetMode
    );

    const workSession =
      window.RMLBuilderWork?.begin?.({
        kicker: window.RMLI18n.t("ui.text.ba090b5e07cf"),
        title: customCSharpUiText("custom_csharp.editor.switching", "Switching Custom C# editor view…"),
        message: customCSharpUiText("custom_csharp.editor.preparing_view", "The selected editor presentation is being prepared."),
        detail: customCSharpUiFormat(
          "custom_csharp.editor.mounting",
          { mode: targetModeLabel },
          `Mounting the ${targetMode} editor with the current document state.`
        ),
        progress: 44
      });
    existing.presentationTransition = true;
    try {
      await window.RMLBuilderWork?.paint?.();
      const title =
        customCSharpUiFormat(
          "custom_csharp.editor.window_title",
          { label: String(existing.specification?.label || "Custom C#") },
          `${String(existing.specification?.label || "Custom C#")} · Code editor`
        );
      let externalHost = null;
      if (targetMode === "external") {
        externalHost =
          await createCustomCSharpExternalHost(
            editorKey,
            title
          );
        if (!externalHost) return false;
        if (
          customCSharpDetachedEditors.get(
            editorKey
          ) !== existing ||
          !customCSharpEditorRecordActive(
            existing
          )
        ) {
          externalHost.hostWindow.close?.();
          return false;
        }
      }

      if (
        targetMode === "inline" &&
        customCSharpInlineEditorKey &&
        customCSharpInlineEditorKey !== editorKey
      ) {
        closeCustomCSharpEditorRecord(
          customCSharpInlineEditorKey,
          { restoreGraph: false }
        );
      }

      const value = existing.getValue?.() || "";
      const editorState =
        customCSharpEditorViewState(existing);
      commitCustomCSharpEditorValue(
        existing.nodeId,
        existing.specification,
        value,
        { validateUnchanged: false }
      );

      let frame = null;
      let overlay = null;
      let hostWindow;
      if (targetMode === "inline") {
        const liveNode =
          customCSharpEditorNode(existing.nodeId);
        if (
          liveNode === findGraphNode(existing.nodeId)
        ) {
          graph.selectedNodeId = existing.nodeId;
          graph.selectedNodeIds = [existing.nodeId];
          graph.selectedConnectionId = null;
          clearSelectedWirePoint();
          renderGraphInspector({ force: true });
        }
        frame = createCustomCSharpInlineFrame(
          editorKey,
          title
        );
        hostWindow = frame.contentWindow;
      } else if (targetMode === "overlay") {
        const overlayPresentation =
          createCustomCSharpOverlayFrame(
            editorKey,
            title
          );
        overlay = overlayPresentation.overlay;
        frame = overlayPresentation.frame;
        hostWindow = frame.contentWindow;
      } else {
        hostWindow = externalHost.hostWindow;
      }

      const mounted =
        await mountCustomCSharpEditorPresentation({
        nodeId: existing.nodeId,
        specification: existing.specification,
        mode: targetMode,
        hostWindow,
        frame,
        overlay,
        editorState,
        initialValue: value
      });
      if (!mounted) {
        customCSharpDetachedEditors.set(
          editorKey,
          existing
        );
        existing.focus?.();
        return false;
      }
      disposeCustomCSharpPresentation(
        existing,
        editorKey
      );

      return true;
    } catch (error) {
      showGraphMessage(
        error instanceof Error
          ? error.message
          : String(error),
        "error"
      );
      return false;
    } finally {
      existing.presentationTransition = false;
      window.RMLBuilderWork?.finish?.(
        workSession
      );
    }
  }

function moveCustomCSharpEditorToInline(
    editorKey
  ) {
    return moveCustomCSharpEditorToMode(
      editorKey,
      "inline"
    );
  }

async function openCustomCSharpDetachedEditor(
    node,
    specification,
    codeControl
  ) {
    const parameterKey = String(
      specification?.key || "code"
    );
    const editorKey =
      customCSharpDetachedEditorKey(
        node.id,
        parameterKey
      );
    const existing =
      customCSharpDetachedEditors.get(editorKey);
    if (customCSharpEditorRecordActive(existing)) {
      existing.setValue?.(
        customCSharpEditorCurrentValue(
          node.id,
          parameterKey,
          codeControl?.value
        )
      );
      existing.setAppearance?.(
        customCSharpEditorAppearance(node)
      );
      existing.focus?.();
      return true;
    }
    const workSession =
      beginGraphTransitionWork({
        kicker: window.RMLI18n.t("ui.text.ba090b5e07cf"),
        title: customCSharpUiFormat(
          "custom_csharp.editor.opening",
          { label: String(specification?.label || "Custom C#") },
          `Opening ${String(specification?.label || "Custom C#")} editor…`
        ),
        message: customCSharpUiText("custom_csharp.editor.preparing", "The Custom C# editor is being prepared."),
        detail: customCSharpUiText("custom_csharp.editor.loading", "Loading the editor and restoring its current document state."),
        progress: 36
      });
    try {
      await window.RMLBuilderWork?.paint?.();
    if (existing) {
      customCSharpDetachedEditors.delete(
        editorKey
      );
    }
    if (
      customCSharpInlineEditorKey &&
      customCSharpInlineEditorKey !== editorKey
    ) {
      closeCustomCSharpEditorRecord(
        customCSharpInlineEditorKey,
        { restoreGraph: false }
      );
    }
    const frame = createCustomCSharpInlineFrame(
      editorKey,
      customCSharpUiFormat(
        "custom_csharp.editor.window_title",
        { label: String(specification?.label || "Custom C#") },
        `${String(specification?.label || "Custom C#")} · Code editor`
      )
    );
    return Boolean(
      await mountCustomCSharpEditorPresentation({
      nodeId: node.id,
      specification,
      mode: "inline",
      hostWindow: frame.contentWindow,
      frame,
      initialValue:
        customCSharpEditorCurrentValue(
          node.id,
          parameterKey,
          codeControl?.value
        )
      })
    );
    } catch (error) {
      showGraphMessage(
        error instanceof Error
          ? error.message
          : String(error),
        "error"
      );
      return false;
    } finally {
      finishGraphTransitionWork(
        workSession
      );
    }
  }

function customCSharpEditorDropTargetAt(
    clientX,
    clientY
  ) {
    const target =
      document.elementFromPoint(
        clientX,
        clientY
      );
    const editor = [
      ...customCSharpDetachedEditors.values()
    ].find(candidate =>
      customCSharpEditorRecordActive(candidate) &&
      candidate.frame?.isConnected &&
      target === candidate.frame
    );
    return { target, editor };
  }

function activeCustomCSharpDropEditor() {
    if (!customCSharpActiveEditorKey) {
      return null;
    }
    const editor =
      customCSharpDetachedEditors.get(
        customCSharpActiveEditorKey
      );
    if (!customCSharpEditorRecordActive(editor)) {
      customCSharpActiveEditorKey = "";
      return null;
    }
    return editor;
  }

function graphOperatorNodesIncludingCustomCSharp(
    value = graph
  ) {
    const nodes = [];
    const visited = new Set();
    const append = candidate => {
      if (
        !candidate ||
        typeof candidate !== "object" ||
        Array.isArray(candidate) ||
        visited.has(candidate) ||
        !Array.isArray(candidate.nodes)
      ) {
        return;
      }

      visited.add(candidate);
      nodes.push(...candidate.nodes);
      const customFiles =
        candidate.customCSharpFiles &&
        typeof candidate.customCSharpFiles === "object" &&
        !Array.isArray(candidate.customCSharpFiles)
          ? candidate.customCSharpFiles
          : {};
      for (const customGraph of
        Object.values(customFiles)) {
        append(customGraph);
      }
      const apiComposites =
        candidate.apiCompositeGraphs &&
        typeof candidate.apiCompositeGraphs ===
          "object" &&
        !Array.isArray(
          candidate.apiCompositeGraphs
        )
          ? candidate.apiCompositeGraphs
          : {};
      for (const compositeGraph of
        Object.values(apiComposites)) {
        append(compositeGraph);
      }
    };

    append(value);

    return nodes;
  }

Object.defineProperty(
  window,
  "RMLNodeGraphCustomCSharpModuleId",
  {
    value:
      "1.25.00-canonical-type-reconciliation-startup-recovery",
    writable: false,
    enumerable: true,
    configurable: true
  }
);
